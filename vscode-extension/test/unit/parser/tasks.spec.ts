import { expect } from 'chai';
import { readFileSync } from 'fs';
import { join } from 'path';

import { parseTasks } from '../../../src/parser/tasks';

const FIXTURES = join(__dirname, '..', '..', 'fixtures', 'specs');

function readFixture(name: string): string {
  return readFileSync(join(FIXTURES, name, 'tasks.md'), 'utf8');
}

describe('parseTasks', () => {
  it('returns 4 tasks T001-T004 from the canonical fixture in source order with one of each status', () => {
    const result = parseTasks(readFixture('canonical'));

    expect(result).to.have.lengthOf(4);
    expect(result.map((t) => t.id)).to.deep.equal(['T001', 'T002', 'T003', 'T004']);
    expect(result.map((t) => t.status)).to.deep.equal([
      'done',
      'in_progress',
      'blocked',
      'pending',
    ]);
    expect(result[0].title).to.equal('Scaffold parser module');
    expect(result[1].title).to.equal('Add status bullet recognition');
    expect(result[2].title).to.equal('Wire parser into provider');
    expect(result[3].title).to.equal('Document parser API');
  });

  it('reports the correct 1-based heading line number for each task', () => {
    const source = [
      '# Tasks: line numbers', // 1
      '', // 2
      '**Branch:** `feature/x`', // 3
      '', // 4
      '## Task list', // 5
      '', // 6
      '### T001 — First', // 7
      '', // 8
      '- **Status:** pending', // 9
      '', // 10
      '### T002 — Second', // 11
      '', // 12
      '- **Status:** done', // 13
    ].join('\n');

    const result = parseTasks(source);

    expect(result).to.have.lengthOf(2);
    expect(result[0].line).to.equal(7);
    expect(result[1].line).to.equal(11);
  });

  it('returns an empty array for empty source', () => {
    expect(parseTasks('')).to.deep.equal([]);
  });

  it('marks a task with no Status bullet before the next heading as status: unknown', () => {
    const source = [
      '### T001 — Lonely heading',
      '',
      'Some prose but no status bullet here.',
      '',
      '### T002 — Next task',
      '',
      '- **Status:** pending',
    ].join('\n');

    const result = parseTasks(source);

    expect(result).to.have.lengthOf(2);
    expect(result[0].id).to.equal('T001');
    expect(result[0].status).to.equal('unknown');
    expect(result[1].id).to.equal('T002');
    expect(result[1].status).to.equal('pending');
  });

  it('tolerates an ASCII hyphen in the heading: parses identically to em-dash form', () => {
    const emDash = [
      '### T001 — Em dash title',
      '',
      '- **Status:** pending',
    ].join('\n');
    const hyphen = [
      '### T001 - Em dash title',
      '',
      '- **Status:** pending',
    ].join('\n');

    expect(parseTasks(hyphen)).to.deep.equal(parseTasks(emDash));
    const [task] = parseTasks(hyphen);
    expect(task.id).to.equal('T001');
    expect(task.title).to.equal('Em dash title');
    expect(task.status).to.equal('pending');
  });

  it('parses BOM + CRLF input identically to LF input', () => {
    const lines = [
      '# Tasks: bom crlf',
      '',
      '### T001 — Heading',
      '',
      '- **Status:** done',
      '',
      '### T002 — Second',
      '',
      '- **Status:** blocked',
    ];

    const lf = parseTasks(lines.join('\n'));
    const bomCrlf = parseTasks('﻿' + lines.join('\r\n'));

    expect(bomCrlf).to.deep.equal(lf);
    expect(bomCrlf[0].title).to.equal('Heading');
    expect(bomCrlf[0].status).to.equal('done');
    expect(bomCrlf[1].status).to.equal('blocked');
  });

  it('maps unrecognised status values to "unknown"', () => {
    const source = [
      '### T001 — Bogus status',
      '',
      '- **Status:** wat',
    ].join('\n');

    const [task] = parseTasks(source);
    expect(task.status).to.equal('unknown');
  });

  // T009 regression guard: a malformed `**Status:** Bogus` line in one
  // task must not throw and must not contaminate the statuses of the
  // surrounding well-formed tasks. T008 already mapped any unrecognised
  // value to `unknown`, so this fixture-backed test pins the contract
  // for future refactors of the parser.
  it('parses heading without separator: "### T001 Title" with status unknown', () => {
    const source = [
      '### T001 Criar branch BKO-126',
      '### T002 [P] Outra task',
    ].join('\n');

    const result = parseTasks(source);

    expect(result).to.have.lengthOf(2);
    expect(result[0]).to.deep.include({ id: 'T001', title: 'Criar branch BKO-126', status: 'unknown' });
    expect(result[1]).to.deep.include({ id: 'T002', title: 'Outra task', status: 'unknown' });
  });

  // Letter-suffixed ids (T017a, T017b) appear when authors split a task
  // in place; the explorer must list them instead of silently dropping
  // them (user report, 2026-07-08).
  it('parses letter-suffixed task ids in headings, checkboxes and tables', () => {
    const source = [
      '### T017a — Primeira metade',
      '- **Status:** done',
      '### T017b — Segunda metade',
      '- **Status:** pending',
      '- [x] T018a Checkbox variant',
      '### T019b Loose heading, status via table row',
      '| T019b | commit | done |',
    ].join('\n');

    const result = parseTasks(source);

    expect(result.map((t) => t.id)).to.deep.equal(['T017a', 'T017b', 'T018a', 'T019b']);
    expect(result[0]).to.deep.include({ id: 'T017a', title: 'Primeira metade', status: 'done' });
    expect(result[1]).to.deep.include({ id: 'T017b', title: 'Segunda metade', status: 'pending' });
    // Table rows only update statuses of declared tasks (pre-existing
    // contract) — the suffixed id must round-trip through that path too.
    expect(result[3]).to.deep.include({ id: 'T019b', status: 'done' });
  });

  it('tolerates flexible Status bullet formatting: unbolded label, bolded value, and trailing prose', () => {
    const source = [
      '### T001 — Plain colon, bold value with trailing commit',
      '- Status: **done** (commit 7ffb07e9)',
      '### T002 — Plain colon, plain value',
      '- Status: pending',
      '### T003 — Bold label outside the colon',
      '- **Status**: in_progress',
      '### T004 — Bold value, no trailing prose',
      '- Status: **blocked**',
      '### T005 — Canonical form still works',
      '- **Status:** done',
    ].join('\n');

    const result = parseTasks(source);

    expect(result.map((t) => t.status)).to.deep.equal([
      'done',
      'pending',
      'in_progress',
      'blocked',
      'done',
    ]);
  });

  it('accepts paragraph-style task fields without the leading "- " bullet (real trigger: nzr-kdp specs 032/034)', () => {
    const source = [
      '### T001 [Phase 0] Management command audit',
      '',
      '**Status**: done',
      '**Depends on**: —',
      '**Files**:',
      '- create: `backend/foo.py`',
      '',
      '### T002 [Phase 0] Plain colon, no bold around the label',
      '',
      'Status: in_progress',
      '',
      '### T003 [Phase 1] Canonical bullet form still works',
      '',
      '- **Status:** pending',
    ].join('\n');

    const result = parseTasks(source);

    expect(result.map((t) => t.status)).to.deep.equal([
      'done',
      'in_progress',
      'pending',
    ]);
  });

  it('accepts status synonyms: completed/complete/finished -> done, todo -> pending, wip/in-progress -> in_progress (case-insensitive)', () => {
    const source = [
      '### T001 — One',
      '- **Status:** completed',
      '### T002 — Two',
      '- **Status:** Complete',
      '### T003 — Three',
      '- **Status:** FINISHED',
      '### T004 — Four',
      '- **Status:** todo',
      '### T005 — Five',
      '- **Status:** wip',
      '### T006 — Six',
      '- **Status:** in-progress',
      '### T007 — Seven',
      '- **Status:** Done',
    ].join('\n');

    const result = parseTasks(source);

    expect(result.map((t) => t.status)).to.deep.equal([
      'done',
      'done',
      'done',
      'pending',
      'in_progress',
      'in_progress',
      'done',
    ]);
  });

  it('parses tasks declared as H4-H6 headings, including under an H3 phase group', () => {
    const source = [
      '## Task list',
      '',
      '### Phase 1 — Modelo',
      '',
      '#### T001 — Schema',
      '',
      '- **Status:** pending',
      '',
      '#### T002 — Indexes',
      '',
      '- **Status:** done',
      '',
      '### Phase 2 — API',
      '',
      '##### T003 — Endpoint',
      '',
      '- **Status:** in_progress',
    ].join('\n');

    const result = parseTasks(source);

    expect(result.map((t) => t.id)).to.deep.equal(['T001', 'T002', 'T003']);
    expect(result.map((t) => t.status)).to.deep.equal(['pending', 'done', 'in_progress']);
    expect(result[0].title).to.equal('Schema');
    expect(result[2].title).to.equal('Endpoint');
  });

  it('parses GitHub task-list checkbox: [x] -> done, [ ] -> pending', () => {
    const source = [
      '- [x] T001 Done task',
      '- [ ] T002 [P] Pending task',
      '- [x] **T003** Bold id',
      '- [x] ~~**T004**~~ Strikethrough id',
    ].join('\n');

    const result = parseTasks(source);

    expect(result).to.have.lengthOf(4);
    expect(result.map((t) => t.status)).to.deep.equal(['done', 'pending', 'done', 'done']);
    expect(result[1].title).to.equal('Pending task');
    expect(result[2].title).to.equal('Bold id');
  });

  it('updates a heading-declared task with a table-row status (emoji + word)', () => {
    const source = [
      '### T001 First',
      '### T002 Second',
      '',
      '| Task | Commit | Status |',
      '|---|---|---|',
      '| T001 | abc123 | ✅ |',
      '| T002 | def456 | done |',
    ].join('\n');

    const result = parseTasks(source);

    expect(result).to.have.lengthOf(2);
    expect(result[0].status).to.equal('done');
    expect(result[1].status).to.equal('done');
  });

  it('tolerates markdown wrapping (**done**, ~~done~~) inside a status table cell', () => {
    const source = [
      '### T001 First',
      '### T002 Second',
      '### T003 Third',
      '',
      '| Task | Commit | Status |',
      '|---|---|---|',
      '| T001 | abc | **done** |',
      '| T002 | def | ~~pending~~ |',
      '| T003 | ghi | `in_progress` |',
    ].join('\n');

    const result = parseTasks(source);

    expect(result.map((t) => t.status)).to.deep.equal(['done', 'pending', 'in_progress']);
  });

  it('does not duplicate a task already declared by a heading when its id appears in a checkbox later', () => {
    const source = [
      '### T001 From heading',
      '- [x] T001 From checkbox (should be ignored as duplicate)',
    ].join('\n');

    const result = parseTasks(source);

    expect(result).to.have.lengthOf(1);
    expect(result[0].title).to.equal('From heading');
  });

  it('isolates an unknown status to the offending task without throwing (malformed-task-status fixture)', () => {
    const source = readFixture('malformed-task-status');

    const result = (() => {
      try {
        return parseTasks(source);
      } catch (err) {
        expect.fail(`parseTasks threw on malformed Status: ${(err as Error).message}`);
      }
    })();

    expect(result).to.have.lengthOf(3);
    expect(result!.map((t) => t.id)).to.deep.equal(['T001', 'T002', 'T003']);
    expect(result![0].status).to.equal('done');
    expect(result![1].status).to.equal('unknown');
    expect(result![2].status).to.equal('pending');
  });

  describe('hostile lines stay linear (reviewer vectors, B1)', () => {
    const BUDGET_MS = 200;
    const timed = (source: string): { ms: number; tasks: ReturnType<typeof parseTasks> } => {
      const start = process.hrtime.bigint();
      const tasks = parseTasks(source);
      return { ms: Number(process.hrtime.bigint() - start) / 1e6, tasks };
    };
    const sp = (n: number): string => ' '.repeat(n);
    // `count` copies of one hostile line, under the 4 KiB cap, so the patterns themselves run on all of them.
    const lines = (count: number, line: string): string =>
      ['### T0 anchor', ...Array(count).fill(line)].join('\n');

    // Over the cap: nothing is read, and nothing may take long (the reviewer's vectors).
    it('### T1 x + 40 thousand spaces + " y" (heading)', () => {
      const { ms, tasks } = timed('### T1 x' + sp(40_000) + ' y');
      expect(tasks).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('- [ ] T1 x + 40 thousand spaces + " y" (checkbox)', () => {
      const { ms, tasks } = timed('- [ ] T1 x' + sp(40_000) + ' y');
      expect(tasks).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a status table row with 50 thousand cells and no end (table)', () => {
      const { ms } = timed('### T1 a\n| T1 |' + ' a |'.repeat(50_000) + ' x');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a Status bullet followed by 200 thousand spaces and a digit', () => {
      const { ms } = timed('### T1 a\n- Status:' + sp(200_000) + '1');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    // Under the cap: these are read, so the patterns themselves must be linear. The original
    // patterns took seconds on each of them (the heading one was cubic, the table one quartic).
    it('a heading with 3000 spaces and a line separator inside the title', () => {
      const { ms, tasks } = timed('### T1' + sp(3_000) + 'x\u2028y');
      expect(tasks).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a heading with a dash, 3000 spaces and a line separator inside the title', () => {
      const { ms, tasks } = timed('### T1 -' + sp(3_000) + 'x\u2028y');
      expect(tasks).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a heading with 4000 spaces between the title and a stray word', () => {
      const { ms, tasks } = timed('### T1 x' + sp(4_000) + ' y');
      expect(tasks[0].title).to.equal('x' + sp(4_000) + ' y');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a table row with 400 spaces on each side of a pipe', () => {
      const { ms, tasks } = timed('### T1 a\n| T1 | a |' + sp(400) + '|' + sp(400) + 'x');
      expect(tasks[0].status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a table row with 400 spaces on each side of a pipe and a line separator before the last cell', () => {
      const { ms } = timed('### T1 a\n| T1 | a |' + sp(400) + '|' + sp(400) + '\u2028x');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a checkbox with 4000 spaces and a line separator inside the title', () => {
      const { ms, tasks } = timed('- [ ] T1 x' + sp(4_000) + '\u2028y');
      expect(tasks).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('128 heading lines of 4000 characters', () => {
      const { ms } = timed(lines(128, '### T1 x' + sp(4_000) + ' y'));
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('3 heading lines of 2500 spaces with a separator inside the title', () => {
      const { ms } = timed(lines(3, '### T1' + sp(2_500) + 'x\u2028y'));
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('128 checkbox lines of 4000 characters', () => {
      const { ms } = timed(lines(128, '- [ ] T1 x' + sp(4_000) + '\u2028y'));
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('128 table lines of 300 spaces on each side of a pipe', () => {
      const { ms } = timed(lines(128, '| T1 | a |' + sp(300) + '|' + sp(300) + 'x'));
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('128 table lines of 4000 characters made of cells', () => {
      const { ms } = timed(lines(128, '| T1 |' + ' a |'.repeat(1_000) + ' x'));
      expect(ms).to.be.lessThan(BUDGET_MS);
    });
  });

  describe('lines longer than 4 KiB are not task lines', () => {
    it('reads a heading of exactly 4096 characters and ignores one of 4097', () => {
      const prefix = '### T1 ';
      const exact = prefix + 'a'.repeat(4096 - prefix.length);
      const over = '### T2 ' + 'a'.repeat(4097 - '### T2 '.length);
      expect(exact.length).to.equal(4096);
      expect(over.length).to.equal(4097);
      expect(parseTasks(exact).map((t) => t.id)).to.deep.equal(['T1']);
      expect(parseTasks(over)).to.deep.equal([]);
    });

    it('ignores an over-long checkbox and table row but keeps the task and status around them', () => {
      const long = ' '.repeat(5_000) + 'x';
      const source = [
        '### T1 First',
        '- Status: done',
        '- [ ] T9' + long,
        '| T1 | a | pending |' + long,
        '### T2 Second',
        '- Status: blocked',
      ].join('\n');
      const result = parseTasks(source);
      expect(result.map((t) => [t.id, t.status])).to.deep.equal([
        ['T1', 'done'],
        ['T2', 'blocked'],
      ]);
    });

    it('ignores an over-long Status bullet instead of reading its first word', () => {
      const result = parseTasks('### T1 First\n- Status: done' + ' '.repeat(5_000) + '!');
      expect(result[0].status).to.equal('unknown');
    });
  });

  describe('line grammar (same lines as the original patterns)', () => {
    describe('headings', () => {
      it('trims the title and drops trailing blanks, tabs and a lone carriage return', () => {
        const result = parseTasks('### T1 \t Title with  gaps \t \r');
        expect(result).to.have.lengthOf(1);
        expect(result[0].title).to.equal('Title with  gaps');
      });

      it('accepts em dash, hyphen and no separator; a dash needs a blank after it to be a separator', () => {
        const result = parseTasks(
          ['### T1 — A', '### T2 - B', '### T3—C', '### T4 -D', '### T5 B', '### T6  —  E'].join('\n'),
        );
        // `### T3—C` has no blank after the id and the dash: not a heading.
        expect(result.map((t) => [t.id, t.title])).to.deep.equal([
          ['T1', 'A'],
          ['T2', 'B'],
          ['T4', '-D'],
          ['T5', 'B'],
          ['T6', 'E'],
        ]);
      });

      it('requires a blank between the id and the title, and an id of T plus digits', () => {
        expect(parseTasks('### T1')).to.deep.equal([]);
        expect(parseTasks('### T1\n')).to.deep.equal([]);
        expect(parseTasks('### TX title')).to.deep.equal([]);
        expect(parseTasks('## T1 title')).to.deep.equal([]);
        expect(parseTasks('####### T1 title')).to.deep.equal([]);
      });

      it('keeps a heading whose title is only blanks as a task with an empty title', () => {
        const result = parseTasks('### T1   \n### T2 - \n### T3 -   ');
        expect(result.map((t) => [t.id, t.title])).to.deep.equal([
          ['T1', ''],
          ['T2', '-'],
          ['T3', ''],
        ]);
      });

      it('does not read a heading whose title holds a line separator or a lone carriage return', () => {
        expect(parseTasks('### T1 a\u2028b')).to.deep.equal([]);
        expect(parseTasks('### T1 a\u2029b')).to.deep.equal([]);
        expect(parseTasks('### T1 a\rb')).to.deep.equal([]);
        expect(parseTasks('### T1 a\u2028')[0].title).to.equal('a');
      });

      it('strips leading tags and surrounding bold from the title', () => {
        const result = parseTasks('### T1 [P] [US1] **Bold title**');
        expect(result[0].title).to.equal('Bold title');
      });
    });

    describe('checkboxes', () => {
      it('reads the box state, bold and strikethrough ids and a trimmed title', () => {
        const result = parseTasks(
          ['- [x] T1 a  ', '- [ ] **T2** b', '- [X] ~~**T3**~~   c d  ', '- [ ] T4'].join('\n'),
        );
        expect(result.map((t) => [t.id, t.status, t.title])).to.deep.equal([
          ['T1', 'done', 'a'],
          ['T2', 'pending', 'b'],
          ['T3', 'done', 'c d'],
          ['T4', 'pending', ''],
        ]);
      });

      it('reads a letter suffix and glues the title to a bare id like the original pattern', () => {
        const result = parseTasks(['- [ ] T12ab', '- [ ] T7:'].join('\n'));
        expect(result.map((t) => [t.id, t.title])).to.deep.equal([
          ['T12a', 'b'],
          ['T7', ':'],
        ]);
      });

      it('does not read a checkbox whose title holds a line separator or a lone carriage return', () => {
        expect(parseTasks('- [ ] T1 a\u2028b')).to.deep.equal([]);
        expect(parseTasks('- [ ] T1 a\u2029b')).to.deep.equal([]);
        expect(parseTasks('- [ ] T1 a\rb')).to.deep.equal([]);
        expect(parseTasks('- [ ] T1\u2028 a')[0].title).to.equal('a');
      });
    });

    describe('status table rows', () => {
      const statusOf = (row: string): string | undefined =>
        parseTasks(['### T1 Title', row].join('\n'))[0]?.status;

      it('takes the last cell, with or without a closing pipe', () => {
        expect(statusOf('| T1 | abc | done |')).to.equal('done');
        expect(statusOf('| T1 | abc | done')).to.equal('done');
        expect(statusOf('| T1 | abc | done |   ')).to.equal('done');
        expect(statusOf('| T1 | a | b | c | blocked |')).to.equal('blocked');
        expect(statusOf('| **T1** | | wip |')).to.equal('in_progress');
      });

      it('needs a cell after the id column: a two-column row carries no status', () => {
        expect(statusOf('| T1 | done |')).to.equal('unknown');
        expect(statusOf('| T1 | done')).to.equal('unknown');
      });

      it('takes the cell after the last pipe when something other than blanks follows the closing one', () => {
        expect(statusOf('| T1 | a | b | done')).to.equal('done');
        expect(statusOf('| T1 | a | done | extra')).to.equal('unknown');
      });

      it('accepts emoji cells and a marker-wrapped word', () => {
        expect(statusOf('| T1 | abc | ✅ |')).to.equal('done');
        expect(statusOf('| T1 | abc | **pending** |')).to.equal('pending');
      });

      it('does not read a row with a line separator before the last cell', () => {
        expect(statusOf('| T1 | a\u2028b | done |')).to.equal('unknown');
        expect(statusOf('| T1 | a\u2029b | done |')).to.equal('unknown');
        expect(statusOf('| T1 | a\rb | done |')).to.equal('unknown');
        expect(statusOf('| T1 | a | do\u2028ne |')).to.equal('unknown');
      });

      it('reads a row for an id declared later, through the deferred map', () => {
        const result = parseTasks(['| T9 | x | done |', '### T9 Later'].join('\n'));
        expect(result[0].status).to.equal('done');
      });
    });
  });
});
