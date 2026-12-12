import { expect } from 'chai';
import { readFileSync } from 'fs';
import { join } from 'path';

import { extractClarifications } from '../../../src/parser/clarifications';

const FIXTURES = join(__dirname, '..', '..', 'fixtures', 'specs');

function readFixture(name: string): string {
  return readFileSync(join(FIXTURES, name, 'spec.md'), 'utf8');
}

describe('extractClarifications', () => {
  it('returns 4 entries from the with-clarifications fixture', () => {
    const result = extractClarifications(readFixture('with-clarifications'));
    expect(result).to.have.lengthOf(4);
  });

  it('returns entries in source order with the expected ids', () => {
    const result = extractClarifications(readFixture('with-clarifications'));
    expect(result.map((c) => c.id)).to.deep.equal([
      'cl-1',
      'cl-3',
      'cl-1',
      'cl-2',
    ]);
  });

  it('trims each question and contains the text between the id and closing bracket', () => {
    const result = extractClarifications(readFixture('with-clarifications'));
    expect(result[0].question).to.equal('which thing exactly?');
    expect(result[1].question).to.equal('should we also record IP address?');
    expect(result[2].question).to.equal('is the retry count configurable?');
    expect(result[3].question).to.equal('what about backoff?');
  });

  it('reports 1-based line numbers matching the fixture', () => {
    const source = readFixture('with-clarifications');
    const result = extractClarifications(source);
    const lines = source.split(/\r?\n/);

    // Sanity: the lines we expect.
    const cl1FirstLine = lines.findIndex((l) =>
      l.includes('[NEEDS CLARIFICATION:cl-1 which thing exactly?]'),
    ) + 1;
    const cl3Line = lines.findIndex((l) =>
      l.includes('cl-3 should we also record IP address?'),
    ) + 1;
    const sameLine = lines.findIndex((l) =>
      l.includes('Edge case row'),
    ) + 1;

    expect(result[0].line).to.equal(cl1FirstLine);
    expect(result[1].line).to.equal(cl3Line);
    expect(result[2].line).to.equal(sameLine);
    expect(result[3].line).to.equal(sameLine);
  });

  it('returns an empty array for empty source', () => {
    expect(extractClarifications('')).to.deep.equal([]);
  });

  it('returns an empty array for source with no markers', () => {
    const source = [
      '# Just a doc',
      '',
      'Some prose without any clarification markers.',
      '',
      'Another paragraph.',
    ].join('\n');
    expect(extractClarifications(source)).to.deep.equal([]);
  });

  it('ignores legacy markers without a cl-N id', () => {
    const source = 'Prose [NEEDS CLARIFICATION: bare question with no id] more.';
    expect(extractClarifications(source)).to.deep.equal([]);
  });

  it('strips a leading BOM and tolerates CRLF line endings', () => {
    const source =
      '﻿# Title\r\n\r\nLine with [NEEDS CLARIFICATION:cl-1 q?] here.\r\n';
    const result = extractClarifications(source);
    expect(result).to.have.lengthOf(1);
    expect(result[0].id).to.equal('cl-1');
    expect(result[0].question).to.equal('q?');
    expect(result[0].line).to.equal(3);
  });

  it('records the opening line when a marker spans multiple lines', () => {
    const source = [
      'first line',
      'second [NEEDS CLARIFICATION:cl-2 multi',
      'line question?] tail',
    ].join('\n');
    const result = extractClarifications(source);
    expect(result).to.have.lengthOf(1);
    expect(result[0].id).to.equal('cl-2');
    expect(result[0].line).to.equal(2);
  });

  describe('hostile input stays linear', () => {
    const BUDGET_MS = 200;
    const timed = <T>(run: () => T): { ms: number; value: T } => {
      const start = process.hrtime.bigint();
      const value = run();
      return { ms: Number(process.hrtime.bigint() - start) / 1e6, value };
    };

    it('1 MB of unclosed openers with an id (the reviewer vector) finds nothing in under 200 ms', () => {
      const { ms, value } = timed(() =>
        extractClarifications('[NEEDS CLARIFICATION: cl-1 '.repeat(40_000)),
      );
      expect(value).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('openers followed by spaces and then a stray character stay linear', () => {
      const { ms, value } = timed(() =>
        extractClarifications('[NEEDS CLARIFICATION: cl-1' + ' '.repeat(200_000) + 'x'),
      );
      expect(value).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a long run of spaces before the id, with the id missing, stays linear', () => {
      const { ms, value } = timed(() =>
        extractClarifications(('[NEEDS CLARIFICATION:' + ' '.repeat(40) + '\n').repeat(10_000)),
      );
      expect(value).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a 200 thousand digit id followed by no space stays linear', () => {
      const { ms, value } = timed(() =>
        extractClarifications('[NEEDS CLARIFICATION: cl-' + '9'.repeat(200_000) + ']'),
      );
      expect(value).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('half a megabyte of unclosed openers on 4 KB lines stays linear', () => {
      const line = '[NEEDS CLARIFICATION: cl-1 '.repeat(150);
      const { ms, value } = timed(() => extractClarifications(Array(128).fill(line).join('\n')));
      expect(value).to.deep.equal([]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });

    it('a well-formed marker after a million characters of failed openers is still found, on its line', () => {
      const junk = '[NEEDS CLARIFICATION: nope '.repeat(40_000);
      const { ms, value } = timed(() =>
        extractClarifications(junk + '\n[NEEDS CLARIFICATION: cl-7 real?]'),
      );
      // The first opener with an id-less body is skipped; the closing `]` of the real marker
      // is not claimed by any earlier opener because none of them has an id.
      expect(value).to.deep.equal([{ id: 'cl-7', question: 'real?', line: 2 }]);
      expect(ms).to.be.lessThan(BUDGET_MS);
    });
  });

  describe('marker grammar (same results as the original global regex)', () => {
    it('reads several markers on one line, each with its own text', () => {
      const result = extractClarifications('a [NEEDS CLARIFICATION: cl-1 one] b [NEEDS CLARIFICATION:cl-2\ttwo] c');
      expect(result).to.deep.equal([
        { id: 'cl-1', question: 'one', line: 1 },
        { id: 'cl-2', question: 'two', line: 1 },
      ]);
    });

    it('lets the first closing bracket end the marker; an opener inside a body belongs to that body', () => {
      const result = extractClarifications(
        '[NEEDS CLARIFICATION: cl-1 outer [NEEDS CLARIFICATION: cl-2 inner] tail]',
      );
      expect(result).to.deep.equal([
        { id: 'cl-1', question: 'outer [NEEDS CLARIFICATION: cl-2 inner', line: 1 },
      ]);
    });

    it('keeps an earlier closed marker when a later opener never closes', () => {
      const result = extractClarifications(
        '[NEEDS CLARIFICATION: cl-1 ok]\n[NEEDS CLARIFICATION: cl-2 open forever',
      );
      expect(result).to.deep.equal([{ id: 'cl-1', question: 'ok', line: 1 }]);
    });

    it('skips an opener with no id and still reads the next opener on the same line', () => {
      const result = extractClarifications(
        '[NEEDS CLARIFICATION: free text] [NEEDS CLARIFICATION: cl-3 real]',
      );
      expect(result).to.deep.equal([{ id: 'cl-3', question: 'real', line: 1 }]);
    });

    it('requires whitespace between the id and the question', () => {
      expect(extractClarifications('[NEEDS CLARIFICATION: cl-1]')).to.deep.equal([]);
      expect(extractClarifications('[NEEDS CLARIFICATION: cl-1x question]')).to.deep.equal([]);
      expect(extractClarifications('[NEEDS CLARIFICATION: cl-1\nquestion]')).to.deep.equal([
        { id: 'cl-1', question: 'question', line: 1 },
      ]);
    });

    it('takes every digit of the id and tolerates whitespace and line breaks before it', () => {
      const result = extractClarifications('[NEEDS CLARIFICATION:\n  cl-123 q]');
      expect(result).to.deep.equal([{ id: 'cl-123', question: 'q', line: 1 }]);
    });

    it('is case sensitive on the opener and on the id', () => {
      expect(extractClarifications('[needs clarification: cl-1 q]')).to.deep.equal([]);
      expect(extractClarifications('[NEEDS CLARIFICATION: CL-1 q]')).to.deep.equal([]);
    });

    it('keeps the question text between the id and the bracket, trimmed, with inner line breaks', () => {
      const result = extractClarifications('x\n[NEEDS CLARIFICATION: cl-4   a\n  b  ]\n');
      expect(result).to.deep.equal([{ id: 'cl-4', question: 'a\n  b', line: 2 }]);
    });
  });
});
