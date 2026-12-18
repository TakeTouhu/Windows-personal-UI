import { expect, test } from 'vitest';
import { spawnDetached } from '../../src/main/spawnDetached';

test('spawnDetached rejects when the program does not exist', async () => {
  await expect(spawnDetached('/nonexistent/マイパネル/prog', [])).rejects.toThrow(/ENOENT/);
});

test('spawnDetached resolves once the program has started', async () => {
  await expect(spawnDetached(process.execPath, ['-e', '0'], '/')).resolves.toBeUndefined();
});
