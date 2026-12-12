/**
 * Pure parser for the task list inside a `tasks.md` file.
 *
 * Recognises three task declarations:
 *
 *   1. Canonical heading with status bullet (templates/tasks-template.md).
 *      Any heading level from H3 to H6 is accepted, so authors may group
 *      tasks under a `### Phase N` header and demote tasks to `####`. The
 *      `- ` list bullet is optional; paragraph-style fields work too:
 *
 *        ### T001 — Title
 *        #### T001 — Title           (under a `### Phase` group)
 *        - **Status:** pending       (canonical bullet form)
 *        **Status**: done            (paragraph form, also accepted)
 *
 *   2. Loose heading (no separator); status defaults to `unknown` and may
 *      be updated by a status bullet or a table row (#4):
 *
 *        ### T001 Title
 *        ##### T001 Title
 *
 *   3. GitHub task-list checkbox:
 *
 *        - [x] T001 Title              -> done
 *        - [ ] T002 [P] Title          -> pending
 *        - [x] **T003** Title          -> done
 *        - [x] ~~**T004**~~ Title      -> done (strikethrough tolerated)
 *
 *   4. Status table row (overrides current status of an existing task):
 *
 *        | T001 | commit | done    |   -> via word
 *        | T002 |        | pending |
 *        | T003 |        | (✅/🚧/⛔/⏳ emoji also accepted)
 */

import { LINE_BREAK_RE, MAX_INTERPRETED_LINE } from './limits';
import type { Task, TaskStatus } from './types';

// Linear-time shapes. The first versions ended in `\s*(.+?)\s*$` (heading,
// checkbox) and `.*?\|\s*([^|]*?)\s*\|?\s*$` (table row): overlapping
// quantifiers in front of a `$` that a line separator makes fail, quadratic on
// a long run of spaces. Nothing here puts two quantifiers that can match the
// same character in front of an end anchor; the trailing whitespace and the
// title are handled in code (`matchHeading`, `matchCheckbox`, `matchTableRow`).

// Task ids accept an optional single letter suffix (T017a, T017b) —
// authors split tasks that way in the wild and the explorer must not
// silently drop them.
const HEADING_RE = /^#{3,6}\s+(T\d+[A-Za-z]?)(?:\s*[—-])?\s+(\S.*)$/;
// A heading with an id and nothing but whitespace after it: a task with no title.
const EMPTY_HEADING_RE = /^#{3,6}\s+(T\d+[A-Za-z]?)(?:\s*[—-])?\s{2,}$/;
// Tolerant of bold around the label and/or value, of trailing prose after
// the status word (e.g. `- Status: **done** (commit abc1234)`), and of the
// optional leading `- ` bullet — paragraph-style task fields (each on its
// own line without a list-bullet prefix) are accepted too.
// Accepts `- **Status:** done`, `- Status: done`, `- **Status**: done`,
// `- Status: **done** (commit X)`, `**Status**: done`, `Status: done`, etc.
const STATUS_BULLET_RE = /^(?:-\s+)?\*{0,2}Status:?\*{0,2}:?\s*\*{0,2}([A-Za-z_-]+)\*{0,2}/i;
const CHECKBOX_HEAD_RE =
  /^-\s+\[([ xX])\]\s+(?:~~)?(?:\*\*)?(T\d+[A-Za-z]?)(?:\*\*)?(?:~~)?/;
const TABLE_HEAD_RE = /^\|\s*(?:\*\*)?(T\d+[A-Za-z]?)(?:\*\*)?\s*\|/;
// Strips `[P]`, `[US1]` and other leading bracket tags from task titles.
// See `templates/tasks-template.md` for the canonical tag conventions.
const LEADING_TAG_RE = /^(?:\[[^\]]+\]\s*)+/;
const SURROUND_BOLD_RE = /^\*\*(.+)\*\*$/;
const UTF8_BOM = '﻿';

const STATUS_MAP: Record<string, TaskStatus> = {
  pending: 'pending',
  todo: 'pending',
  in_progress: 'in_progress',
  'in-progress': 'in_progress',
  wip: 'in_progress',
  blocked: 'blocked',
  done: 'done',
  completed: 'done',
  complete: 'done',
  finished: 'done',
};

const EMOJI_STATUS_MAP: Record<string, TaskStatus> = {
  '✅': 'done',
  '✔': 'done',
  '☑': 'done',
  '🚧': 'in_progress',
  '🔄': 'in_progress',
  '⛔': 'blocked',
  '🚫': 'blocked',
  '⏳': 'pending',
  '⬜': 'pending',
};

function normaliseStatus(raw: string): TaskStatus {
  return STATUS_MAP[raw.toLowerCase()] ?? 'unknown';
}

