import { expect } from "chai";
import { openArtifact, type OpenArtifactDeps } from "../../src/specs/openArtifact";
import type { HostPort } from "../../src/specs/ports";
import type { SpecRow, WorktreeGroup } from "../../src/protocol";

type Reply = unknown | (() => unknown);

class FakeHost implements HostPort {
  calls: Array<{ method: string; params?: unknown }> = [];
  constructor(private readonly replies: Record<string, Reply>) {}
  async call(method: string, params?: unknown): Promise<unknown> {
    this.calls.push({ method, params });
    const reply = this.replies[method];
    if (typeof reply === "function") return (reply as () => unknown)();
    return reply;
  }
}

function spec(specDirName: string, over: Partial<SpecRow> = {}): SpecRow {
  return {
    specDirName,
    specId: specDirName.slice(0, 4),
    title: "t",
    status: "approved",
    pipelineState: "spec",
    tasksDone: 0,
    tasksTotal: 0,
    openClarifications: 0,
    hasPlan: true,
    hasTasks: true,
    ...over,
  };
}

function group(workspaceId: string, specs: SpecRow[]): WorktreeGroup {
  return { workspaceId, name: workspaceId, branch: "main", current: false, remote: false, specs };
}

const snapshot = {
  groups: [
    group("w1", [
      spec("0001-bare", { hasPlan: false, hasTasks: false }),
      spec("0002-full"),
      spec("0003-noTasks", { hasTasks: false }),
    ]),
    group("w2", [spec("0002-full")]),
  ],
};

function okHost(focusId = "w1", extra: Record<string, Reply> = {}): FakeHost {
  return new FakeHost({
    "workspace.readContext": { workspaceId: focusId },
    "workspace.open": { opened: true },
    "editor.open": { opened: true },
    ...extra,
  });
}

const req = (over: Record<string, unknown> = {}): never =>
  ({ workspaceId: "w1", specDirName: "0002-full", artifact: "plan", ...over }) as never;

/** Records exists/onStale invocations. */
function spies(existsResult: boolean | (() => boolean | Promise<boolean>) = true) {
  const existsCalls: Array<[string, string]> = [];
  const staleCalls: string[] = [];
  const deps: OpenArtifactDeps = {
    exists: (wid, rel) => {
      existsCalls.push([wid, rel]);
      return typeof existsResult === "function" ? existsResult() : existsResult;
    },
    onStale: (wid) => {
      staleCalls.push(wid);
    },
  };
  return { deps, existsCalls, staleCalls };
}

const MISSING = { opened: false, reason: "missing" };

