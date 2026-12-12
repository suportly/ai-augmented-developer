/**
 * Thin abstraction over the file-system operations the spec-explorer needs.
 *
 * The production implementation (`VsCodeFileSystem`, in `./vscodeFileSystem`)
 * wraps the VS Code API so tests can swap in an in-memory fake without booting
 * an extension host. This file must stay free of the `vscode` module so the
 * interface can be reused by Node-only consumers.
 */
export interface FileSystem {
  /**
   * List all files matching a glob pattern relative to a folder URI
   * (e.g. "specs/*\/spec.md"). Returns absolute fs paths.
   */
  findFiles(folderFsPath: string, pattern: string): Promise<string[]>;

  /** Read a file as UTF-8 text. */
  readFileText(absoluteFsPath: string): Promise<string>;

  /** Test whether a file exists (no follow-symlink concerns at our layer). */
  exists(absoluteFsPath: string): Promise<boolean>;
}
