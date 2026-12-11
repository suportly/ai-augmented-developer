import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";

const pkgPath = path.resolve(__dirname, "..", "..", "package.json");

function readPkg(): Record<string, any> {
  return JSON.parse(fs.readFileSync(pkgPath, "utf8"));
}

describe("orca-plugin bootstrap", () => {
  it("declara os scripts typecheck, test e sync-vendor", () => {
    const scripts = readPkg().scripts ?? {};
    expect(scripts).to.have.property("typecheck");
    expect(scripts).to.have.property("test");
    expect(scripts).to.have.property("sync-vendor");
  });

  it("nao declara dependencies de runtime", () => {
    expect(readPkg()).to.not.have.property("dependencies");
  });

  it("declara a cadeia de dev esperada em devDependencies", () => {
    const dev = Object.keys(readPkg().devDependencies ?? {});
    for (const name of [
      "typescript",
      "mocha",
      "chai",
      "ts-node",
      "@types/node",
      "@types/mocha",
      "@types/chai",
    ]) {
      expect(dev, name).to.include(name);
    }
  });
});
