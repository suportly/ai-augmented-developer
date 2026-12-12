import { expect } from "chai";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { performance } from "node:perf_hooks";
import { NodeWatcher } from "../../src/specs/nodeWatcher";
import { WatchCoordinator } from "../../src/specs/watch";

const BUDGET_MS = 2000;
/** Silence required before a measurement starts (see `quiet`). */
const QUIET_MS = 300;
const QUIET_CAP_MS = 3000;

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Counts how many times a callback ran and when the last call happened.
 *
 * macOS FSEvents can replay events that happened shortly BEFORE the stream
 * started (here: the fixtures created in `beforeEach`). A fixed `delay(100)` only
 * works if the replay happens to land inside it. Instead, `quiet` waits until the
 * callback has been silent for QUIET_MS (capped), so a replayed event is consumed
 * before the measured write, and a stale event cannot pass for the measured one.
 */
class Activity {
  calls = 0;
  private last = performance.now();
  hit = (): void => {
    this.calls += 1;
    this.last = performance.now();
  };
  async quiet(quietMs = QUIET_MS, capMs = QUIET_CAP_MS): Promise<void> {
    this.last = performance.now();
    const deadline = performance.now() + capMs;
    while (performance.now() - this.last < quietMs && performance.now() < deadline) {
      await delay(20);
    }
  }
  /** Resolves with ms elapsed since `t0` at the first call after this point. */
  next(t0: number, ms: number): Promise<number> {
    const base = this.calls;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        clearInterval(poll);
        reject(new Error(`no event within ${ms} ms`));
      }, ms);
      const poll = setInterval(() => {
        if (this.calls > base) {
          clearTimeout(timer);
          clearInterval(poll);
          resolve(performance.now() - t0);
        }
      }, 5);
    });
  }
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