function statusFromCell(cell: string): TaskStatus | undefined {
  const stripped = cell.replace(/[*~`]/g, '').trim().toLowerCase();
  if (STATUS_MAP[stripped]) {
    return STATUS_MAP[stripped];
  }
  for (const ch of cell) {
    if (EMOJI_STATUS_MAP[ch]) {
      return EMOJI_STATUS_MAP[ch];
    }
  }
  return undefined;
}

function matchHeading(line: string): { id: string; title: string } | undefined {
  const empty = EMPTY_HEADING_RE.exec(line);
  if (empty) {
    return { id: empty[1], title: '' };
  }
  const match = HEADING_RE.exec(line.trimEnd());
  return match ? { id: match[1], title: match[2] } : undefined;
}

function matchCheckbox(
  line: string,
): { checked: boolean; id: string; title: string } | undefined {
  const match = CHECKBOX_HEAD_RE.exec(line);
  if (!match) {
    return undefined;
  }
  const title = line.slice(match[0].length).trim();
  if (LINE_BREAK_RE.test(title)) {
    return undefined;
  }
  return { checked: match[1].toLowerCase() === 'x', id: match[2], title };
}

// `| T001 | commit | done |`: the status is the last cell. A closing pipe
// ends it; without one the text after the last pipe is the cell.
function matchTableRow(line: string): { id: string; cell: string } | undefined {
  const head = TABLE_HEAD_RE.exec(line);
  if (!head) {
    return undefined;
  }
  const rest = line.slice(head[0].length);
  const last = rest.lastIndexOf('|');
  if (last === -1) {
    return undefined;
  }
  let skipped = last;
  let cellStart = last + 1;
  let cellEnd = rest.length;
  if (last > 0 && rest.slice(last + 1).trim() === '') {
    const previous = rest.lastIndexOf('|', last - 1);
    if (previous !== -1) {
      skipped = previous;
      cellStart = previous + 1;
      cellEnd = last;
    }
  }
  if (LINE_BREAK_RE.test(rest.slice(0, skipped))) {
    return undefined;
  }
  return { id: head[1], cell: rest.slice(cellStart, cellEnd) };
}

function cleanTitle(raw: string): string {
  let title = raw.trim();
  title = title.replace(LEADING_TAG_RE, '').trim();
  const bold = SURROUND_BOLD_RE.exec(title);
  if (bold) {
    title = bold[1].trim();
  }
  return title;
}

export function parseTasks(source: string): Task[] {
  const normalised = source.startsWith(UTF8_BOM) ? source.slice(UTF8_BOM.length) : source;
  if (normalised.length === 0) {
    return [];
  }

  const lines = normalised.split(/\r?\n/);
  const tasks: Task[] = [];
  const byId = new Map<string, Task>();
  const deferredTableStatus = new Map<string, TaskStatus>();

  let current: Task | undefined;
  let statusFound = false;

  const finalise = (): void => {
    if (current !== undefined && !byId.has(current.id)) {
      tasks.push(current);
      byId.set(current.id, current);
    }
    current = undefined;
    statusFound = false;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (line.length > MAX_INTERPRETED_LINE) {
      continue;
    }

    const headingMatch = matchHeading(line);
    if (headingMatch) {
      finalise();
      current = {
        id: headingMatch.id,
        title: cleanTitle(headingMatch.title),
        status: 'unknown',
        line: i + 1,
      };
      statusFound = false;
      continue;
    }

    const checkboxMatch = matchCheckbox(line);
    if (checkboxMatch) {
      finalise();
      const id = checkboxMatch.id;
      if (!byId.has(id)) {
        const task: Task = {
          id,
          title: cleanTitle(checkboxMatch.title),
          status: checkboxMatch.checked ? 'done' : 'pending',
          line: i + 1,
        };
        tasks.push(task);
        byId.set(id, task);
      }
      continue;
    }

    if (current !== undefined && !statusFound) {
      const statusMatch = STATUS_BULLET_RE.exec(line);
      if (statusMatch) {
        current.status = normaliseStatus(statusMatch[1]);
        statusFound = true;
        continue;
      }
    }

    const tableMatch = matchTableRow(line);
    if (tableMatch) {
      const id = tableMatch.id;
      const cellStatus = statusFromCell(tableMatch.cell);
      if (cellStatus) {
        const target = byId.get(id) ?? (current?.id === id ? current : undefined);
        if (target) {
          target.status = cellStatus;
        } else {
          deferredTableStatus.set(id, cellStatus);
        }
      }
    }
  }

  finalise();

  for (const [id, status] of deferredTableStatus) {
    const target = byId.get(id);
    if (target && target.status === 'unknown') {
      target.status = status;
    }
  }

  return tasks;
}
