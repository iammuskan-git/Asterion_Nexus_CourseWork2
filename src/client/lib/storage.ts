// Encrypted IndexedDB storage using Web Crypto AES-256-GCM (NFR-03 / NFR-04).

const DB_NAME = 'AsterionNexusEdgeVault_v2';
const DB_VERSION = 1;
const KEY_STORE = 'crypto_keystore';
const MASTER_KEY_ID = 'aes-256-gcm-device-key';

export type StoreName =
  | 'offline_bundles'
  | 'draft_inspections'
  | 'sync_outbox_queue';

interface StoredRecord {
  id: string;
  algorithm: 'AES-256-GCM';
  ivBase64: string;
  ciphertextBase64: string;
  updatedAtUTC: string;
}

export interface StoredRecordInfo {
  id: string;
  store: StoreName;
  ivBase64: string;
  ciphertextPreview: string;
  bytes: number;
}

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i++) out += String.fromCharCode(bytes[i]);
  return btoa(out);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
let keyPromise: Promise<CryptoKey> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE);
        const stores: StoreName[] = [
          'offline_bundles',
          'draft_inspections',
          'sync_outbox_queue',
        ];
        for (const s of stores) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function getDeviceKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const db = await openDb();
      const existing = await idbRequest<CryptoKey | undefined>(
        db.transaction(KEY_STORE, 'readonly').objectStore(KEY_STORE).get(MASTER_KEY_ID)
      );
      if (existing) return existing;

      const created = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
      await idbRequest(
        db
          .transaction(KEY_STORE, 'readwrite')
          .objectStore(KEY_STORE)
          .put(created, MASTER_KEY_ID)
      );
      return created;
    })();
  }
  return keyPromise;
}

async function decryptRecord<T>(row: StoredRecord, key: CryptoKey): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(row.ivBase64) as BufferSource },
    key,
    fromBase64(row.ciphertextBase64) as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

export const localStore = {
  async save<T>(store: StoreName, id: string, value: T): Promise<void> {
    const [db, key] = await Promise.all([openDb(), getDeviceKey()]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(value));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

    const record: StoredRecord = {
      id,
      algorithm: 'AES-256-GCM',
      ivBase64: toBase64(iv),
      ciphertextBase64: toBase64(new Uint8Array(cipher)),
      updatedAtUTC: new Date().toISOString(),
    };
    await idbRequest(db.transaction(store, 'readwrite').objectStore(store).put(record));
  },

  async load<T>(store: StoreName, id: string): Promise<T | null> {
    const [db, key] = await Promise.all([openDb(), getDeviceKey()]);
    const row = await idbRequest<StoredRecord | undefined>(
      db.transaction(store, 'readonly').objectStore(store).get(id)
    );
    return row ? decryptRecord<T>(row, key) : null;
  },

  async list<T>(store: StoreName): Promise<T[]> {
    const [db, key] = await Promise.all([openDb(), getDeviceKey()]);
    const rows =
      (await idbRequest<StoredRecord[]>(
        db.transaction(store, 'readonly').objectStore(store).getAll()
      )) ?? [];
    return Promise.all(rows.map((r) => decryptRecord<T>(r, key)));
  },

  async remove(store: StoreName, id: string): Promise<void> {
    const db = await openDb();
    await idbRequest(db.transaction(store, 'readwrite').objectStore(store).delete(id));
  },

  async listRawInfo(): Promise<StoredRecordInfo[]> {
    const db = await openDb();
    const stores: StoreName[] = [
      'offline_bundles',
      'draft_inspections',
      'sync_outbox_queue',
    ];
    const items: StoredRecordInfo[] = [];
    for (const store of stores) {
      const rows =
        (await idbRequest<StoredRecord[]>(
          db.transaction(store, 'readonly').objectStore(store).getAll()
        )) ?? [];
      for (const row of rows) {
        items.push({
          id: row.id,
          store,
          ivBase64: row.ivBase64,
          ciphertextPreview: row.ciphertextBase64.slice(0, 40) + '...',
          bytes: Math.floor((row.ciphertextBase64.length * 3) / 4),
        });
      }
    }
    return items;
  },
};