describe("openArtifact: missing artifacts", () => {
  describe("flags from the snapshot", () => {
    it("plan of a spec with hasPlan false is missing and never touches the host", async () => {
      const h = okHost("w1");
      const s = spies(true);
      const res = await openArtifact(h, snapshot, req({ specDirName: "0001-bare", artifact: "plan" }), s.deps);
      expect(res).to.deep.equal(MISSING);
      expect(h.calls).to.have.length(0);
    });

    it("tasks of a spec with hasTasks false is missing and never touches the host", async () => {
      const h = okHost("w1");
      const s = spies(true);
      const res = await openArtifact(h, snapshot, req({ specDirName: "0003-noTasks", artifact: "tasks" }), s.deps);
      expect(res).to.deep.equal(MISSING);
      expect(h.calls).to.have.length(0);
    });

    it("a missing plan in a worktree not in focus does not move the focus (no workspace.open)", async () => {
      const h = okHost("w2");
      const res = await openArtifact(h, snapshot, req({ specDirName: "0001-bare", artifact: "plan" }), spies().deps);
      expect(res).to.deep.equal(MISSING);
      expect(h.calls.map((c) => c.method)).to.not.include("workspace.open");
      expect(h.calls).to.have.length(0);
    });

    it("also applies without deps (flags are known from the snapshot)", async () => {
      const h = okHost("w1");
      const res = await openArtifact(h, snapshot, req({ specDirName: "0001-bare", artifact: "plan" }));
      expect(res).to.deep.equal(MISSING);
      expect(h.calls).to.have.length(0);
    });

    it("spec.md of the same spec still opens", async () => {
      const h = okHost("w1");
      const s = spies(true);
      const res = await openArtifact(h, snapshot, req({ specDirName: "0001-bare", artifact: "spec" }), s.deps);
      expect(res).to.deep.equal({ opened: true });
      const call = h.calls.find((c) => c.method === "editor.open");
      expect(call?.params).to.deep.equal({ workspaceId: "w1", path: "specs/0001-bare/spec.md" });
    });

    it("plan of a spec with hasTasks false (hasPlan true) still opens; tasks does not", async () => {
      const h = okHost("w1");
      const s = spies(true);
      expect(await openArtifact(h, snapshot, req({ specDirName: "0003-noTasks", artifact: "plan" }), s.deps)).to.deep.equal({
        opened: true,
      });
      expect(await openArtifact(h, snapshot, req({ specDirName: "0003-noTasks", artifact: "tasks" }), s.deps)).to.deep.equal(
        MISSING,
      );
    });

    it("does not call onStale for a flag-based missing", async () => {
      const s = spies(true);
      await openArtifact(okHost("w1"), snapshot, req({ specDirName: "0001-bare", artifact: "plan" }), s.deps);
      expect(s.staleCalls).to.have.length(0);
    });
  });

  describe("file deleted after the listing (exists says false)", () => {
    it("returns missing, calls onStale once with the workspaceId, and never touches the host", async () => {
      const h = okHost("w1");
      const s = spies(false);
      const res = await openArtifact(h, snapshot, req({ workspaceId: "w2" }), s.deps);
      expect(res).to.deep.equal(MISSING);
      expect(s.staleCalls).to.deep.equal(["w2"]);
      expect(h.calls).to.have.length(0);
    });

    it("asks exists with the workspaceId and the worktree-relative path", async () => {
      const s = spies(true);
      await openArtifact(okHost("w1"), snapshot, req({ artifact: "tasks" }), s.deps);
      expect(s.existsCalls).to.deep.equal([["w1", "specs/0002-full/tasks.md"]]);
    });

    it("supports an async exists", async () => {
      const h = okHost("w1");
      const s = spies(() => Promise.resolve(false));
      expect(await openArtifact(h, snapshot, req(), s.deps)).to.deep.equal(MISSING);
      expect(s.staleCalls).to.deep.equal(["w1"]);
      expect(h.calls).to.have.length(0);
    });

    it("spec is missing only by exists (there is no hasSpec flag)", async () => {
      const h = okHost("w1");
      const s = spies(false);
      expect(await openArtifact(h, snapshot, req({ artifact: "spec" }), s.deps)).to.deep.equal(MISSING);
      expect(s.staleCalls).to.deep.equal(["w1"]);
      expect(h.calls).to.have.length(0);
    });

    for (const [label, value] of [
      ["undefined", undefined],
      ["1", 1],
      ["'true'", "true"],
      ["null", null],
    ] as Array<[string, unknown]>) {
      it(`a non-boolean exists result (${label}) counts as missing and calls onStale`, async () => {
        const h = okHost("w1");
        const s = spies(() => value as never);
        expect(await openArtifact(h, snapshot, req(), s.deps)).to.deep.equal(MISSING);
        expect(s.staleCalls).to.deep.equal(["w1"]);
        expect(h.calls).to.have.length(0);
      });
    }

    it("exists true: opens normally and onStale is not called", async () => {
      const h = okHost("w1");
      const s = spies(true);
      expect(await openArtifact(h, snapshot, req(), s.deps)).to.deep.equal({ opened: true });
      expect(s.staleCalls).to.have.length(0);
    });

    it("existence is checked after validation: an invalid request never reaches exists", async () => {
      const s = spies(false);
      const res = await openArtifact(okHost("w1"), snapshot, req({ specDirName: "../x" }), s.deps);
      expect(res).to.deep.equal({ opened: false, reason: "invalid" });
      expect(s.existsCalls).to.have.length(0);
      expect(s.staleCalls).to.have.length(0);
    });

    it("existence is checked before workspace.open: exists observes no host acting calls yet", async () => {
      const h = okHost("w1");
      let actingBefore = -1;
      const deps: OpenArtifactDeps = {
        exists: () => {
          actingBefore = h.calls.filter((c) => c.method === "workspace.open" || c.method === "editor.open").length;
          return true;
        },
      };
      await openArtifact(h, snapshot, req({ workspaceId: "w2" }), deps);
      expect(actingBefore).to.equal(0);
    });

    it("without deps.exists the T014 behaviour is unchanged", async () => {
      const h = okHost("w1");
      expect(await openArtifact(h, snapshot, req(), {})).to.deep.equal({ opened: true });
      expect(await openArtifact(h, snapshot, req())).to.deep.equal({ opened: true });
    });

    it("exists false without onStale still answers missing", async () => {
      const h = okHost("w1");
      const res = await openArtifact(h, snapshot, req(), { exists: () => false });
      expect(res).to.deep.equal(MISSING);
      expect(h.calls).to.have.length(0);
    });
  });

  describe("failing callbacks", () => {
    it("exists that throws is a host failure, with no message and no throw", async () => {
      const h = okHost("w1");
      const deps: OpenArtifactDeps = {
        exists: () => {
          throw new Error("EACCES /secret/path");
        },
        onStale: () => {
          throw new Error("must not be called");
        },
      };
      const res = await openArtifact(h, snapshot, req(), deps);
      expect(res).to.deep.equal({ opened: false, reason: "host" });
      expect(h.calls).to.have.length(0);
    });

    it("exists that rejects is a host failure and does not call onStale", async () => {
      const h = okHost("w1");
      const stale: string[] = [];
      const deps: OpenArtifactDeps = {
        exists: () => Promise.reject(new Error("EIO")),
        onStale: (w) => void stale.push(w),
      };
      expect(await openArtifact(h, snapshot, req(), deps)).to.deep.equal({ opened: false, reason: "host" });
      expect(stale).to.have.length(0);
      expect(h.calls).to.have.length(0);
    });

    it("a deps whose exists getter throws is a host failure and never rejects", async () => {
      const h = okHost("w1");
      const deps = {} as OpenArtifactDeps;
      Object.defineProperty(deps, "exists", {
        get() {
          throw new Error("getter /secret");
        },
      });
      const res = await openArtifact(h, snapshot, req(), deps);
      expect(res).to.deep.equal({ opened: false, reason: "host" });
      expect(h.calls).to.have.length(0);
    });

    it("a deps whose onStale getter throws still answers missing and never rejects", async () => {
      const h = okHost("w1");
      const deps: OpenArtifactDeps = { exists: () => false };
      Object.defineProperty(deps, "onStale", {
        get() {
          throw new Error("getter");
        },
      });
      expect(await openArtifact(h, snapshot, req(), deps)).to.deep.equal(MISSING);
      expect(h.calls).to.have.length(0);
    });

    it("onStale that returns a rejecting thenable gets a rejection handler attached", async () => {
      const seen: unknown[] = [];
      const listener = (reason: unknown): void => void seen.push(reason);
      process.on("unhandledRejection", listener);
      let thenCalled = false;
      try {
        const thenable = {
          then(_ok: unknown, fail: (e: unknown) => void) {
            thenCalled = true;
            fail(new Error("thenable boom"));
          },
        };
        const deps: OpenArtifactDeps = {
          exists: () => false,
          onStale: (() => thenable) as unknown as OpenArtifactDeps["onStale"],
        };
        expect(await openArtifact(okHost("w1"), snapshot, req(), deps)).to.deep.equal(MISSING);
        await new Promise((r) => setTimeout(r, 30));
        expect(thenCalled).to.equal(true);
        expect(seen).to.have.length(0);
      } finally {
        process.off("unhandledRejection", listener);
      }
    });

    it("onStale that throws does not change the missing answer", async () => {
      const deps: OpenArtifactDeps = {
        exists: () => false,
        onStale: () => {
          throw new Error("boom");
        },
      };
      expect(await openArtifact(okHost("w1"), snapshot, req(), deps)).to.deep.equal(MISSING);
    });

    it("onStale that returns a rejected promise causes no unhandledRejection", async () => {
      const seen: unknown[] = [];
      const listener = (reason: unknown): void => void seen.push(reason);
      process.on("unhandledRejection", listener);
      try {
        const deps: OpenArtifactDeps = {
          exists: () => false,
          onStale: (() => Promise.reject(new Error("late boom"))) as unknown as OpenArtifactDeps["onStale"],
        };
        expect(await openArtifact(okHost("w1"), snapshot, req(), deps)).to.deep.equal(MISSING);
        await new Promise((r) => setTimeout(r, 30));
        expect(seen).to.have.length(0);
      } finally {
        process.off("unhandledRejection", listener);
      }
    });
  });

  describe("host errors stay host", () => {
    it("workspace.open failing is host", async () => {
      const h = okHost("w1", { "workspace.open": () => Promise.reject(new Error("x")) });
      const res = await openArtifact(h, snapshot, req({ workspaceId: "w2" }), spies(true).deps);
      expect(res).to.deep.equal({ opened: false, reason: "host" });
    });

    it("editor.open failing is host, and onStale is not called", async () => {
      const h = okHost("w1", {
        "editor.open": () => {
          throw new Error("x");
        },
      });
      const s = spies(true);
      expect(await openArtifact(h, snapshot, req(), s.deps)).to.deep.equal({ opened: false, reason: "host" });
      expect(s.staleCalls).to.have.length(0);
    });
  });
});
