/**
 * Pure parser for the bold-key header block of a `spec.md` file.
 *
 * Header shape (see `templates/spec-template.md`):
 *
 *   # Feature specification: <title>
 *
 *   **Branch:** `feature/foo`
 *   **Created:** 2026-04-28
 *   **Status:** Draft
 *   **Spec ID:** 0012
 *   **Language:** en
 *
 *   ---
 *
 * Only the metadata block before the first horizontal rule (`---`) is
 * consumed; downstream sections are out of scope for this task.
 */

import { LINE_BREAK_RE, MAX_INTERPRETED_LINE } from './limits';
import type { SpecStatus } from './types';

export interface SpecHeaderFields {
  title: string | undefined;
  branch: string | undefined;
  language: string | undefined;
  specId: string | undefined;
  status: SpecStatus;
  parseError?: string;
}

const TITLE_PREFIX = '# Feature specification:';
// Only the `**Key:**` head is a regex. The value is the rest of the line and is
// checked in code (`matchKeyLine`): `\s*(.+)$` after the head put two
// overlapping quantifiers in front of a `$` that a line separator (U+2028)
// makes fail, which is quadratic on a long run of spaces.
const BOLD_KEY_HEAD_RE = /^\*\*([^*]+):\*\*/;
const UTF8_BOM = '﻿';

const STATUS_MAP: Record<string, SpecStatus> = {
  draft: 'draft',
  'in review': 'in review',
  approved: 'approved',
  implemented: 'implemented',
  'pr open': 'pr open',
  merged: 'merged',
};

// A known value may be followed by a free-text suffix, but only when it is
// set apart by ` — `, ` - ` or ` (`: `PR Open — #34`, `Merged — \`abc\` (v1)`.
// Anything else after the value (`Approved by legal`, `Drafting`) is not a
// status and stays `unknown`.
// The value is already lowercased when this runs.
const STATUS_SUFFIX_RE = new RegExp(
  `^(${Object.keys(STATUS_MAP).join('|')})(?:\\s+[—-]\\s|\\s+\\()`,
);

// HTML comments the template leaves after the value (`Draft <!-- Draft | ... -->`).
// A comment that is never closed drops the rest of the line. Two `indexOf` scans
// keep it linear: a regex with a lazy `.*?` is quadratic on many `<!--` without `-->`.
function stripHtmlComments(value: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    const open = value.indexOf('<!--', from);
    if (open === -1) {
      return out + value.slice(from);
    }
    out += value.slice(from, open);
    const close = value.indexOf('-->', open + 4);
    if (close === -1) {
      return out;
    }
    from = close + 3;
  }
}

function stripBackticks(value: string): string {
  if (value.length >= 2 && value.startsWith('`') && value.endsWith('`')) {
    return value.slice(1, -1);
  }
  return value;
}

function normaliseStatus(raw: string): {
  status: SpecStatus;
  parseError?: string;
} {
  const key = stripBackticks(stripHtmlComments(raw).trim()).trim().toLowerCase();
  const mapped = STATUS_MAP[key];
  if (mapped !== undefined) {
    return { status: mapped };
  }
  const suffixed = STATUS_SUFFIX_RE.exec(key);
  if (suffixed !== null) {
    return { status: STATUS_MAP[suffixed[1]] };
  }
  return {
    status: 'unknown',
    parseError: `Unrecognised Status value: "${raw}"`,
  };
}

// `**Key:** value`. Same lines as the old `^\*\*([^*]+):\*\*\s*(.+)$`: some
// text after `:**` (blanks alone count, as an empty value), none of it a line
// break once the leading blanks are skipped.
function matchKeyLine(line: string): { key: string; value: string } | undefined {
  const head = BOLD_KEY_HEAD_RE.exec(line);
  if (!head) {
    return undefined;
  }
  const rest = line.slice(head[0].length);
  const value = rest.trimStart();
  const ok =
    value === ''
      ? rest !== '' && !LINE_BREAK_RE.test(rest.charAt(rest.length - 1))
      : !LINE_BREAK_RE.test(value);
  return ok ? { key: head[1], value: value.trimEnd() } : undefined;
}

export function parseSpec(source: string): SpecHeaderFields {
  const normalised = source.startsWith(UTF8_BOM) ? source.slice(UTF8_BOM.length) : source;
  const lines = normalised.split(/\r?\n/);

  let title: string | undefined;
  let branch: string | undefined;
  let language: string | undefined;
  let specId: string | undefined;
  let status: SpecStatus = 'unknown';
  let parseError: string | undefined;
  let sawStatusKey = false;

  for (const line of lines) {
    if (title === undefined && line.startsWith(TITLE_PREFIX)) {
      title = line.slice(TITLE_PREFIX.length).trim() || undefined;
      continue;
    }

    if (line.trim() === '---') {
      break;
    }

    if (line.length > MAX_INTERPRETED_LINE) {
      continue;
    }

    const match = matchKeyLine(line);
    if (!match) {
      continue;
    }

    const key = match.key.trim().toLowerCase();
    const value = stripBackticks(match.value);

    switch (key) {
      case 'branch':
        branch = value;
        break;
      case 'language':
        language = value;
        break;
      case 'spec id':
        specId = value;
        break;
      case 'status': {
        sawStatusKey = true;
        const result = normaliseStatus(value);
        status = result.status;
        if (result.parseError !== undefined) {
          parseError = result.parseError;
        }
        break;
      }
      default:
        break;
    }
  }

  if (!sawStatusKey) {
    status = 'unknown';
    parseError = 'Missing **Status:** header';
  }

  const result: SpecHeaderFields = {
    title,
    branch,
    language,
    specId,
    status,
  };
  if (parseError !== undefined) {
    result.parseError = parseError;
  }
  return result;
}
