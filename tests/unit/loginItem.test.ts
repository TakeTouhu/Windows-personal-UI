import { expect, test } from 'vitest';
import { loginItemPath } from '../../src/main/loginItem';

test('the portable build registers its own exe, not the temporary extraction folder', () => {
  expect(loginItemPath({ PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\MyPanel 0.1.0.exe' }, 'C:\\Users\\a\\AppData\\Local\\Temp\\x\\MyPanel.exe')).toBe(
    'D:\\Tools\\MyPanel 0.1.0.exe',
  );
});

test('installed and zip builds register the running exe', () => {
  expect(loginItemPath({}, 'C:\\Program Files\\MyPanel\\MyPanel.exe')).toBe('C:\\Program Files\\MyPanel\\MyPanel.exe');
});
