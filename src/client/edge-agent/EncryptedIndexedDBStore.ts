/**
 * Local Edge Sync Agent — IndexedDB Encrypted Storage (CW1 Figure 6.0, NFR-03 & NFR-04)
 * Uses Web Crypto API AES-256-GCM to encrypt all cached procedures, drafts, and
 * signed offline submission packages at rest inside IndexedDB.
 */

const DB_NAME = 'AsterionNexusEdgeVault_v2';
const DB_VERSION = 1;

export type EdgeStoreName =
  | 'offline_bundles'
  | 'draft_inspections'
  | 'sync_outbox_queue';

const KEY_STORE = 'crypto_keystore';
const MASTER_KEY_ID = 'aes-256-gcm-device-key';

interface EncryptedEnvelope {
  id: string;
  algorithm: 'AES-256-GCM';
  ivBase64: string;
  ciphertextBase64: string;
  updatedAtUTC: string;
}

export interface EncryptedEnvelopePreview {
  id: string;
  store: EdgeStoreName;
  algorithm: 'AES-256-GCM';
  ivBase64: string;
  ciphertextSnippet: string;
  byteLength: number;
  updatedAtUTC: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

class EncryptedIndexedDBStore {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private keyPromise: Promise<CryptoKey> | null = null;

  private openDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KEY_STORE)) {
          db.createObjectStore(KEY_STORE);
        }
        const stores: EdgeStoreName[] = [
          'offline_bundles',
          'draft_inspections',
          'sync_outbox_queue',
        ];
        for (const s of stores) {
          if (!db.objectStoreNames.contains(s)) {
            db.createObjectStore(s, { keyPath: 'id' });
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }

  private async getOrCreateDeviceKey(): Promise<CryptoKey> {
    if (this.keyPromise) return this.keyPromise;
    this.keyPromise = (async () => {
      const db = await this.openDB();
      const existing = await new Promise<CryptoKey | undefined>((res, rej) => {
        const tx = db.transaction(KEY_STORE, 'readonly');
        const req = tx.objectStore(KEY_STORE).get(MASTER_KEY_ID);
        req.onsuccess = () => res(req.result as CryptoKey | undefined);
        req.onerror = () => rej(req.error);
      });

      if (existing) return existing;

      // Generate non-extractable 256-bit AES-GCM hardware/browser-backed key
      const generated = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );

      await new Promise<void>((res, rej) => {
        const tx = db.transaction(KEY_STORE, 'readwrite');
        const req = tx.objectStore(KEY_STORE).put(generated, MASTER_KEY_ID);
        req.onsuccess = () => res();
        req.onerror = () => rej(req.error);
      });

      return generated;
    })();
    return this.keyPromise;
  }

  async putEncrypted<T>(
    storeName: EdgeStoreName,
    id: string,
    payload: T
  ): Promise<void> {
    const db = await this.openDB();
    const key = await this.getOrCreateDeviceKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );

    const envelope: EncryptedEnvelope = {
      id,
      algorithm: 'AES-256-GCM',
      ivBase64: bytesToBase64(iv),
      ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuf)),
      updatedAtUTC: new Date().toISOString(),
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(envelope);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async getDecrypted<T>(
    storeName: EdgeStoreName,
    id: string
  ): Promise<T | null> {
    const db = await this.openDB();
    const envelope = await new Promise<EncryptedEnvelope | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(id);
        req.onsuccess = () => resolve(req.result as EncryptedEnvelope | undefined);
        req.onerror = () => reject(req.error);
      }
    );

    if (!envelope) return null;

    const key = await this.getOrCreateDeviceKey();
    const iv = base64ToBytes(envelope.ivBase64);
    const cipherBytes = base64ToBytes(envelope.ciphertextBase64);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipherBytes as BufferSource
    );

    return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
  }

  async listAllDecrypted<T>(storeName: EdgeStoreName): Promise<T[]> {
    const db = await this.openDB();
    const envelopes = await new Promise<EncryptedEnvelope[]>(
      (resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve((req.result as EncryptedEnvelope[]) ?? []);
        req.onerror = () => reject(req.error);
      }
    );

    const key = await this.getOrCreateDeviceKey();
    const results: T[] = [];
    for (const env of envelopes) {
      const iv = base64ToBytes(env.ivBase64);
      const cipherBytes = base64ToBytes(env.ciphertextBase64);
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        cipherBytes as BufferSource
      );
      results.push(JSON.parse(new TextDecoder().decode(plainBuf)) as T);
    }
    return results;
  }

  async deleteRecord(storeName: EdgeStoreName, id: string): Promise<void> {
    const db = await this.openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async peekCiphertextPreviews(): Promise<EncryptedEnvelopePreview[]> {
    const db = await this.openDB();
    const stores: EdgeStoreName[] = [
      'offline_bundles',
      'draft_inspections',
      'sync_outbox_queue',
    ];
    const previews: EncryptedEnvelopePreview[] = [];
    for (const store of stores) {
      const envelopes = await new Promise<EncryptedEnvelope[]>(
        (resolve, reject) => {
          const tx = db.transaction(store, 'readonly');
          const req = tx.objectStore(store).getAll();
          req.onsuccess = () =>
            resolve((req.result as EncryptedEnvelope[]) ?? []);
          req.onerror = () => reject(req.error);
        }
      );
      for (const env of envelopes) {
        previews.push({
          id: env.id,
          store,
          algorithm: env.algorithm,
          ivBase64: env.ivBase64,
          ciphertextSnippet: env.ciphertextBase64.slice(0, 44) + '...',
          byteLength: Math.floor((env.ciphertextBase64.length * 3) / 4),
          updatedAtUTC: env.updatedAtUTC,
        });
      }
    }
    return previews;
  }
}

export const edgeVault = new EncryptedIndexedDBStore();
