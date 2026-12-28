import type { ReferenceKind } from "@/types";

/** App-wide notifications that data changed on the server. */
export interface AppEvents {
  /**
   * Documents were added, edited or deleted. `ids` when they are known;
   * `deleted` when these are gone, so that nobody asks the server for them.
   */
  documentsChanged: { ids?: number[]; deleted?: false } | { ids: number[]; deleted: true };
  /** Tags, correspondents, document types or storage paths changed. No `kind` means all. */
  referenceDataChanged: { kind?: ReferenceKind };
}

type Handler<K extends keyof AppEvents> = (payload: AppEvents[K]) => void;

const handlers: { [K in keyof AppEvents]: Set<Handler<K>> } = {
  documentsChanged: new Set(),
  referenceDataChanged: new Set(),
};

export const appEvents = {
  emit<K extends keyof AppEvents>(event: K, payload: AppEvents[K] = {}): void {
    for (const handler of [...handlers[event]]) handler(payload);
  },
  /** Returns an unsubscribe function. */
  on<K extends keyof AppEvents>(event: K, handler: Handler<K>): () => void {
    handlers[event].add(handler);
    return () => {
      handlers[event].delete(handler);
    };
  },
};
