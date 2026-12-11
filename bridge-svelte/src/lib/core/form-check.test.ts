import { describe, expect, it } from 'vitest';
import { decimalOnly, looksLikeEmail, wholeNumberOnly } from './form-check.js';
import { passwordHintOf } from './password-hint.js';

describe('our own field checks (TBP-1085)', () => {
  it('a whole-number field keeps only digits as typed, and a leading minus', () => {
    expect(wholeNumberOnly('hellow')).toBe('');
    expect(wholeNumberOnly('12a3')).toBe('123');
    expect(wholeNumberOnly('1.5')).toBe('15');
    expect(wholeNumberOnly('-42', true)).toBe('-42');
    expect(wholeNumberOnly('-42')).toBe('42');
  });

  it('a number field keeps one decimal point; a comma counts as one', () => {
    expect(decimalOnly('3,5')).toBe('3.5');
    expect(decimalOnly('1.2.3')).toBe('1.23');
    expect(decimalOnly('abc')).toBe('');
    expect(decimalOnly('-0.5', true)).toBe('-0.5');
  });

  it('an email address needs something@something.something', () => {
    expect(looksLikeEmail('iman+qrtest@nebulr.group')).toBe(true);
    expect(looksLikeEmail('  a@b.co ')).toBe(true);
    expect(looksLikeEmail('a@b')).toBe(false);
    expect(looksLikeEmail('not an email')).toBe(false);
  });
});

describe('one short password hint at a time (TBP-1045)', () => {
  const rules = { minLength: 12, requireUpper: true, requireDigit: true, blockEmail: true, blockCommon: true };

  it('before typing: only the main rule', () => {
    expect(passwordHintOf(rules, '')).toEqual({ key: 'rules.minLength', vars: { count: 12 }, kind: 'rule' });
  });

  it('while typing: the first rule still broken, as what to do', () => {
    expect(passwordHintOf(rules, 'abc')).toEqual({ key: 'password.tooShort', vars: { count: 12 }, kind: 'fix' });
    expect(passwordHintOf(rules, 'abcdefghijklm')).toEqual({ key: 'hint.upper', kind: 'fix' });
    expect(passwordHintOf(rules, 'Abcdefghijklm')).toEqual({ key: 'hint.digit', kind: 'fix' });
    expect(passwordHintOf(rules, 'Annaschmidt99x', 'annaschmidt@example.com')).toEqual({ key: 'hint.email', kind: 'fix' });
  });

  it('nothing once the page finds nothing wrong; the rules only Bridge checks never show up front', () => {
    expect(passwordHintOf(rules, 'Tall-Giraffe-Reads-9')).toBeNull();
    expect(passwordHintOf(null, 'eightchr')).toBeNull();
    expect(passwordHintOf(null, 'short')).toEqual({ key: 'password.tooShort', vars: { count: 8 }, kind: 'fix' });
  });
});
