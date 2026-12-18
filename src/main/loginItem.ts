/**
 * Windows のログイン時に起動する exe のパス。
 * ポータブル版は一時フォルダに展開して動くため、展開元の exe（PORTABLE_EXECUTABLE_FILE）を登録する。
 */
export function loginItemPath(env: Record<string, string | undefined>, execPath: string): string {
  return env.PORTABLE_EXECUTABLE_FILE || execPath;
}
