/**
 * Longest line, in UTF-16 code units, that a parser will try to read as a
 * key, heading, checkbox, status or table row.
 *
 * The parsers also run on specs from repositories the user did not write
 * (the Orca worker reads every worktree), where a single 1 MB line is an
 * attack, not a paragraph. A real header or task line is a few hundred
 * characters; prose is not interpreted line by line, so a long paragraph is
 * unaffected. A longer line is skipped as if it were not a key or task line.
 */
export const MAX_INTERPRETED_LINE = 4096;

/**
 * Characters `.` does not match in a regex (`\n` never reaches a parser, which
 * splits on it). Used to keep the old `.`-based line shapes after the regexes
 * lost their trailing `\s*(.+)$` parts.
 */
export const LINE_BREAK_RE = /[\r\u2028\u2029]/;
