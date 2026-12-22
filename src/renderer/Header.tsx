import type { RefObject } from 'preact';
import type { Category } from '../shared/tileInfo';
import { HEADER_H } from '../shared/types';
import type { Mode } from './Panel';
import { Sym } from './Sym';

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'app', label: 'アプリ' },
  { id: 'system', label: 'Windows 機能' },
  { id: 'files', label: 'ファイル・フォルダー' },
  { id: 'url', label: 'URL' },
];

const EDIT_GUIDE = '編集モード: ドラッグで作成・移動・サイズ変更。選んだグリッドは 1×1 / 2×1 / 2×2 ですぐに大きさを変えられます';

interface Props {
  mode: Mode;
  alwaysOnTop: boolean;
  query: string;
  category: Category;
  count: number;
  hasSelection: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onQuery(q: string): void;
  /** 検索欄で Enter（日本語入力の確定ではないもの） */
  onSearchEnter(): void;
  onCategory(c: Category): void;
  onToggleEdit(): void;
  onAdd(): void;
  onTogglePin(): void;
  onSettings(): void;
  onMinimize(): void;
  onClose(): void;
  onMatch(): void;
  onDelete(): void;
}

/** 上の帯: 1 行目 ブランドとウィンドウの操作 / 2 行目 検索・配置を編集・追加 / 3 行目 種類タブと件数（編集中は案内） */
export function Header(p: Props) {
  const editing = p.mode === 'edit';
  return (
    <header class="header" style={{ height: `${HEADER_H}px` }}>
      <div class="header-row header-row--top">
        <div class="brand" data-testid="brand">
          <div class="brand-mark">
            <Sym name="apps" size={22} />
          </div>
          <div class="brand-text">
            <div class="brand-name">MY PANEL</div>
            <div class="brand-sub">デスクトップランチャー</div>
          </div>
        </div>
        <div class="header-actions">
          <button
            type="button"
            class="chip-button"
            data-testid="pin-toggle"
            aria-pressed={p.alwaysOnTop}
            title="ほかのウィンドウより手前に表示し続ける"
            onClick={p.onTogglePin}
          >
            <Sym name="push_pin" size={16} />
            常に手前に表示
          </button>
          <button type="button" class="icon-button" data-testid="open-settings" title="設定" aria-label="設定" onClick={p.onSettings}>
            <Sym name="tune" />
          </button>
          <span class="header-sep" aria-hidden="true" />
          <button type="button" class="icon-button icon-button--plain" data-testid="window-minimize" title="最小化" aria-label="最小化" onClick={p.onMinimize}>
            <Sym name="remove" />
          </button>
          <button type="button" class="icon-button icon-button--plain" data-testid="window-close" title="閉じる" aria-label="閉じる" onClick={p.onClose}>
            <Sym name="close" />
          </button>
        </div>
      </div>

      <div class="header-row">
        <label class="search no-drag">
          <Sym name="search" size={18} class="search-icon" />
          <input
            ref={p.searchRef}
            type="search"
            data-testid="search-input"
            placeholder="アプリ、フォルダー、機能を検索..."
            value={p.query}
            disabled={editing}
            onInput={(e) => p.onQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              // 日本語入力の変換を確定する Enter では起動しない
              if (e.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              p.onSearchEnter();
            }}
          />
          <kbd class="kbd">Ctrl+K</kbd>
        </label>
        <div class="header-actions">
          <button type="button" class="button" data-testid="edit-toggle" aria-pressed={editing} onClick={p.onToggleEdit}>
            <Sym name="edit" size={18} />
            配置を編集
          </button>
          <button type="button" class="button button--primary" data-testid="add-tile" onClick={p.onAdd}>
            <Sym name="add" size={18} />
            追加
          </button>
        </div>
      </div>

      <div class="header-row">
        {editing ? (
          <div class="edit-banner" data-testid="edit-banner">
            <Sym name="info" size={18} />
            <span class="edit-banner-text" title={EDIT_GUIDE}>
              {EDIT_GUIDE}
            </span>
            <div class="toolbar" data-testid="toolbar">
              <button type="button" class="button button--small" data-testid="toolbar-match" disabled={!p.hasSelection} onClick={p.onMatch} title="選んだグリッドを、別のグリッドと同じ大きさにする">
                サイズを合わせる
              </button>
              <button type="button" class="button button--small" data-testid="toolbar-delete" disabled={!p.hasSelection} onClick={p.onDelete}>
                削除
              </button>
              <button type="button" class="button button--small button--primary" data-testid="toolbar-done" onClick={p.onToggleEdit}>
                編集を完了
              </button>
            </div>
          </div>
        ) : (
          <>
            <div class="tabs-bar no-drag" role="tablist" aria-label="種類">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  class="cat-tab"
                  data-testid={`cat-${c.id}`}
                  aria-selected={p.category === c.id}
                  onClick={() => p.onCategory(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <span class="item-count" data-testid="item-count">
              {p.count} ITEMS
            </span>
          </>
        )}
      </div>
    </header>
  );
}
