import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv.js';

// #247: the formula guard (leading ' ) must be applied before RFC 4180
// quoting, so the quote char ends up inside the quoted field and embedded
// quotes are still doubled.
describe('csvCell', () => {
  it('leaves plain values alone', () => {
    expect(csvCell('hello')).toBe('hello');
    expect(csvCell(12)).toBe('12');
  });

  it('renders null and undefined as empty cells', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it.each(['=1+2', '+1', '-1', '@SUM(A1)'])('prefixes formula-looking value %s', (value) => {
    expect(csvCell(value)).toBe(`'${value}`);
  });

  it('prefixes a leading tab without quoting it', () => {
    expect(csvCell('\t=1')).toBe("'\t=1");
  });

  it('prefixes then quotes a leading carriage return', () => {
    expect(csvCell('\r=1')).toBe(`"'\r=1"`);
  });

  it('prefixes then quotes a formula that contains a comma', () => {
    expect(csvCell('=SUM(A1,B1)')).toBe(`"'=SUM(A1,B1)"`);
  });

  it('prefixes, quotes and doubles embedded quotes in a formula', () => {
    expect(csvCell('=HYPERLINK("https://evil.example","click")')).toBe(
      `"'=HYPERLINK(""https://evil.example"",""click"")"`,
    );
  });

  it('prefixes and quotes a formula containing a newline', () => {
    expect(csvCell('=1\n+2')).toBe(`"'=1\n+2"`);
  });

  it('does not prefix a formula character that is not at the start', () => {
    expect(csvCell('a=b')).toBe('a=b');
    expect(csvCell('say "hi", =1')).toBe(`"say ""hi"", =1"`);
  });
});

describe('toCsv', () => {
  it('escapes header and row cells and joins rows with CRLF', () => {
    expect(toCsv(['name', 'note'], [['=cmd', 'a,b'], ['ok', null]])).toBe(
      `name,note\r\n'=cmd,"a,b"\r\nok,`,
    );
  });
});
