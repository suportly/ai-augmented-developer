// Ports the spec explorer depends on; real adapters live elsewhere.

export interface WatchHandle {
  close(): void;
}

export interface WatchOptions {
  /** Watch the whole tree (default true). False watches only the directory itself. */
  recursive?: boolean;
}

/** Observes a directory tree (read-only) and reports change events. */
export interface Watcher {
  /**
   * Starts watching `dir`. Contract: the watcher never calls `onEvent` or
   * `onError` before `watch()` has returned (the coordinator identifies stale
   * handles by the returned handle). A synchronous throw counts as a failure.
   */
  watch(
    dir: string,
    onEvent: () => void,
    onError?: (err: Error) => void,
    options?: WatchOptions,
  ): WatchHandle;
}

/** Whether a directory exists; may be async. */
export type DirExists = (path: string) => boolean | Promise<boolean>;
