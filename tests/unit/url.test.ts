import { expect, test } from 'vitest';
import { normalizeUrlInput } from '../../src/shared/url';

test('normalizeUrlInput adds https to a bare domain and leaves the rest alone', () => {
  expect(normalizeUrlInput('www.example.com/docs')).toBe('https://www.example.com/docs');
  expect(normalizeUrlInput('  example.co.jp ')).toBe('https://example.co.jp');
  expect(normalizeUrlInput('https://example.com')).toBe('https://example.com');
  expect(normalizeUrlInput('ms-settings:display')).toBe('ms-settings:display');
  expect(normalizeUrlInput('javascript:alert(1)')).toBe('javascript:alert(1)');
  expect(normalizeUrlInput('hello world')).toBe('hello world');
  expect(normalizeUrlInput('')).toBe('');
});
