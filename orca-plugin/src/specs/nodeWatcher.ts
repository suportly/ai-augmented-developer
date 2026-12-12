import * as fs from "node:fs";
import type { WatchHandle, WatchOptions, Watcher } from "./ports";

type WatchFn = typeof fs.watch;

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/**
 * Read-only `Watcher` over `fs.watch`.
 *
 * Guarantees:
 * - `onEvent`/`onError` never run before `watch()` has returned. Node delivers
 *   events asynchronously, and an event that does arrive while `fs.watch` is
 *   still on the stack (only possible with a substitute `watchFn`) is coalesced
 *   and delivered once, in a microtask after the return.
 * - Nothing thrown by the callbacks can escape the `fs.watch` handler, and a
 *   promise returned by a callback that rejects never becomes an
 *   `unhandledRejection`: a failing `onEvent` is reported through `onError`; a
 *   failing `onError` is swallowed.
 * - `close()` is idempotent; no callback runs after it.
 * - A synchronous throw from `fs.watch` (missing directory, unsupported
 *   platform) propagates to the caller of `watch()`.
 *
 * Not guaranteed: an 'error' emitted by the underlying watcher before
 * `fs.watch` returns (the listener cannot be attached earlier); Node never does
 * that, it emits it asynchronously.
 */
export class NodeWatcher implements Watcher {
  constructor(private readonly watchFn: WatchFn = fs.watch) {}

  watch(
    dir: string,
    onEvent: () => void,
    onError?: (err: Error) => void,
    options?: WatchOptions,
  ): WatchHandle {
    let closed = false;
    let ready = false;
    let earlyEvent = false;

    const swallow = (fn: () => unknown): void => {
      try {
        const result = fn();
        if (isThenable(result)) Promise.resolve(result).catch(() => undefined);
      } catch {
        // A faulty error handler must not become an uncaughtException.
      }
    };

    const report = (err: unknown): void => {
      if (closed) return;
      swallow(() => onError?.(toError(err)));
    };

    const deliver = (): void => {
      if (closed) return;
      try {
        const result: unknown = onEvent();
        if (isThenable(result)) Promise.resolve(result).catch(report);
      } catch (err) {
        report(err);
      }
    };

    // Synchronous throws (missing dir, unsupported platform) propagate to the caller.
    const watcher = this.watchFn(dir, { recursive: options?.recursive ?? true }, () => {
      if (closed) return;
      if (!ready) {
        earlyEvent = true;
        return;
      }
      deliver();
    });

    // Without an 'error' listener Node would throw it as an uncaughtException.
    watcher.on("error", report);

    ready = true;
    if (earlyEvent) queueMicrotask(deliver);

    return {
      close(): void {
        if (closed) return;
        closed = true;
        watcher.close();
      },
    };
  }
}
