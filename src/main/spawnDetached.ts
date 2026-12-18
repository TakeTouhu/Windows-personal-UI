import { spawn, type ChildProcess } from 'node:child_process';

/**
 * プログラムを切り離して起動する（Windows 以外の開発環境用）。
 * spawn は「見つからない」などの失敗を後から 'error' で知らせるため、起動できたか失敗したかが分かるまで待つ。
 */
export function spawnDetached(file: string, args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(file, args, { detached: true, stdio: 'ignore', cwd });
    } catch (e) {
      reject(e);
      return;
    }
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
