import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../hooks/useBackLayer';
import { CheckIcon, ChevronRightIcon } from './Icons';

/**
 * Right-click menus (Discord-style): every area of the app offers actions about what is under
 * the pointer. Shift + right-click always shows the browser's own menu.
 */
export type MenuEntry =
  | {
      kind?: 'item';
      label: string;
      icon?: ReactNode;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      checked?: boolean;
      /** Runs after the menu closes. */
      onSelect?: () => void;
      submenu?: MenuEntry[];
    }
  | { kind: 'separator' }
  | { kind: 'label'; label: string };

type MenuItemEntry = Extract<MenuEntry, { label: string }> & { kind?: 'item' };

interface OpenMenu {
  x: number;
  y: number;
  right?: number;
  items: MenuEntry[];
}

type FallbackBuilder = (target: Element) => MenuEntry[];

interface ContextMenuApi {
  /** `right`, when given, is where the menu's right edge goes instead of `x`. */
  openAt: (x: number, y: number, items: MenuEntry[], right?: number) => void;
  close: () => void;
  setFallback: (build: FallbackBuilder | null) => void;
  isTouchEvent: (e: MouseEvent) => boolean;
}

const ContextMenuContext = createContext<ContextMenuApi | null>(null);

/** Tidies a list: drops leading/trailing/double separators and empty submenus. */
export function cleanMenu(items: (MenuEntry | false | null | undefined)[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const item of items) {
    if (!item) continue;
    if (item.kind === 'separator') {
      if (out.length === 0 || out[out.length - 1].kind === 'separator') continue;
      out.push(item);
      continue;
    }
    if (item.kind !== 'label' && item.submenu) {
      const sub = cleanMenu(item.submenu);
      if (sub.length === 0) continue;
      out.push({ ...item, submenu: sub });
      continue;
    }
    out.push(item);
  }
  while (out.length > 0 && out[out.length - 1].kind === 'separator') out.pop();
  return out;
}

const isActionable = (e: MenuEntry): e is MenuItemEntry =>
  e.kind !== 'separator' && e.kind !== 'label' && !e.disabled;

function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.disabled;
  if (el instanceof HTMLInputElement) {
    return (
      !el.disabled &&
      ['text', 'search', 'url', 'email', 'tel', 'password', 'number', ''].includes(el.type)
    );
  }
  return false;
}

function isTextSelectionTarget(target: Element | null): boolean {
  if (!target) return false;
  if (isTextField(target)) return true;
  const active = document.activeElement;
  if (active && isTextField(active) && (active.contains(target) || target.contains(active))) {
    return true;
  }
  if (
    target.closest(
      'input, textarea, [contenteditable=""], [contenteditable="true"], [data-rich-line], .block-row, .editor-stage, .writing-column, .book-page, .pdf-page-text, .text-reader, .pore-codeblock, .pore-postit, .pore-table-editor',
    )
  ) {
    return true;
  }
  const sel = window.getSelection();
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
}

/** Cut / copy / paste / select-all for any text box, keeping the native undo stack. */
export type TextFieldLike = Pick<HTMLInputElement, 'selectionStart' | 'selectionEnd' | 'readOnly' | 'focus' | 'select'>;

export function buildTextFieldMenu(field: TextFieldLike): MenuEntry[] {
  const hasSelection = (field.selectionEnd ?? 0) > (field.selectionStart ?? 0);
  const editable = !field.readOnly;
  const refocus = () => field.focus({ preventScroll: true });
  return [
    {
      label: 'Recortar',
      shortcut: 'Ctrl+X',
      disabled: !hasSelection || !editable,
      onSelect: () => {
        refocus();
        document.execCommand('cut');
      },
    },
    {
      label: 'Copiar',
      shortcut: 'Ctrl+C',
      disabled: !hasSelection,
      onSelect: () => {
        refocus();
        document.execCommand('copy');
      },
    },
    {
      label: 'Colar',
      shortcut: 'Ctrl+V',
      disabled: !editable,
      onSelect: () => {
        void navigator.clipboard
          ?.readText()
          .then((text) => {
            refocus();
            if (text) document.execCommand('insertText', false, text);
          })
          .catch(() => {
            refocus();
          });
      },
    },
    { kind: 'separator' },
    {
      label: 'Selecionar tudo',
      shortcut: 'Ctrl+A',
      onSelect: () => {
        refocus();
        field.select();
      },
    },
  ];
}

