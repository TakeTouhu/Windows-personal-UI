import { expect, test } from 'vitest';
import { shellExecuteError } from '../../src/main/win/shellExecute';

test('ShellExecute error codes become Japanese messages', () => {
  expect(shellExecuteError(2)).toBe('ファイルが見つかりません');
  expect(shellExecuteError(3)).toBe('場所が見つかりません');
  expect(shellExecuteError(5)).toBe('アクセスが拒否されました（管理者の許可が得られなかった可能性があります）');
  expect(shellExecuteError(31)).toBe('このファイルを開くアプリが設定されていません');
  expect(shellExecuteError(1234)).toBe('起動に失敗しました（コード 1234）');
});
