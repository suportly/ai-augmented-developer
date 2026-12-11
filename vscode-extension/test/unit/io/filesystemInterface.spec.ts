import { expect } from 'chai';
import { readFileSync } from 'fs';
import * as path from 'path';

// `FileSystem` is copied into the Node-only Orca plugin, so its source file
// must stay free of the host-only `vscode` module.
describe('io/filesystem.ts (FileSystem interface)', () => {
  const source = readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'io', 'filesystem.ts'),
    'utf-8',
  );

  it("does not import from 'vscode'", () => {
    expect(source).to.not.contain("from 'vscode'");
  });

  it('exports the FileSystem interface', () => {
    expect(source).to.match(/export interface FileSystem\b/);
  });
});
