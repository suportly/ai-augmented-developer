import { constants, type Stats } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import * as path from "node:path";
import type { FileSystem } from "../vendor/io/filesystem";

const UTF8_BOM = "﻿";
// The worker parses these files synchronously and they may come from a repository the user
// does not trust. A real spec.md or tasks.md is tens of KiB (the largest in this repo is ~60 KiB).
const MAX_FILE_BYTES = 512 * 1024;
// O_NOFOLLOW is absent on some platforms (Windows); the lstat check still applies there.
// O_NONBLOCK keeps a racing swap to a FIFO from blocking the open.
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function refusal(reason: string, filePath: string): Error {
  return new Error(`refusing to read ${filePath}: ${reason}`);
}

function assertRegularFile(st: Stats, filePath: string): void {
  if (st.isSymbolicLink()) throw refusal("is a symlink", filePath);
  if (!st.isFile()) throw refusal("is not a regular file", filePath);
  if (st.size > MAX_FILE_BYTES) {
    throw refusal(`is larger than ${MAX_FILE_BYTES / 1024} KiB`, filePath);
  }
}

function parsePattern(pattern: string): string[] {
  if (/^([\\/]|[A-Za-z]:)/.test(pattern)) {
    throw new TypeError(`pattern must be relative, got: ${pattern}`);
  }
  const segments = pattern.split(/[\\/]/).filter((s) => s !== "" && s !== ".");
  if (segments.length === 0) throw new TypeError("pattern is empty");
  for (const seg of segments) {
    if (seg === "..") throw new TypeError(`pattern must not contain '..': ${pattern}`);
    if (seg !== "*" && /[*?[\]{}]/.test(seg)) {
      throw new TypeError(`unsupported wildcard in segment '${seg}': ${pattern}`);
    }
  }
  return segments;
}

/**
 * Read-only Node implementation of the vendored FileSystem port.
 *
 * - `findFiles` supports only `*` as a wildcard (one per segment); anything else throws a
 *   TypeError on purpose. It never follows symlinks, and a literal last segment must be a
 *   regular file.
 * - `exists` is true only for regular files (symlinks, directories and special files are not).
 * - `readFileText` refuses symlinks, non-regular files and files over 512 KiB.
 * - Only the last path component is checked for symlinks: callers must pass paths produced by
 *   `findFiles` (which never follows them), not arbitrary paths.
 */
export class NodeFileSystem implements FileSystem {
  async findFiles(folderFsPath: string, pattern: string): Promise<string[]> {
    const segments = parsePattern(pattern);
    let current = [folderFsPath];
    for (let i = 0; i < segments.length; i++) {
      const last = i === segments.length - 1;
      const seg = segments[i];
      const next: string[] = [];
      for (const dir of current) {
        if (seg === "*") {
          let entries;
          try {
            entries = await readdir(dir, { withFileTypes: true });
          } catch (err) {
            if (isMissing(err)) continue;
            throw err;
          }
          for (const e of entries) {
            if (e.isSymbolicLink()) continue;
            if (!last && !e.isDirectory()) continue;
            next.push(path.join(dir, e.name));
          }
        } else {
          const candidate = path.join(dir, seg);
          try {
            const st = await lstat(candidate);
            if (st.isSymbolicLink() || (last ? !st.isFile() : !st.isDirectory())) continue;
          } catch (err) {
            if (isMissing(err)) continue;
            throw err;
          }
          next.push(candidate);
        }
      }
      current = next;
    }
    return current.sort();
  }

  async readFileText(absoluteFsPath: string): Promise<string> {
    assertRegularFile(await lstat(absoluteFsPath), absoluteFsPath);
    let handle;
    try {
      handle = await open(absoluteFsPath, OPEN_FLAGS);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ELOOP") {
        throw refusal("is a symlink", absoluteFsPath);
      }
      throw err;
    }
    try {
      // Re-check on the open handle so a swap after lstat cannot slip through.
      assertRegularFile(await handle.stat(), absoluteFsPath);
      const text = await handle.readFile({ encoding: "utf8" });
      return text.startsWith(UTF8_BOM) ? text.slice(UTF8_BOM.length) : text;
    } finally {
      await handle.close();
    }
  }

  async exists(absoluteFsPath: string): Promise<boolean> {
    try {
      const st = await lstat(absoluteFsPath);
      return st.isFile() && !st.isSymbolicLink();
    } catch (err) {
      if (isMissing(err)) return false;
      throw err;
    }
  }
}
