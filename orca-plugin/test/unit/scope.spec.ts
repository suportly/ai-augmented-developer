import { expect } from "chai";
import { resolveScope } from "../../src/specs/scope";
import type { HostPort } from "../../src/specs/ports";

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

function row(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "w1",
    kind: "worktree",
    name: "main",
    projectId: "p1",
    path: "/work/alpha",
    branch: "main",
    hostId: "local",
    ...over,
  };
}

function host(rows: unknown, focusId: unknown = "w1", extra: Record<string, unknown> = {}): FakeHost {
  return new FakeHost({
    "workspace.readContext": { workspaceId: focusId },
    "workspace.list": { workspaces: rows, ...extra },
  });
}

describe("resolveScope", () => {
  it("returns only the rows of the focused project and marks the focused one", async () => {
    const h = host([
      row(),
      row({ id: "w2", name: "feat", path: "/work/alpha-feat", branch: "feat" }),
      row({ id: "x1", projectId: "p2", path: "/work/beta" }),
    ]);
    const scope = await resolveScope(h);
    expect(scope.worktrees.map((w) => w.id)).to.deep.equal(["w1", "w2"]);
    expect(scope.worktrees.map((w) => w.current)).to.deep.equal([true, false]);
    expect(scope.truncated).to.equal(false);
    expect(scope.focusId).to.equal("w1");
    expect(scope.worktrees[1]).to.include({ name: "feat", path: "/work/alpha-feat", branch: "feat", remote: false });
  });

  it("matches the readContext id and the list id by plain string equality", async () => {
    const id = "identity:wt2:local:0000-aaaa";
    const scope = await resolveScope(host([row({ id })], id));
    expect(scope.worktrees).to.have.length(1);
    expect(scope.worktrees[0].current).to.equal(true);
  });

  it("marks ssh: and runtime: hosts as remote", async () => {
    const scope = await resolveScope(
      host([
        row(),
        row({ id: "r1", hostId: "ssh:box-1", path: "/srv/a" }),
        row({ id: "r2", hostId: "runtime:abc", path: "/srv/b" }),
        row({ id: "r3", hostId: "SSH:Box-2", path: "/srv/c" }),
      ]),
    );
    expect(scope.worktrees.map((w) => w.remote)).to.deep.equal([false, true, true, true]);
  });

  it("marks WSL paths as remote regardless of case", async () => {
    const scope = await resolveScope(
      host([
        row(),
        row({ id: "a", path: "\\\\wsl.localhost\\Ubuntu\\home\\x" }),
        row({ id: "b", path: "\\\\wsl$\\Ubuntu\\home\\x" }),
        row({ id: "c", path: "//wsl.localhost/Ubuntu/home/x" }),
        row({ id: "d", path: "\\\\WSL.LOCALHOST\\Ubuntu\\home\\x" }),
        row({ id: "e", path: "//WSL.Localhost/Ubuntu/home/x" }),
      ]),
    );
    expect(scope.worktrees.map((w) => w.remote)).to.deep.equal([false, true, true, true, true, true]);
  });

  it("catches WSL UNC variants (slashes mixed, \\\\?\\UNC prefix, leading space)", async () => {
    const paths = [
      "//wsl$/U/x",
      "\\\\?\\UNC\\wsl$\\U\\x",
      "\\\\?\\UNC\\wsl.localhost\\U\\x",
      "//?/UNC/wsl$/U/x",
      "\\\\wsl.localhost/U/x",
      "//wsl.localhost\\U",
      " \\\\wsl$\\U",
      "\\\\wsl$",
    ];
    const scope = await resolveScope(host([row(), ...paths.map((path, i) => row({ id: `v${i}`, path }))]));
    expect(scope.worktrees.map((w) => w.remote)).to.deep.equal([false, ...paths.map(() => true)]);
  });

  it("does not mark local paths that merely mention wsl as remote", async () => {
    const paths = ["/home/u/wsl.localhost/x", "C:\\work\\wsl$\\x", "/work/wslfoo", "//wsl.localhostile/x", "//wslx/y"];
    const scope = await resolveScope(host([row(), ...paths.map((path, i) => row({ id: `l${i}`, path }))]));
    expect(scope.worktrees.map((w) => w.remote)).to.deep.equal([false, ...paths.map(() => false)]);
  });

  it("compares hostId local without regard to case", async () => {
    const scope = await resolveScope(
      host([row({ hostId: "LOCAL" }), row({ id: "m", path: "/work/m", hostId: "Local" })]),
    );
    expect(scope.worktrees.map((w) => w.remote)).to.deep.equal([false, false]);
  });

  it("exposes the projectId when a focus is resolved", async () => {
    const scope = await resolveScope(host([row(), row({ id: "x", projectId: "p2" })]));
    expect(scope.projectId).to.equal("p1");
    expect((await resolveScope(host([row()], ""))).projectId).to.equal(undefined);
  });

  it("carries truncated into the empty scope when the focus is missing from the cut list", async () => {
    const missing = await resolveScope(host([row({ id: "other" })], "w1", { truncated: true }));
    expect(missing.worktrees).to.deep.equal([]);
    expect(missing.truncated).to.equal(true);
    const noProject = await resolveScope(host([row({ projectId: undefined })], "w1", { truncated: true }));
    expect(noProject.worktrees).to.deep.equal([]);
    expect(noProject.truncated).to.equal(true);
  });

  it("reports truncated false when the list could not be read", async () => {
    const failing = new FakeHost({
      "workspace.readContext": { workspaceId: "w1" },
      "workspace.list": () => {
        throw new Error("boom");
      },
    });
    expect((await resolveScope(failing)).truncated).to.equal(false);
    const bad = new FakeHost({
      "workspace.readContext": { workspaceId: "w1" },
      "workspace.list": { workspaces: "no", truncated: true },
    });
    expect((await resolveScope(bad)).truncated).to.equal(false);
  });

  it("treats null, missing and local hostId as local", async () => {
    const scope = await resolveScope(
      host([
        row({ hostId: null }),
        row({ id: "m", path: "/work/m", hostId: undefined }),
        row({ id: "l", path: "/work/l", hostId: "local" }),
      ]),
    );
    expect(scope.worktrees.map((w) => w.remote)).to.deep.equal([false, false, false]);
  });

  it("treats an unknown or non-string hostId as remote (never reads disk)", async () => {
    const scope = await resolveScope(
      host([row(), row({ id: "u", hostId: "mystery" }), row({ id: "n", hostId: 7 })]),
    );
    expect(scope.worktrees.map((w) => w.remote)).to.deep.equal([false, true, true]);
  });

  it("propagates truncated from the host", async () => {
    const scope = await resolveScope(host([row()], "w1", { truncated: true }));
    expect(scope.truncated).to.equal(true);
    expect(scope.worktrees).to.have.length(1);
  });

  it("returns an empty scope when nothing is focused", async () => {
    for (const ctx of [{}, { workspaceId: null }, { workspaceId: "" }, { workspaceId: 5 }, null, "x"]) {
      const h = new FakeHost({
        "workspace.readContext": ctx,
        "workspace.list": { workspaces: [row()] },
      });
      const scope = await resolveScope(h);
      expect(scope.worktrees, JSON.stringify(ctx)).to.deep.equal([]);
      expect(scope.focusId).to.equal(undefined);
    }
  });

  it("returns an empty scope when readContext fails", async () => {
    const h = new FakeHost({
      "workspace.readContext": () => {
        throw new Error("boom");
      },
      "workspace.list": { workspaces: [row()] },
    });
    const scope = await resolveScope(h);
    expect(scope.worktrees).to.deep.equal([]);
  });

  it("returns an empty scope when workspace.list fails or is malformed", async () => {
    const failing = new FakeHost({
      "workspace.readContext": { workspaceId: "w1" },
      "workspace.list": () => {
        throw new Error("boom");
      },
    });
    expect((await resolveScope(failing)).worktrees).to.deep.equal([]);
    for (const list of [undefined, null, 3, "x", {}, { workspaces: "no" }, []]) {
      const h = new FakeHost({
        "workspace.readContext": { workspaceId: "w1" },
        "workspace.list": list,
      });
      const scope = await resolveScope(h);
      expect(scope.worktrees, JSON.stringify(list)).to.deep.equal([]);
      expect(scope.truncated).to.equal(false);
    }
  });

  it("returns an empty scope when the focused workspace is not in the list", async () => {
    const scope = await resolveScope(host([row({ id: "other" })], "w1"));
    expect(scope.worktrees).to.deep.equal([]);
  });

  it("returns an empty scope when the focused row has no projectId", async () => {
    const scope = await resolveScope(
      host([row({ projectId: undefined }), row({ id: "w2", projectId: undefined })]),
    );
    expect(scope.worktrees).to.deep.equal([]);
  });

  it("skips malformed rows without throwing", async () => {
    const scope = await resolveScope(
      host([
        null,
        "x",
        42,
        row({ id: 9 }),
        row({ id: "nopath", path: undefined }),
        row({ id: "empty", path: "" }),
        row({ id: "ok", name: 5, branch: {} }),
        row(),
      ]),
    );
    expect(scope.worktrees.map((w) => w.id)).to.deep.equal(["ok", "w1"]);
    expect(scope.worktrees[0].name).to.equal("");
    expect(scope.worktrees[0].branch).to.equal(undefined);
  });

  it("keeps a remote row that has no path, but never as a readable local one", async () => {
    const scope = await resolveScope(host([row(), row({ id: "r", hostId: "ssh:h", path: undefined })]));
    const remote = scope.worktrees.find((w) => w.id === "r");
    expect(remote).to.include({ remote: true, path: "" });
  });

  it("tolerates a hostile getter in a row", async () => {
    const hostile = Object.defineProperty({}, "id", {
      get() {
        throw new Error("hostile");
      },
      enumerable: true,
    });
    const scope = await resolveScope(host([hostile, row()]));
    expect(scope.worktrees.map((w) => w.id)).to.deep.equal(["w1"]);
  });

  describe("listedIds (T020: prune without a resolvable focus)", () => {
    it("lists the ids of every workspace of a complete list, whatever the project", async () => {
      const scope = await resolveScope(host([row(), row({ id: "x", projectId: "p2" }), row({ id: 9 })]));
      expect(scope.listedIds).to.deep.equal(["w1", "x"]);
    });

    it("is set even when nothing is focused or the focus is not in the list", async () => {
      expect((await resolveScope(host([row()], ""))).listedIds).to.deep.equal(["w1"]);
      expect((await resolveScope(host([row({ id: "o" })], "w1"))).listedIds).to.deep.equal(["o"]);
      expect((await resolveScope(host([row({ projectId: undefined })]))).listedIds).to.deep.equal(["w1"]);
    });

    it("is absent for a truncated list, a malformed list or a failing host", async () => {
      expect((await resolveScope(host([row()], "w1", { truncated: true }))).listedIds).to.equal(undefined);
      expect((await resolveScope(host([row()], "", { truncated: true }))).listedIds).to.equal(undefined);
      expect((await resolveScope(host("no"))).listedIds).to.equal(undefined);
      const failing = new FakeHost({
        "workspace.readContext": { workspaceId: "w1" },
        "workspace.list": () => {
          throw new Error("boom");
        },
      });
      expect((await resolveScope(failing)).listedIds).to.equal(undefined);
      const readFailing = new FakeHost({
        "workspace.readContext": () => {
          throw new Error("boom");
        },
        "workspace.list": { workspaces: [row()] },
      });
      expect((await resolveScope(readFailing)).listedIds).to.equal(undefined);
    });
  });

  it("only calls read methods", async () => {
    const h = host([row()]);
    await resolveScope(h);
    expect(h.calls.map((c) => c.method).sort()).to.deep.equal(["workspace.list", "workspace.readContext"]);
  });
});