describe("NodeWatcher", () => {
  let root: string;
  let specsDir: string;
  const handles: Array<{ close(): void }> = [];

  function open(
    onEvent: () => void,
    onError?: (e: Error) => void,
    dir: string = specsDir,
    options?: { recursive?: boolean },
  ) {
    const handle = new NodeWatcher().watch(dir, onEvent, onError, options);
    handles.push(handle);
    return handle;
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "orca-nw-"));
    specsDir = path.join(root, "specs");
    fs.mkdirSync(path.join(specsDir, "0001-x"), { recursive: true });
    fs.writeFileSync(path.join(specsDir, "0001-x", "tasks.md"), "# tasks\n");
  });

  afterEach(() => {
    for (const h of handles.splice(0)) h.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("reescrever tasks.md dispara o callback em menos de 2000 ms", async () => {
    const act = new Activity();
    open(act.hit);
    await act.quiet();
    const t0 = performance.now();
    const hit = act.next(t0, BUDGET_MS);
    fs.writeFileSync(path.join(specsDir, "0001-x", "tasks.md"), "# tasks\n- [x] T001\n");
    expect(await hit).to.be.lessThan(BUDGET_MS);
  });

  it("criar specs/0002-y/spec.md (pasta nova) também dispara", async () => {
    const act = new Activity();
    open(act.hit);
    await act.quiet();
    const t0 = performance.now();
    const hit = act.next(t0, BUDGET_MS);
    fs.mkdirSync(path.join(specsDir, "0002-y"));
    fs.writeFileSync(path.join(specsDir, "0002-y", "spec.md"), "# spec\n");
    expect(await hit).to.be.lessThan(BUDGET_MS);
  });

  it("recursive: true vê escrita em subdiretório; recursive: false não vê, mas vê o próprio diretório", async () => {
    const deep = path.join(specsDir, "0001-x", "deep.md");

    const rec = new Activity();
    const recHandle = open(rec.hit, undefined, root, { recursive: true });
    await rec.quiet();
    const hitDeep = rec.next(performance.now(), BUDGET_MS);
    fs.writeFileSync(deep, "a\n");
    await hitDeep; // control: the deep write is visible with recursion
    recHandle.close();

    const flat = new Activity();
    open(flat.hit, undefined, root, { recursive: false });
    await flat.quiet();
    const before = flat.calls;
    fs.writeFileSync(deep, "b\n");
    await delay(500);
    expect(flat.calls, "escrita funda não pode disparar sem recursão").to.equal(before);
    const hitOwn = flat.next(performance.now(), BUDGET_MS);
    fs.mkdirSync(path.join(root, "novo"));
    await hitOwn; // the watcher is live: entries of the directory itself are seen
  });

  it("close() é idempotente e nenhum evento chega depois dele", async () => {
    const act = new Activity();
    const handle = open(act.hit);
    await act.quiet();
    handle.close();
    const afterClose = act.calls;
    expect(() => handle.close()).to.not.throw();
    fs.writeFileSync(path.join(specsDir, "0001-x", "tasks.md"), "# after close\n");
    fs.mkdirSync(path.join(specsDir, "0003-z"));
    await delay(400);
    expect(act.calls).to.equal(afterClose);
  });

  it("watch lança sincronamente quando o diretório não existe", () => {
    expect(() => new NodeWatcher().watch(path.join(root, "nao-existe"), () => undefined)).to.throw();
  });

  describe("com WatchCoordinator real (debounce incluso, relógio real)", () => {
    function coordinator(act: Activity): WatchCoordinator {
      const c = new WatchCoordinator(
        new NodeWatcher(),
        () => act.hit(),
        undefined,
        undefined,
        isDir,
      );
      return c;
    }

    it("reescrever tasks.md chega ao onReread em menos de 2000 ms", async () => {
      const act = new Activity();
      const c = coordinator(act);
      try {
        c.watch("wt", specsDir);
        // Replayed events turn into a reread DEBOUNCE_MS later: wait it out.
        await act.quiet();
        const t0 = performance.now();
        const hit = act.next(t0, BUDGET_MS);
        fs.writeFileSync(path.join(specsDir, "0001-x", "tasks.md"), "# tasks\n- [x] T001\n");
        expect(await hit).to.be.lessThan(BUDGET_MS);
      } finally {
        c.dispose();
      }
    });

    it("specs ausente que depois é criado (com spec.md) dispara o reread em menos de 2000 ms", async () => {
      fs.rmSync(specsDir, { recursive: true });
      const act = new Activity();
      const c = coordinator(act);
      try {
        c.watch("wt", specsDir); // specs missing: watches the root without recursion
        await act.quiet();
        expect(act.calls).to.equal(0);
        const t0 = performance.now();
        const hit = act.next(t0, BUDGET_MS);
        fs.mkdirSync(path.join(specsDir, "0001-x"), { recursive: true });
        fs.writeFileSync(path.join(specsDir, "0001-x", "spec.md"), "# spec\n");
        expect(await hit).to.be.lessThan(BUDGET_MS);
      } finally {
        c.dispose();
      }
    });
  });

  describe("com fs.watch falso", () => {
    class FakeFsWatcher extends EventEmitter {
      closed = 0;
      listener: ((type: string, name: string | null) => void) | undefined;
      close(): void {
        this.closed += 1;
      }
    }

    function fake(
      onWatchCall?: (fsw: FakeFsWatcher) => void,
    ): { watcher: NodeWatcher; fs: FakeFsWatcher; seen: { dir?: string; opts?: unknown } } {
      const fsw = new FakeFsWatcher();
      const seen: { dir?: string; opts?: unknown } = {};
      const watchFn = ((dir: string, opts: unknown, listener: FakeFsWatcher["listener"]) => {
        seen.dir = dir;
        seen.opts = opts;
        fsw.listener = listener;
        onWatchCall?.(fsw);
        return fsw;
      }) as unknown as typeof fs.watch;
      return { watcher: new NodeWatcher(watchFn), fs: fsw, seen };
    }

    it("repassa recursive (padrão true) ao fs.watch", () => {
      const a = fake();
      a.watcher.watch("/d", () => undefined);
      expect(a.seen.opts).to.deep.equal({ recursive: true });
      const b = fake();
      b.watcher.watch("/d", () => undefined, undefined, { recursive: false });
      expect(b.seen.opts).to.deep.equal({ recursive: false });
    });

    it("evento disparado sincronamente dentro de fs.watch só chega depois do retorno de watch()", async () => {
      let returned = false;
      const early: boolean[] = [];
      const f = fake((fsw) => fsw.listener!("change", "a.md"));
      f.watcher.watch("/d", () => early.push(returned));
      returned = true;
      expect(early, "nada pode rodar antes de watch() retornar").to.deep.equal([]);
      await Promise.resolve();
      expect(early).to.deep.equal([true]); // delivered once, after the return
    });

    it("eventos sincronos múltiplos são coalescidos e close() antes da entrega os descarta", async () => {
      let calls = 0;
      const f = fake((fsw) => {
        fsw.listener!("change", "a.md");
        fsw.listener!("rename", "b.md");
      });
      const handle = f.watcher.watch("/d", () => (calls += 1, undefined));
      await Promise.resolve();
      expect(calls).to.equal(1);

      const g = fake((fsw) => fsw.listener!("change", "a.md"));
      const h2 = g.watcher.watch("/d", () => (calls += 1, undefined));
      h2.close();
      await Promise.resolve();
      expect(calls).to.equal(1);
      handle.close();
    });

    it("propaga a exceção síncrona de fs.watch", () => {
      const watcher = new NodeWatcher((() => {
        throw new Error("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM");
      }) as unknown as typeof fs.watch);
      expect(() => watcher.watch("/d", () => undefined)).to.throw("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM");
    });

    it("o evento 'error' do FSWatcher vai para onError", () => {
      const f = fake();
      const errors: Error[] = [];
      f.watcher.watch("/d", () => undefined, (e: Error) => errors.push(e));
      const boom = new Error("boom");
      f.fs.emit("error", boom);
      expect(errors).to.deep.equal([boom]);
    });

    it("'error' sem onError não lança", () => {
      const f = fake();
      f.watcher.watch("/d", () => undefined);
      expect(() => f.fs.emit("error", new Error("boom"))).to.not.throw();
    });

    it("exceção de onEvent vai para onError e não escapa do handler", async () => {
      const f = fake();
      const errors: Error[] = [];
      f.watcher.watch(
        "/d",
        () => {
          throw new Error("bug do chamador");
        },
        (e: Error) => errors.push(e),
      );
      await Promise.resolve();
      expect(() => f.fs.listener!("change", "a.md")).to.not.throw();
      expect(errors.map((e) => e.message)).to.deep.equal(["bug do chamador"]);
    });

    it("exceção de onError não escapa (nem do handler nem do 'error')", () => {
      const f = fake();
      f.watcher.watch(
        "/d",
        () => {
          throw new Error("a");
        },
        () => {
          throw new Error("b");
        },
      );
      expect(() => f.fs.listener!("change", "a.md")).to.not.throw();
      expect(() => f.fs.emit("error", new Error("c"))).to.not.throw();
    });

    it("exceção de onEvent sem onError é engolida", () => {
      const f = fake();
      f.watcher.watch("/d", () => {
        throw new Error("a");
      });
      expect(() => f.fs.listener!("change", "a.md")).to.not.throw();
    });

    it("valor não-Error lançado vira Error em onError", () => {
      const f = fake();
      const errors: Error[] = [];
      f.watcher.watch(
        "/d",
        () => {
          throw "texto";
        },
        (e: Error) => errors.push(e),
      );
      f.fs.listener!("change", null);
      expect(errors[0]).to.be.instanceOf(Error);
    });

    describe("promessas rejeitadas dos callbacks", () => {
      let unhandled: unknown[];
      const onUnhandled = (reason: unknown): void => {
        unhandled.push(reason);
      };
      let savedListeners: NodeJS.UnhandledRejectionListener[];

      beforeEach(() => {
        unhandled = [];
        // Mocha fails the run on unhandledRejection: take over while the test runs.
        savedListeners = process.listeners("unhandledRejection");
        process.removeAllListeners("unhandledRejection");
        process.on("unhandledRejection", onUnhandled);
      });
      afterEach(() => {
        process.removeListener("unhandledRejection", onUnhandled);
        for (const l of savedListeners) process.on("unhandledRejection", l);
      });

      // unhandledRejection fires after the microtask queue drains.
      const settle = (): Promise<void> => delay(50);

      it("onEvent que rejeita é reportado por onError, sem unhandledRejection", async () => {
        const f = fake();
        const errors: Error[] = [];
        f.watcher.watch(
          "/d",
          (() => Promise.reject(new Error("async bug"))) as unknown as () => void,
          (e: Error) => errors.push(e),
        );
        f.fs.listener!("change", "a.md");
        await settle();
        expect(errors.map((e) => e.message)).to.deep.equal(["async bug"]);
        expect(unhandled).to.deep.equal([]);
      });

      it("onEvent que rejeita sem onError é engolido, sem unhandledRejection", async () => {
        const f = fake();
        f.watcher.watch("/d", (() => Promise.reject(new Error("x"))) as unknown as () => void);
        f.fs.listener!("change", "a.md");
        await settle();
        expect(unhandled).to.deep.equal([]);
      });

      it("onError que rejeita é engolido, sem unhandledRejection", async () => {
        const f = fake();
        f.watcher.watch(
          "/d",
          () => {
            throw new Error("a");
          },
          (() => Promise.reject(new Error("b"))) as unknown as (e: Error) => void,
        );
        f.fs.listener!("change", "a.md");
        f.fs.emit("error", new Error("c"));
        await settle();
        expect(unhandled).to.deep.equal([]);
      });
    });

    it("close() fecha o FSWatcher uma só vez e silencia eventos tardios", () => {
      const f = fake();
      let events = 0;
      let errs = 0;
      const handle = f.watcher.watch(
        "/d",
        () => {
          events += 1;
        },
        () => {
          errs += 1;
        },
      );
      handle.close();
      handle.close();
      f.fs.listener!("change", "a.md");
      f.fs.emit("error", new Error("tarde"));
      expect(f.fs.closed).to.equal(1);
      expect(events).to.equal(0);
      expect(errs).to.equal(0);
    });
  });
});
