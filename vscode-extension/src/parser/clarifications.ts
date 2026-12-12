/**
 * Extract `[NEEDS CLARIFICATION:cl-N <question>]` markers from a Markdown
 * source string.
 *
 * Markers without a `cl-N` id (legacy free-form markers) are intentionally
 * ignored — assigning ids is the `clarify` skill's job, not this parser's.
 */

import type { Clarification } from './types';

const BOM = '﻿';

// `[NEEDS CLARIFICATION:` then optional whitespace, then `cl-<N>`, at least
// one whitespace char, then the question body (anything except `]`, line
// breaks included), closed by the first `]`. Markers do not nest: an opener
// inside a body is part of that body.
//
// Scanned with `indexOf` plus one sticky id regex instead of one global
// regex. The old `[^\]]*\]` tail backtracked over the whitespace in front of it
// whenever no `]` followed, which is quadratic on 1 MB of
// `[NEEDS CLARIFICATION: cl-1 ` without a closing bracket. Here a start with no
// `]` after it ends the scan (no later start can close either), and every
// other start moves the cursor forward, so the scan is linear.
const OPENER = '[NEEDS CLARIFICATION:';
const ID_PATTERN = /\s*(cl-\d+)/y;
const WHITESPACE = /\s/;

export function extractClarifications(source: string): Clarification[] {
  if (!source) {
    return [];
  }

  const normalized = source.startsWith(BOM) ? source.slice(BOM.length) : source;
  const lines = normalized.split(/\r?\n/);

  // Map each line's start offset within `normalized`, accounting for either
  // `\n` or `\r\n` line endings.
  const lineStartOffsets: number[] = new Array(lines.length);
  let cursor = 0;
  for (let i = 0; i < lines.length; i += 1) {
    lineStartOffsets[i] = cursor;
    cursor += lines[i].length;
    if (cursor < normalized.length && normalized[cursor] === '\r') {
      cursor += 1;
    }
    if (cursor < normalized.length && normalized[cursor] === '\n') {
      cursor += 1;
    }
  }

  function lineForOffset(offset: number): number {
    let lo = 0;
    let hi = lineStartOffsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (lineStartOffsets[mid] <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo + 1;
  }

  const results: Clarification[] = [];
  let from = 0;
  for (;;) {
    const start = normalized.indexOf(OPENER, from);
    if (start === -1) {
      break;
    }
    const idStart = start + OPENER.length;
    ID_PATTERN.lastIndex = idStart;
    const idMatch = ID_PATTERN.exec(normalized);
    const idEnd = idMatch === null ? -1 : idStart + idMatch[0].length;
    if (idMatch === null || !WHITESPACE.test(normalized.charAt(idEnd))) {
      from = start + 1;
      continue;
    }
    const close = normalized.indexOf(']', idEnd);
    if (close === -1) {
      break;
    }
    results.push({
      id: idMatch[1],
      question: normalized.slice(idEnd, close).trim(),
      line: lineForOffset(start),
    });
    from = close + 1;
  }

  return results;
}