function MenuList({
  items,
  x,
  y,
  right,
  depth,
  onCloseAll,
  onBack,
  parentRect,
}: {
  items: MenuEntry[];
  x: number;
  y: number;
  right?: number;
  depth: number;
  /** Closes the whole menu tree. */
  onCloseAll: () => void;
  /** Closes just this level (submenus). */
  onBack?: () => void;
  parentRect?: DOMRect;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [openSub, setOpenSub] = useState<{ idx: number; rect: DOMRect } | null>(null);
  const subTimer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    let left = x;
    let top = y;
    if (parentRect) {
      left = parentRect.right - 4;
      if (left + w > vw - 6) left = parentRect.left - w + 4;
      top = parentRect.top - 5;
    } else if (right !== undefined) {
      left = right - w;
    } else if (left + w > vw - 6) {
      left = Math.max(6, x - w);
    }
    if (top + h > vh - 6) top = Math.max(6, vh - h - 6);
    setPos({ left: Math.max(6, left), top: Math.max(6, top) });
  }, [x, y, right, parentRect, items]);

  const run = useCallback(
    (item: MenuItemEntry) => {
      if (item.disabled || item.submenu) return;
      onCloseAll();
      // Let the menu unmount first so focus/selection are back on the original target.
      window.setTimeout(() => item.onSelect?.(), 0);
    },
    [onCloseAll],
  );

  const openSubmenuAt = (idx: number) => {
    const row = ref.current?.querySelector<HTMLElement>(`[data-menu-idx="${idx}"]`);
    if (row) setOpenSub({ idx, rect: row.getBoundingClientRect() });
  };

  // Keyboard: only the deepest open list reacts.
  useEffect(() => {
    if (openSub) return;
    const onKey = (e: KeyboardEvent) => {
      const actionable = items
        .map((it, i) => (isActionable(it) ? i : -1))
        .filter((i) => i >= 0);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (actionable.length === 0) return;
        const pos0 = actionable.indexOf(activeIdx);
        const next =
          e.key === 'ArrowDown'
            ? actionable[(pos0 + 1) % actionable.length]
            : actionable[(pos0 - 1 + actionable.length) % actionable.length];
        setActiveIdx(next ?? actionable[0]);
      } else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
        const item = items[activeIdx];
        if (!item || !isActionable(item)) {
          if (e.key !== 'ArrowRight') {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (item.submenu) openSubmenuAt(activeIdx);
        else if (e.key !== 'ArrowRight') run(item);
      } else if (e.key === 'ArrowLeft' && depth > 0) {
        e.preventDefault();
        e.stopPropagation();
        onBack?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [activeIdx, depth, items, onBack, openSub, run]);

  useEffect(() => () => window.clearTimeout(subTimer.current), []);

  return (
    <>
      <div
        ref={ref}
        className="ctx-menu"
        role="menu"
        style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
        onMouseDown={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((item, idx) => {
          if (item.kind === 'separator') {
            return <div key={`sep-${idx}`} className="ctx-menu-sep" role="separator" />;
          }
          if (item.kind === 'label') {
            return (
              <div key={`lbl-${idx}`} className="ctx-menu-label">
                {item.label}
              </div>
            );
          }
          const isActive = idx === activeIdx;
          return (
            <button
              key={`${item.label}-${idx}`}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-menu-idx={idx}
              aria-disabled={item.disabled || undefined}
              aria-haspopup={item.submenu ? 'menu' : undefined}
              aria-expanded={item.submenu ? openSub?.idx === idx : undefined}
              className={`ctx-menu-item${isActive ? ' is-active' : ''}${
                item.danger ? ' is-danger' : ''
              }${item.disabled ? ' is-disabled' : ''}`}
              onMouseEnter={() => {
                setActiveIdx(item.disabled ? -1 : idx);
                window.clearTimeout(subTimer.current);
                if (item.submenu && !item.disabled) {
                  subTimer.current = window.setTimeout(() => openSubmenuAt(idx), 90);
                } else {
                  subTimer.current = window.setTimeout(() => setOpenSub(null), 140);
                }
              }}
              onClick={() => {
                if (item.submenu) openSubmenuAt(idx);
                else run(item);
              }}
            >
              <span className="ctx-menu-icon" aria-hidden="true">
                {item.checked ? <CheckIcon size={14} /> : item.icon}
              </span>
              <span className="ctx-menu-text">{item.label}</span>
              {item.shortcut && <span className="ctx-menu-shortcut">{item.shortcut}</span>}
              {item.submenu && (
                <span className="ctx-menu-arrow" aria-hidden="true">
                  <ChevronRightIcon size={12} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {openSub && (() => {
        const parent = items[openSub.idx];
        if (!parent || parent.kind === 'separator' || parent.kind === 'label' || !parent.submenu) {
          return null;
        }
        return (
          <MenuList
            items={parent.submenu}
            x={0}
            y={0}
            depth={depth + 1}
            parentRect={openSub.rect}
            onCloseAll={onCloseAll}
            onBack={() => setOpenSub(null)}
            key={`sub-${openSub.idx}`}
          />
        );
      })()}
    </>
  );
}

/** Wraps the app; renders the active menu and offers a fallback menu for unclaimed areas. */
export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  // Android's back closes an open menu.
  useBackLayer(menu !== null, () => setMenu(null));
  /** Menu for areas no component claimed (blank space, toolbars…); the app registers it. */
  const fallbackRef = useRef<FallbackBuilder | null>(null);
  const setFallback = useCallback((build: FallbackBuilder | null) => {
    fallbackRef.current = build;
  }, []);

  const close = useCallback(() => setMenu(null), []);
  const openAt = useCallback((x: number, y: number, items: MenuEntry[], right?: number) => {
    const cleaned = cleanMenu(items);
    if (cleaned.length === 0) return;
    setMenu({ x, y, right, items: cleaned });
  }, []);

  const touchStateRef = useRef({
    activeTouchCount: 0,
    lastPointerType: '',
    lastTouchAt: 0,
  });

  useEffect(() => {
    const state = touchStateRef.current;
    const onPointerDown = (e: PointerEvent) => {
      state.lastPointerType = e.pointerType || '';
      if (e.pointerType === 'touch') {
        state.lastTouchAt = performance.now();
      }
    };
    const onTouchStart = (e: TouchEvent) => {
      state.activeTouchCount = e.touches.length;
      state.lastPointerType = 'touch';
      state.lastTouchAt = performance.now();
    };
    const onTouchEnd = (e: TouchEvent) => {
      state.activeTouchCount = e.touches.length;
      state.lastPointerType = 'touch';
      state.lastTouchAt = performance.now();
    };
    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    window.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('touchstart', onTouchStart, true);
      window.removeEventListener('touchend', onTouchEnd, true);
      window.removeEventListener('touchcancel', onTouchEnd, true);
    };
  }, []);

  const isTouchEvent = useCallback((e: MouseEvent) => {
    const pointerType = (e as PointerEvent).pointerType;
    if (pointerType === 'touch') return true;
    if (pointerType === 'mouse') return false;
    const state = touchStateRef.current;
    return (
      state.activeTouchCount > 0 ||
      (state.lastPointerType === 'touch' && performance.now() - state.lastTouchAt < 1200)
    );
  }, []);

  // Areas no component handled: text boxes get cut/copy/paste, the rest the app-wide menu.
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (e.shiftKey || e.defaultPrevented || isTouchEvent(e)) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.closest('[data-native-context-menu]')) return;
      const field = isTextField(document.activeElement) && document.activeElement.contains(target)
        ? document.activeElement
        : isTextField(target)
          ? target
          : null;
      let items: MenuEntry[] = [];
      if (field) {
        items = buildTextFieldMenu(field);
      } else if (target.closest('a[href]')) {
        const href = (target.closest('a[href]') as HTMLAnchorElement).href;
        items = buildLinkMenu(href);
      } else if (fallbackRef.current) {
        items = fallbackRef.current(target);
      }
      if (items.length === 0) return;
      e.preventDefault();
      openAt(e.clientX, e.clientY, items);
    };
    document.addEventListener('contextmenu', onContextMenu);
    return () => document.removeEventListener('contextmenu', onContextMenu);
  }, [isTouchEvent, openAt]);

  // Close on outside click, Escape, scroll, resize, blur.
  useEffect(() => {
    if (!menu) return;
    const onPointer = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest?.('.ctx-menu')) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Tab') {
        close();
      }
    };
    const onScroll = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest?.('.ctx-menu')) return;
      close();
    };
    window.addEventListener('mousedown', onPointer, true);
    window.addEventListener('touchstart', onPointer, { capture: true, passive: true });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', onPointer, true);
      window.removeEventListener('touchstart', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [close, menu]);

  const api = useMemo(
    () => ({ openAt, close, setFallback, isTouchEvent }),
    [openAt, close, setFallback, isTouchEvent],
  );

  return (
    <ContextMenuContext.Provider value={api}>
      {children}
      {menu &&
        createPortal(
          <div className="ctx-menu-layer">
            <MenuList items={menu.items} x={menu.x} y={menu.y} right={menu.right} depth={0} onCloseAll={close} />
          </div>,
          document.body,
        )}
    </ContextMenuContext.Provider>
  );
}

