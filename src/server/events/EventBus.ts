import type { AppendAuditEventInput } from '@shared/contracts';

export type DomainEventMap = {
  'audit:append': AppendAuditEventInput;
};

type AsyncEventHandler<T> = (payload: T) => Promise<void> | void;

/**
 * Asynchronous Domain Event Bus (CW1 Section 8.2 Loose Coupling Strategy)
 * Awaits async subscribers (such as Neon PostgreSQL WORM AuditLedgerComponent) cleanly.
 */
export class DomainEventBus {
  private listeners = new Map<
    keyof DomainEventMap,
    AsyncEventHandler<unknown>[]
  >();

  subscribe<K extends keyof DomainEventMap>(
    topic: K,
    handler: AsyncEventHandler<DomainEventMap[K]>
  ): () => void {
    const current = this.listeners.get(topic) ?? [];
    current.push(handler as AsyncEventHandler<unknown>);
    this.listeners.set(topic, current);
    return () => {
      const updated = (this.listeners.get(topic) ?? []).filter(
        (h) => h !== handler
      );
      this.listeners.set(topic, updated);
    };
  }

  async publish<K extends keyof DomainEventMap>(
    topic: K,
    payload: DomainEventMap[K]
  ): Promise<void> {
    const handlers = this.listeners.get(topic) ?? [];
    for (const handler of handlers) {
      await handler(payload);
    }
  }
}

export function parseJsonb<T>(value: unknown): T {
  if (typeof value === 'string') {
    return JSON.parse(value) as T;
  }
  return value as T;
}
