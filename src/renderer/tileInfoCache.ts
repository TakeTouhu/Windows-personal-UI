import { useEffect, useState } from 'preact/hooks';
import type { TargetInfo } from '../shared/tileInfo';
import type { Target } from '../shared/types';
import { api } from './api';

/** 本体に問い合わせたアイコン・フォルダーかどうか・場所。アプリが動いている間は覚えておく */
const NONE: TargetInfo = { icon: null, isDir: null, location: null };
const pending = new Map<string, Promise<TargetInfo>>();
const known = new Map<string, TargetInfo>();

const keyOf = (t: Target) => JSON.stringify(t);

export function peekTileInfo(target: Target | null): TargetInfo | null {
  return target ? (known.get(keyOf(target)) ?? null) : null;
}

export function loadTileInfo(target: Target): Promise<TargetInfo> {
  const key = keyOf(target);
  let p = pending.get(key);
  if (!p) {
    p = api
      .getTileInfo(target)
      .catch(() => NONE)
      .then((info) => {
        known.set(key, info);
        return info;
      });
    pending.set(key, p);
  }
  return p;
}

/** 1 つの登録先の情報（まだ届いていなければ null） */
export function useTileInfo(target: Target | null): TargetInfo | null {
  const key = target ? keyOf(target) : null;
  const [, setVersion] = useState(0);
  useEffect(() => {
    if (!target || known.has(key!)) return;
    let alive = true;
    void loadTileInfo(target).then(() => alive && setVersion((v) => v + 1));
    return () => {
      alive = false;
    };
  }, [key]);
  return peekTileInfo(target);
}

/** 複数の登録先の情報。どれかが届くたびに描き直す */
export function useTileInfos(targets: (Target | null)[]): (t: Target | null) => TargetInfo | null {
  const keys = targets.filter((t): t is Target => t !== null).map(keyOf);
  const [, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    for (const t of targets) {
      if (t && !known.has(keyOf(t))) void loadTileInfo(t).then(() => alive && setVersion((v) => v + 1));
    }
    return () => {
      alive = false;
    };
  }, [keys.join('\n')]);
  return peekTileInfo;
}
