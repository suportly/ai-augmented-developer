import { expect } from "chai";
import { openArtifact } from "../../src/specs/openArtifact";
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
  methods(): string[] {
    return this.calls.map((c) => c.method);
  }
}

function spec(specDirName: string): SpecRow {
  return {
    specDirName,
    specId: specDirName.slice(0, 4),
    title: "t",
    status: "approved",
    pipelineState: "spec → plan",
    tasksDone: 0,
    tasksTotal: 0,
    openClarifications: 0,
    hasPlan: true,
    hasTasks: true,
  };
}

function group(workspaceId: string, specDirNames: string[], over: Partial<WorktreeGroup> = {}): WorktreeGroup {
  return {
    workspaceId,
    name: workspaceId,
    branch: "main",
    current: false,
    remote: false,
    specs: specDirNames.map(spec),
    ...over,
  };
}

const snapshot = {
  groups: [group("w1", ["0002-x", "0003-y"]), group("w2", ["0002-x"]), group("wr", ["0009-z"], { remote: true })],
};

function okHost(focusId: unknown = "w1", extra: Record<string, Reply> = {}): FakeHost {
  return new FakeHost({
    "workspace.readContext": { workspaceId: focusId },
    "workspace.open": { opened: true },
    "editor.open": { opened: true },
    ...extra,
  });
}

const req = (over: Record<string, unknown> = {}): never =>
  ({ workspaceId: "w1", specDirName: "0002-x", artifact: "plan", ...over }) as never;