/**
 * Returns a handler for `onContextMenu`. The builder runs at click time, so it can read the
 * current selection. Shift + right-click falls through to the browser menu.
 */
export function useContextMenu() {
  const api = useContext(ContextMenuContext);
  return useCallback(
    (build: (e: ReactMouseEvent) => (MenuEntry | false | null | undefined)[]) =>
      (e: ReactMouseEvent) => {
        if (!api || e.shiftKey) return;
        const target = e.target instanceof Element ? e.target : null;
        if (api.isTouchEvent(e.nativeEvent) && isTextSelectionTarget(target)) {
          api.close();
          return;
        }
        const items = cleanMenu(build(e));
        if (items.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        api.openAt(e.clientX, e.clientY, items);
      },
    [api],
  );
}

/** Returns a handler for `onClick` of a button that opens a menu right below itself. */
export function useMenuButton() {
  const api = useContext(ContextMenuContext);
  return useCallback(
    (build: () => (MenuEntry | false | null | undefined)[]) => (e: ReactMouseEvent<HTMLElement>) => {
      const box = e.currentTarget.getBoundingClientRect();
      // Past the middle of the screen the menu lines up with the button's right edge.
      const right = box.left + box.width / 2 > window.innerWidth / 2;
      e.stopPropagation();
      api?.openAt(box.left, box.bottom + 4, cleanMenu(build()), right ? box.right : undefined);
    },
    [api],
  );
}

/** Registers the app-wide menu shown where no component offers its own. */
export function useFallbackContextMenu(build: FallbackBuilder) {
  const api = useContext(ContextMenuContext);
  const buildRef = useRef(build);
  buildRef.current = build;
  useEffect(() => {
    if (!api) return;
    api.setFallback((target) => buildRef.current(target));
    return () => api.setFallback(null);
  }, [api]);
}

export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard
    ?.writeText(text)
    .then(() => true)
    .catch(() => false) ?? Promise.resolve(false);
}

import { isSafeLinkUrl } from '../lib/mediaSafety';
export { isSafeLinkUrl };

/** Actions for any safe http(s)/mailto link. */
export function buildLinkMenu(href: string, extra: MenuEntry[] = []): MenuEntry[] {
  const trimmed = href.trim();
  const isMail = /^mailto:/i.test(trimmed);
  const safe = isSafeLinkUrl(trimmed);
  return [
    ...(safe
      ? [
          {
            label: isMail ? 'Escrever e-mail' : 'Abrir link',
            onSelect: () => window.open(trimmed, '_blank', 'noopener,noreferrer'),
          },
        ]
      : []),
    {
      label: isMail ? 'Copiar e-mail' : 'Copiar endereço do link',
      onSelect: () => void copyText(isMail ? trimmed.replace(/^mailto:/i, '') : trimmed),
    },
    ...extra,
  ];
}
