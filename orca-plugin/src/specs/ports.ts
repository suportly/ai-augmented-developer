// Ports the spec explorer depends on; real adapters live elsewhere.

export interface WatchHandle {
  close(): void;
}

/** Observes a directory tree (read-only) and reports change events. */
export interface Watcher {
  watch(dir: string, onEvent: () => void, onError?: (err: Error) => void): WatchHandle;
}
