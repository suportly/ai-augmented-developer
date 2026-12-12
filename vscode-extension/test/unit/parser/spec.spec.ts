import { expect } from 'chai';
import { readFileSync } from 'fs';
import { join } from 'path';

import { parseSpec } from '../../../src/parser/spec';

const FIXTURES = join(__dirname, '..', '..', 'fixtures', 'specs');

function readFixture(name: string): string {
  return readFileSync(join(FIXTURES, name, 'spec.md'), 'utf8');
}

describe('parseSpec', () => {
  it('extracts title, branch, language, specId, and status from the canonical fixture', () => {
    const result = parseSpec(readFixture('canonical'));

    expect(result.title).to.equal('Canonical fixture');
    expect(result.branch).to.equal('feature/canonical');
    expect(result.language).to.equal('en');
    expect(result.specId).to.equal('0099');
    expect(result.status).to.equal('approved');
    expect(result.parseError).to.equal(undefined);
  });

  it('strips surrounding backticks from bold-key values', () => {
    const source = [
      '# Feature specification: Backtick test',
      '',
      '**Branch:** `feature/backticked`',
      '**Status:** Draft',
      '**Language:** `en`',
      '**Spec ID:** `0042`',
      '',
      '---',
    ].join('\n');

    const result = parseSpec(source);

    expect(result.branch).to.equal('feature/backticked');
    expect(result.language).to.equal('en');
    expect(result.specId).to.equal('0042');
    expect(result.status).to.equal('draft');
  });

  it('returns status: unknown plus a parseError when the Status value is not in the canonical set', () => {
    const source = [
      '# Feature specification: Bogus status',
      '',
      '**Status:** Bogus',
      '**Spec ID:** 0001',
      '',
      '---',
    ].join('\n');

    const result = parseSpec(source);

    expect(result.status).to.equal('unknown');
    expect(result.parseError).to.be.a('string');
    expect(result.parseError).to.match(/Bogus/);
  });

  it('returns status: unknown with a Missing **Status:** header parseError when no Status line is present', () => {
    const result = parseSpec(readFixture('missing-status'));

    expect(result.status).to.equal('unknown');
    expect(result.parseError).to.equal('Missing **Status:** header');
  });

  it('distinguishes a missing Status header from an unrecognised Status value', () => {
    const missing = parseSpec(readFixture('missing-status'));
    const bogus = parseSpec(
      [
        '# Feature specification: Bogus status',
        '',
        '**Status:** Bogus',
        '',
        '---',
      ].join('\n'),
    );

    expect(missing.parseError).to.not.equal(bogus.parseError);
    expect(missing.parseError).to.match(/Missing/);
    expect(bogus.parseError).to.match(/Unrecognised/);
  });

  it('strips a UTF-8 BOM at the start of the source before parsing', () => {
    const source =
      '﻿' +
      [
        '# Feature specification: BOM prefixed',
        '',
        '**Branch:** `feature/bom`',
        '**Status:** Draft',
        '**Spec ID:** 0001',
        '**Language:** en',
        '',
        '---',
      ].join('\n');

    const result = parseSpec(source);

    expect(result.title).to.equal('BOM prefixed');
    expect(result.title ?? '').to.not.match(/﻿/);
    expect(result.branch).to.equal('feature/bom');
    expect(result.status).to.equal('draft');
    expect(result.specId).to.equal('0001');
    expect(result.language).to.equal('en');
    expect(result.parseError).to.equal(undefined);
  });

  it('parses CRLF line endings identically to LF', () => {
    const lines = [
      '# Feature specification: CRLF source',
      '',
      '**Branch:** `feature/crlf`',
      '**Status:** Approved',
      '**Spec ID:** 0002',
      '**Language:** en',
      '',
      '---',
    ];
    const lf = parseSpec(lines.join('\n'));
    const crlf = parseSpec(lines.join('\r\n'));

    expect(crlf).to.deep.equal(lf);
    expect(crlf.title).to.equal('CRLF source');
    expect(crlf.status).to.equal('approved');
  });

  const caseVariants: Array<{ label: string; key: string }> = [
    { label: 'lowercase', key: '**status:**' },
    { label: 'titlecase', key: '**Status:**' },
    { label: 'uppercase', key: '**STATUS:**' },
    { label: 'mixedcase', key: '**StAtUs:**' },
  ];

  for (const variant of caseVariants) {
    it(`treats ${variant.label} bold key (${variant.key}) as Status`, () => {
      const source = [
        '# Feature specification: Case variant',
        '',
        `${variant.key} approved`,
        '**Spec ID:** 0003',
        '',
        '---',
      ].join('\n');

      const result = parseSpec(source);

      expect(result.status).to.equal('approved');
      expect(result.parseError).to.equal(undefined);
    });
  }

  it('parses the bom-crlf fixture end-to-end (BOM + CRLF on disk)', () => {
    const result = parseSpec(readFixture('bom-crlf'));

    expect(result.title).to.equal('BOM CRLF fixture');
    expect(result.title ?? '').to.not.match(/﻿/);
    expect(result.branch).to.equal('feature/bom-crlf');
    expect(result.language).to.equal('en');
    expect(result.specId).to.equal('0100');
    expect(result.status).to.equal('approved');
    expect(result.parseError).to.equal(undefined);
  });

  it('normalises multi-word status values to lowercase canonical form', () => {
    const inReview = parseSpec(
      [
        '# Feature specification: Multi-word in review',
        '',
        '**Status:** In review',
        '',
        '---',
      ].join('\n'),
    );
    expect(inReview.status).to.equal('in review');
    expect(inReview.parseError).to.equal(undefined);

    const prOpen = parseSpec(
      [
        '# Feature specification: Multi-word PR open',
        '',
        '**Status:** PR Open',
        '',
        '---',
      ].join('\n'),
    );
    expect(prOpen.status).to.equal('pr open');
    expect(prOpen.parseError).to.equal(undefined);
  });
  describe('tolerant Status value (comment and suffix)', () => {
    const withStatus = (line: string): string =>
      ['# Feature specification: Tolerant', '', line, '**Spec ID:** 0001', '', '---'].join('\n');

    it('parses the real **Status:** line of templates/spec-template.md as draft', () => {
      const template = readFileSync(
        join(__dirname, '..', '..', '..', '..', 'templates', 'spec-template.md'),
        'utf8',
      );
      const result = parseSpec(template);

      expect(result.status).to.equal('draft');
      expect(result.parseError).to.equal(undefined);
    });

    const accepted: Array<[string, string, string]> = [
      ['template comment', '**Status:** Draft <!-- Draft | In review | Approved | Implemented -->', 'draft'],
      ['comment, no space before it', '**Status:** Draft<!-- x -->', 'draft'],
      ['comment with extra spaces', '**Status:**   Approved   <!-- a | b -->   ', 'approved'],
      ['comment on a multi-word value', '**Status:** In review <!-- Draft | In review -->', 'in review'],
      ['backticked value then comment', '**Status:** `Implemented` <!-- Draft | Implemented -->', 'implemented'],
      ['a comment body that starts with the closing arrow', '**Status:** Draft <!--> -->', 'draft'],
      ['unterminated comment', '**Status:** Draft <!-- Draft | In review', 'draft'],
      ['suffix after an em dash', '**Status:** PR Open — #34', 'pr open'],
      ['suffix after a hyphen', '**Status:** Approved - waiting on review', 'approved'],
      ['suffix after a parenthesis', '**Status:** Implemented (v0.19.0)', 'implemented'],
      ['real 0014 line: Merged, dash suffix and comment', '**Status:** Merged — `ed0554f` (v0.19.0) <!-- Draft | In review | Approved | Implemented | PR Open | Merged -->', 'merged'],
      ['real 0023 line: Merged, PR suffix and comment', '**Status:** Merged — `8571f69` (PR #56) <!-- Draft | In review | Approved | Implemented | Merged -->', 'merged'],
      ['real 0013 line: PR Open suffix', '**Status:** PR Open — #34', 'pr open'],
      ['real 0030 line: Approved and comment', '**Status:** Approved <!-- Draft | In review | Approved | Implemented -->', 'approved'],
      ['suffix and comment together', '**Status:** In review — round 2 <!-- note -->', 'in review'],
      ['upper case value with suffix', '**Status:** DRAFT — rascunho', 'draft'],
      ['plain Merged', '**Status:** Merged', 'merged'],
    ];

    for (const [label, line, expected] of accepted) {
      it(`reads ${label} as ${expected}`, () => {
        const result = parseSpec(withStatus(line));

        expect(result.status).to.equal(expected);
        expect(result.parseError).to.equal(undefined);
      });
    }

    const rejected: Array<[string, string]> = [
      ['free text without a known value at the start', '**Status:** waiting for Approved from legal'],
      ['a known word glued to other letters', '**Status:** Drafting'],
      ['a known word followed by plain words', '**Status:** Approved by the team'],
      ['a dash without the spaces', '**Status:** Draft-ish'],
      ['a known value only inside the comment', '**Status:** <!-- Draft -->'],
      ['text between two comments, which is not a valid suffix', '**Status:** Draft <!-- a --> texto <!-- b -->'],
      ['a hyphen glued to the next word', '**Status:** Approved -x'],
      ['an em dash glued to the next word', '**Status:** Approved —x'],
      ['a known value in the middle of the text, followed by a dash', '**Status:** waiting on Approved — legal'],
      ['a known value only inside the suffix', '**Status:** Bogus — Draft'],
      ['an empty value after the comment is removed', '**Status:**    <!-- Draft | In review -->'],
    ];

    for (const [label, line] of rejected) {
      it(`keeps unknown for ${label}`, () => {
        const result = parseSpec(withStatus(line));

        expect(result.status).to.equal('unknown');
        expect(result.parseError).to.match(/^Unrecognised Status value: "/);
      });
    }

    it('keeps the original text of the value in the parseError', () => {
      const result = parseSpec(withStatus('**Status:** Bogus <!-- Draft -->'));

      expect(result.status).to.equal('unknown');
      expect(result.parseError).to.match(/Bogus/);
    });

    it('does not touch the other header values', () => {
      const result = parseSpec(
        [
          '# Feature specification: Others',
          '',
          '**Branch:** `feature/x`',
          '**Status:** Draft <!-- Draft | In review -->',
          '**Spec ID:** 0007',
          '**Language:** pt-BR',
          '',
          '---',
        ].join('\n'),
      );

      expect(result.status).to.equal('draft');
      expect(result.branch).to.equal('feature/x');
      expect(result.specId).to.equal('0007');
      expect(result.language).to.equal('pt-BR');
    });
  });
  describe('hostile Status lines stay linear', () => {
    const BUDGET_MS = 200;
    const timed = (line: string): { ms: number; status: string } => {
      const source = ['# Feature specification: Perf', '', line, '', '---'].join('\n');
      const start = process.hrtime.bigint();
      const result = parseSpec(source);
      return { ms: Number(process.hrtime.bigint() - start) / 1e6, status: result.status };
    };

    it('250 thousand unclosed comment openers (1 MB) parse in well under a second', () => {
      const { ms, status } = timed('**Status:** ' + '<!--'.repeat(250_000));
      expect(status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    // A line over the 4 KiB cap is not read as a key at all (`MAX_INTERPRETED_LINE`):
    // no status, reported as missing. The same patterns just under the cap, on
    // 128 lines, still resolve to the value and must stay linear.
    const manyLines = (line: string): { ms: number; status: string } => {
      const source = ['# Feature specification: Perf', '', ...Array(128).fill(line), '', '---'].join('\n');
      const start = process.hrtime.bigint();
      const result = parseSpec(source);
      return { ms: Number(process.hrtime.bigint() - start) / 1e6, status: result.status };
    };

    it('a known value followed by one unclosed 1 MB comment is over the cap: no status is read', () => {
      const { ms, status } = timed('**Status:** Draft <!-- ' + 'a'.repeat(1_000_000));
      expect(status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('128 lines of a known value followed by an unclosed 4 KB comment are still that value', () => {
      const { ms, status } = manyLines('**Status:** Draft <!-- ' + 'a'.repeat(3_970));
      expect(status).to.equal('draft');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a known value followed by 250 thousand unclosed openers is over the cap: no status is read', () => {
      const { ms, status } = timed('**Status:** Draft ' + '<!--'.repeat(250_000));
      expect(status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('128 lines of a known value followed by 1000 unclosed openers are still that value', () => {
      const { ms, status } = manyLines('**Status:** Draft ' + '<!--'.repeat(1_000));
      expect(status).to.equal('draft');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a 1 MB run of closed comments is over the cap: no status is read', () => {
      const { ms, status } = timed('**Status:** Draft ' + '<!-- a -->'.repeat(100_000));
      expect(status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('128 lines of a known value followed by 400 closed comments are still that value', () => {
      const { ms, status } = manyLines('**Status:** Draft ' + '<!-- a -->'.repeat(400));
      expect(status).to.equal('draft');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a long run of spaces between the value and a stray character parses in well under a second', () => {
      const { ms, status } = timed('**Status:** Approved' + ' '.repeat(100_000) + 'x');
      expect(status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a long run of spaces after the colon parses in well under a second', () => {
      const { ms, status } = timed('**Status:**' + ' '.repeat(1_000_000));
      expect(status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('removes every closed comment, in order, and keeps the text between them', () => {
      const result = parseSpec(
        ['# Feature specification: Loop', '', '**Status:** <!-- a --> Draft <!-- b --> — nota <!-- c -->', '', '---'].join('\n'),
      );
      expect(result.status).to.equal('draft');
    });
  });

  describe('hostile key lines stay linear (reviewer vectors, B1)', () => {
    const BUDGET_MS = 200;
    const run = (body: string): { ms: number; result: ReturnType<typeof parseSpec> } => {
      const source = ['# Feature specification: Perf', '', body, '', '---'].join('\n');
      const start = process.hrtime.bigint();
      const result = parseSpec(source);
      return { ms: Number(process.hrtime.bigint() - start) / 1e6, result };
    };

    it('**Status:** + 50 thousand spaces + a line separator (U+2028)', () => {
      const { ms, result } = run('**Status:**' + ' '.repeat(50_000) + '\u2028');
      expect(result.status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('**Status:** + 200 thousand spaces + a line separator and a character', () => {
      const { ms, result } = run('**Status:**' + ' '.repeat(200_000) + '\u2028x');
      expect(result.status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('half a megabyte of lines just under the 4 KiB cap, each one hostile to the key pattern', () => {
      const line = '**Branch:**' + ' '.repeat(4_000) + '\u2028';
      const source = ['# Feature specification: Perf', ...Array(128).fill(line), '**Status:** Draft'].join('\n');
      const start = process.hrtime.bigint();
      const result = parseSpec(source);
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      expect(result.status).to.equal('draft');
      expect(result.branch).to.equal(undefined);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a 1 MB line of key-like text without a closing marker', () => {
      const { ms, result } = run('**' + 'a'.repeat(1_000_000));
      expect(result.status).to.equal('unknown');
      expect(ms).to.be.lessThan(BUDGET_MS);
    });
  });

  describe('lines longer than 4 KiB are not key lines', () => {
    const header = (branchLine: string): string =>
      ['# Feature specification: Cap', '', branchLine, '**Status:** Draft', '', '---'].join('\n');

    it('reads a key line of exactly 4096 characters', () => {
      const prefix = '**Branch:** ';
      const line = prefix + 'b'.repeat(4096 - prefix.length);
      expect(line.length).to.equal(4096);
      expect(parseSpec(header(line)).branch).to.equal('b'.repeat(4096 - prefix.length));
    });

    it('ignores a key line of 4097 characters and still reads the keys around it', () => {
      const prefix = '**Branch:** ';
      const line = prefix + 'b'.repeat(4097 - prefix.length);
      expect(line.length).to.equal(4097);
      const result = parseSpec(header(line));
      expect(result.branch).to.equal(undefined);
      expect(result.status).to.equal('draft');
    });

    it('does not cap the title line: it is cut, not interpreted', () => {
      const title = 'T'.repeat(10_000);
      const result = parseSpec(['# Feature specification: ' + title, '**Status:** Draft'].join('\n'));
      expect(result.title).to.equal(title);
    });

    it('a Status line over the cap leaves the status missing, not wrong', () => {
      const result = parseSpec(
        ['# Feature specification: Cap', '**Status:** Draft' + ' '.repeat(5_000) + '!'].join('\n'),
      );
      expect(result.status).to.equal('unknown');
      expect(result.parseError).to.equal('Missing **Status:** header');
    });
  });

  describe('key line grammar (same lines as the original pattern)', () => {
    const parse = (...lines: string[]): ReturnType<typeof parseSpec> =>
      parseSpec(['# Feature specification: G', ...lines, '---'].join('\n'));

    it('trims the value on both sides and strips surrounding backticks', () => {
      const result = parse('**Branch:**   `feature/x`   ', '**Status:** Draft');
      expect(result.branch).to.equal('feature/x');
    });

    it('treats a key with no text after the colon as absent, but blanks alone as an empty value', () => {
      expect(parse('**Status:**').parseError).to.equal('Missing **Status:** header');
      expect(parse('**Status:** ').parseError).to.equal('Unrecognised Status value: ""');
      expect(parse('**Status:**   ').parseError).to.equal('Unrecognised Status value: ""');
    });

    it('lets a line separator open the value but not appear after it', () => {
      expect(parse('**Status:**\u2028 Draft').status).to.equal('draft');
      expect(parse('**Status:**\r Draft').status).to.equal('draft');
      expect(parse('**Status:** Draft\u2028').parseError).to.equal('Missing **Status:** header');
      expect(parse('**Status:** Dr\u2029aft').parseError).to.equal('Missing **Status:** header');
      expect(parse('**Branch:** a\u2028b', '**Status:** Draft').branch).to.equal(undefined);
    });

    it('matches keys case-insensitively and keeps ids and languages', () => {
      const result = parse('**SPEC ID:** 0042', '**Language:** pt-BR', '**status:** Approved');
      expect(result.specId).to.equal('0042');
      expect(result.language).to.equal('pt-BR');
      expect(result.status).to.equal('approved');
    });

    it('does not read a key whose name contains an asterisk', () => {
      expect(parse('**Bra*nch:** x', '**Status:** Draft').branch).to.equal(undefined);
    });
  });
});