describe("openArtifact", () => {
  describe("worktree in focus", () => {
    it("calls only editor.open, once, with the worktree-relative path", async () => {
      const h = okHost("w1");
      const res = await openArtifact(h, snapshot, req());
      expect(res).to.deep.equal({ opened: true });
      const editorCalls = h.calls.filter((c) => c.method === "editor.open");
      expect(editorCalls).to.have.length(1);
      expect(editorCalls[0].params).to.deep.equal({ workspaceId: "w1", path: "specs/0002-x/plan.md" });
      expect(h.methods()).to.not.include("workspace.open");
    });

    for (const artifact of ["spec", "plan", "tasks"] as const) {
      it(`resolves ${artifact} to specs/<dir>/${artifact}.md`, async () => {
        const h = okHost("w1");
        await openArtifact(h, snapshot, req({ specDirName: "0003-y", artifact }));
        const call = h.calls.find((c) => c.method === "editor.open");
        expect((call?.params as { path: string }).path).to.equal(`specs/0003-y/${artifact}.md`);
      });
    }
  });

  describe("worktree not in focus", () => {
    it("calls workspace.open and then editor.open, in that order, once each", async () => {
      const h = okHost("w1");
      const res = await openArtifact(h, snapshot, req({ workspaceId: "w2" }));
      expect(res).to.deep.equal({ opened: true });
      const acting = h.calls.filter((c) => c.method !== "workspace.readContext");
      expect(acting.map((c) => c.method)).to.deep.equal(["workspace.open", "editor.open"]);
      expect(acting[0].params).to.deep.equal({ workspaceId: "w2" });
      expect(acting[1].params).to.deep.equal({ workspaceId: "w2", path: "specs/0002-x/plan.md" });
    });

    it("does not call editor.open when workspace.open fails (throws)", async () => {
      const h = okHost("w1", {
        "workspace.open": () => {
          throw new Error("boom: /secret/path");
        },
      });
      const res = await openArtifact(h, snapshot, req({ workspaceId: "w2" }));
      expect(res).to.deep.equal({ opened: false, reason: "host" });
      expect(h.methods()).to.not.include("editor.open");
    });

    it("does not call editor.open when workspace.open rejects", async () => {
      const h = okHost("w1", { "workspace.open": () => Promise.reject(new Error("nope")) });
      const res = await openArtifact(h, snapshot, req({ workspaceId: "w2" }));
      expect(res).to.deep.equal({ opened: false, reason: "host" });
      expect(h.methods()).to.not.include("editor.open");
    });

    it("treats a null readContext as 'not in focus'", async () => {
      const h = okHost("w1", { "workspace.readContext": null });
      const res = await openArtifact(h, snapshot, req());
      expect(res).to.deep.equal({ opened: true });
      expect(h.methods().filter((m) => m !== "workspace.readContext")).to.deep.equal([
        "workspace.open",
        "editor.open",
      ]);
    });

    it("treats a readContext without workspaceId as 'not in focus'", async () => {
      const h = okHost("w1", { "workspace.readContext": { branch: "x" } });
      await openArtifact(h, snapshot, req());
      expect(h.methods()).to.include("workspace.open");
    });

    it("treats a failing readContext as 'not in focus' (workspace.open is called)", async () => {
      const h = okHost("w1", {
        "workspace.readContext": () => {
          throw new Error("down");
        },
      });
      const res = await openArtifact(h, snapshot, req());
      expect(res).to.deep.equal({ opened: true });
      expect(h.methods().filter((m) => m !== "workspace.readContext")).to.deep.equal([
        "workspace.open",
        "editor.open",
      ]);
    });
  });

  describe("workspace.open response is ignored (only a rejection is a failure)", () => {
    for (const [label, reply] of [
      ["undefined", undefined],
      ["{}", {}],
      ["{ opened: false }", { opened: false }],
    ] as Array<[string, unknown]>) {
      it(`still opens the editor when workspace.open answers ${label}`, async () => {
        const h = okHost("w1", { "workspace.open": reply });
        const res = await openArtifact(h, snapshot, req({ workspaceId: "w2" }));
        expect(res).to.deep.equal({ opened: true });
        expect(h.methods().filter((m) => m !== "workspace.readContext")).to.deep.equal([
          "workspace.open",
          "editor.open",
        ]);
      });
    }
  });

  describe("hostile request objects", () => {
    it("returns invalid (does not reject) when a request getter throws", async () => {
      const hostile = {
        get workspaceId(): string {
          throw new Error("getter");
        },
        specDirName: "0002-x",
        artifact: "plan",
      };
      const h = okHost("w1");
      expect(await openArtifact(h, snapshot, hostile as never)).to.deep.equal({ opened: false, reason: "invalid" });
      expect(h.calls).to.have.length(0);
    });

    it("returns invalid when the request is a Proxy whose traps throw", async () => {
      const proxy = new Proxy(
        {},
        {
          get() {
            throw new Error("trap");
          },
          has() {
            throw new Error("trap");
          },
        },
      );
      const h = okHost("w1");
      expect(await openArtifact(h, snapshot, proxy as never)).to.deep.equal({ opened: false, reason: "invalid" });
      expect(h.calls).to.have.length(0);
    });
  });

  describe("responses are not shared between calls", () => {
    it("mutating an invalid response does not affect the next one", async () => {
      const h = okHost("w1");
      const first = (await openArtifact(h, snapshot, null as never)) as { reason?: string };
      try {
        first.reason = "host";
      } catch {
        // a frozen response is also acceptable
      }
      expect(await openArtifact(h, snapshot, null as never)).to.deep.equal({ opened: false, reason: "invalid" });
    });

    it("mutating a host response does not affect the next one", async () => {
      const h = okHost("w1", {
        "editor.open": () => {
          throw new Error("x");
        },
      });
      const first = (await openArtifact(h, snapshot, req())) as { reason?: string };
      try {
        first.reason = "invalid";
      } catch {
        // a frozen response is also acceptable
      }
      expect(await openArtifact(h, snapshot, req())).to.deep.equal({ opened: false, reason: "host" });
    });
  });

  describe("host failures", () => {
    it("returns reason host (no throw, no message) when editor.open throws", async () => {
      const h = okHost("w1", {
        "editor.open": () => {
          throw new Error("secret detail");
        },
      });
      const res = await openArtifact(h, snapshot, req());
      expect(res).to.deep.equal({ opened: false, reason: "host" });
    });

    it("returns reason host when editor.open does not confirm opened: true", async () => {
      const h = okHost("w1", { "editor.open": { opened: false } });
      expect(await openArtifact(h, snapshot, req())).to.deep.equal({ opened: false, reason: "host" });
    });
  });

  describe("refusals (invalid, host never called)", () => {
    const cases: Array<[string, unknown]> = [
      ["unknown workspaceId", req({ workspaceId: "nope" })],
      ["specDirName absent from that group", req({ workspaceId: "w2", specDirName: "0003-y" })],
      ["specDirName absent from the snapshot", req({ specDirName: "0099-none" })],
      ["artifact 'research'", req({ artifact: "research" })],
      ["artifact 'plan.md'", req({ artifact: "plan.md" })],
      ["artifact '../x'", req({ artifact: "../x" })],
      ["artifact 'PLAN'", req({ artifact: "PLAN" })],
      ["artifact missing", req({ artifact: undefined })],
      ["artifact a number", req({ artifact: 1 })],
      ["specDirName '..'", req({ specDirName: ".." })],
      ["specDirName '.'", req({ specDirName: "." })],
      ["specDirName '../0002-x'", req({ specDirName: "../0002-x" })],
      ["specDirName '0002-x/..'", req({ specDirName: "0002-x/.." })],
      ["specDirName with slash", req({ specDirName: "a/b" })],
      ["specDirName with backslash", req({ specDirName: "a\\b" })],
      ["specDirName empty", req({ specDirName: "" })],
      ["specDirName with NUL", req({ specDirName: "0002-x\0" })],
      ["specDirName '__proto__'", req({ specDirName: "__proto__" })],
      ["specDirName 'constructor'", req({ specDirName: "constructor" })],
      ["specDirName 'toString'", req({ specDirName: "toString" })],
      ["workspaceId '__proto__'", req({ workspaceId: "__proto__" })],
      ["workspaceId 'constructor'", req({ workspaceId: "constructor" })],
      ["workspaceId a number", req({ workspaceId: 1 })],
      ["specDirName a number", req({ specDirName: 2 })],
      ["specDirName an array", req({ specDirName: ["0002-x"] })],
      ["specDirName null", req({ specDirName: null })],
      ["remote group", req({ workspaceId: "wr", specDirName: "0009-z" })],
      ["request null", null],
      ["request undefined", undefined],
      ["request a string", "plan"],
      ["request an array", ["w1", "0002-x", "plan"]],
      ["request empty object", {}],
    ];
    for (const [label, request] of cases) {
      it(`refuses ${label}`, async () => {
        const h = okHost("w1");
        const res = await openArtifact(h, snapshot, request as never);
        expect(res).to.deep.equal({ opened: false, reason: "invalid" });
        expect(h.calls).to.have.length(0);
      });
    }

    for (const unsafe of ["..", "a..b", ".", "", "0002\0x", "a\\b", "a/b"]) {
      it(`refuses unsafe specDirName ${JSON.stringify(unsafe)} even when it is in the snapshot`, async () => {
        const bad = { groups: [group("w1", [unsafe])] };
        const h = okHost("w1");
        const res = await openArtifact(h, bad, req({ specDirName: unsafe }));
        expect(res).to.deep.equal({ opened: false, reason: "invalid" });
        expect(h.calls).to.have.length(0);
      });
    }

    it("refuses a snapshot whose groups have a specDirName that is unsafe, even if the request matches", async () => {
      const bad = { groups: [group("w1", ["../evil"])] };
      const h = okHost("w1");
      const res = await openArtifact(h, bad, req({ specDirName: "../evil" }));
      expect(res).to.deep.equal({ opened: false, reason: "invalid" });
      expect(h.calls).to.have.length(0);
    });
  });
});
