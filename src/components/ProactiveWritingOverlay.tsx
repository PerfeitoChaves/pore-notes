import { CheckIcon } from './Icons';
import { STAGE_REST, stageMoves } from '../lib/motion/pages';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { getTextControlSpanRects, type TextSpanViewportRect } from '../lib/caretCoords';
import {
  addWordToPersonalDictionary,
  analyzeTextOffline,
  analyzeTextProactiveCached,
  applyAllUnambiguousIssues,
  loadPersonalDictionary,
  type WritingIssue,
  type WritingIssueCategory,
} from '../lib/writingAssistant';

interface ProactiveWritingOverlayProps {
  enabled: boolean;
  spellLang: string;
  allowOnline: boolean;
  isProtectedNote: boolean;
  activeNoteContent?: string;
  onApplyNoteContent?: (nextContent: string) => void;
  onNotify?: (msg: string) => void;
}

type IssueTarget =
  | { kind: 'control'; el: HTMLInputElement | HTMLTextAreaElement }
  | { kind: 'contenteditable'; el: HTMLElement }
  | { kind: 'rendered-block'; el: HTMLElement; occurrenceIndex: number };

interface PositionedIssue {
  key: string;
  issue: WritingIssue;
  rects: TextSpanViewportRect[];
  anchorRect: TextSpanViewportRect;
  target: IssueTarget;
}

interface ActiveControlSummary {
  el: HTMLElement;
  rect: DOMRect;
  text: string;
  issues: WritingIssue[];
}

const EXCLUDED_SELECTOR = [
  '.cmd-backdrop',
  '.note-find-bar',
  '.code-block-textarea',
  '[data-grammar-ignore="true"]',
  '[spellcheck="false"]',
].join(', ');

const SUPPORTED_INPUT_TYPES = new Set(['text', 'search']);

function isEligibleTextControl(
  el: Element | null,
): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el.matches(EXCLUDED_SELECTOR) || el.closest(EXCLUDED_SELECTOR)) return false;
  if (el instanceof HTMLTextAreaElement) {
    if (el.readOnly || el.disabled) return false;
    return !el.classList.contains('title-input');
  }
  if (el instanceof HTMLInputElement) {
    if (el.readOnly || el.disabled) return false;
    if (!SUPPORTED_INPUT_TYPES.has((el.type || 'text').toLowerCase())) return false;
    if (el.classList.contains('title-input')) {
      return false;
    }
    return el.classList.contains('block-line-input') || Boolean(el.closest('.editor-stage, .pore-postit-card, .pore-callout-card, .pore-toggle-card'));
  }
  return false;
}

function isEligibleContentEditable(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (!el.isContentEditable) return false;
  if (el.matches(EXCLUDED_SELECTOR) || el.closest(EXCLUDED_SELECTOR)) return false;
  return true;
}

function collectDomText(root: HTMLElement): { text: string; nodes: Array<{ node: Text; start: number; end: number }> } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Array<{ node: Text; start: number; end: number }> = [];
  let text = '';
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    const t = cur as Text;
    const val = t.nodeValue || '';
    if (!val) continue;
    const parentTag = t.parentElement?.tagName.toLowerCase();
    if (parentTag === 'code' || parentTag === 'pre' || parentTag === 'kbd') {
      const spaces = ' '.repeat(val.length);
      text += spaces;
      continue;
    }
    const start = text.length;
    text += val;
    nodes.push({ node: t, start, end: text.length });
  }
  return { text, nodes };
}

function getDomSpanRects(
  containerRect: DOMRect,
  nodes: Array<{ node: Text; start: number; end: number }>,
  offset: number,
  length: number,
): TextSpanViewportRect[] {
  const targetStart = offset;
  const targetEnd = offset + length;
  const startEntry = nodes.find((n) => n.end > targetStart && n.start <= targetStart);
  const endEntry = nodes.find((n) => n.end >= targetEnd && n.start < targetEnd);
  if (!startEntry || !endEntry) return [];

  try {
    const range = document.createRange();
    range.setStart(startEntry.node, Math.max(0, targetStart - startEntry.start));
    range.setEnd(endEntry.node, Math.max(0, targetEnd - endEntry.start));
    const rects = Array.from(range.getClientRects());
    const out: TextSpanViewportRect[] = [];
    for (const r of rects) {
      if (r.width < 2 || r.height < 2) continue;
      if (r.bottom < containerRect.top || r.top > containerRect.bottom) continue;
      if (r.right < containerRect.left || r.left > containerRect.right) continue;
      out.push({ left: r.left, top: r.top, width: r.width, height: r.height });
    }
    return out;
  } catch {
    return [];
  }
}

function replaceTextControlValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  start: number,
  length: number,
  replacement: string,
): void {
  const cur = el.value;
  const next = cur.slice(0, start) + replacement + cur.slice(start + length);
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, next);
  } else {
    el.value = next;
  }
  const cursorPos = start + replacement.length;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  window.requestAnimationFrame(() => {
    try {
      el.focus();
      el.setSelectionRange(cursorPos, cursorPos);
    } catch {
      // ignore non-selectable controls
    }
  });
}

function replaceInContentEditable(
  nodes: Array<{ node: Text; start: number; end: number }>,
  offset: number,
  length: number,
  replacement: string,
): boolean {
  const startEntry = nodes.find((n) => n.end > offset && n.start <= offset);
  const endEntry = nodes.find((n) => n.end >= offset + length && n.start < offset + length);
  if (!startEntry || !endEntry) return false;
  try {
    const range = document.createRange();
    range.setStart(startEntry.node, Math.max(0, offset - startEntry.start));
    range.setEnd(endEntry.node, Math.max(0, offset + length - endEntry.start));
    const sel = window.getSelection();
    if (!sel) return false;
    sel.removeAllRanges();
    sel.addRange(range);
    if (typeof document.execCommand === 'function') {
      return document.execCommand('insertText', false, replacement);
    }
    range.deleteContents();
    range.insertNode(document.createTextNode(replacement));
    return true;
  } catch {
    return false;
  }
}

function replaceNthOccurrence(
  haystack: string,
  needle: string,
  occurrenceIndex: number,
  replacement: string,
): string | null {
  if (!needle) return null;
  let searchFrom = 0;
  let count = 0;
  while (searchFrom <= haystack.length) {
    const idx = haystack.indexOf(needle, searchFrom);
    if (idx === -1) break;
    if (count === occurrenceIndex) {
      return haystack.slice(0, idx) + replacement + haystack.slice(idx + needle.length);
    }
    count += 1;
    searchFrom = idx + Math.max(1, needle.length);
  }
  return null;
}

const CATEGORY_LABEL: Record<WritingIssueCategory, string> = {
  spelling: 'Ortografia',
  grammar: 'Gramática',
  style: 'Estilo',
};

/**
 * Global proactive QuillBot-style inline spell & grammar assistant.
 * Draws clickable underlines directly inside focused fields and visible note blocks,
 * showing floating 1-click suggestion cards on hover/click/caret proximity.
 */
export function ProactiveWritingOverlay({
  enabled,
  spellLang,
  allowOnline,
  isProtectedNote,
  activeNoteContent,
  onApplyNoteContent,
  onNotify,
}: ProactiveWritingOverlayProps) {
  const [positionedIssues, setPositionedIssues] = useState<PositionedIssue[]>([]);
  const [controlSummary, setControlSummary] = useState<ActiveControlSummary | null>(null);
  const [openIssueKey, setOpenIssueKey] = useState<string | null>(null);
  const [sessionIgnored, setSessionIgnored] = useState<Set<string>>(() => new Set());
  const [dictTick, setDictTick] = useState(0);

  const lastTypedAtRef = useRef(0);
  const onlineResultsRef = useRef<Map<string, WritingIssue[]>>(new Map());
  const hoverCloseTimerRef = useRef<number | null>(null);
  const grammarDebounceRef = useRef<number | null>(null);
  const recomputeRafRef = useRef<number | null>(null);

  const clearHoverCloseTimer = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setOpenIssueKey(null);
    }, 260);
  };

  const mergeWithCachedOnline = useCallback(
    (text: string): WritingIssue[] => {
      const dict = new Set(loadPersonalDictionary());
      const offline = analyzeTextOffline(text, spellLang, sessionIgnored);
      const cached = onlineResultsRef.current.get(text) || [];
      const merged = [...offline];
      for (const gm of cached) {
        const lower = gm.original.trim().toLowerCase();
        if (dict.has(lower) || sessionIgnored.has(lower)) continue;
        if (
          !merged.some(
            (it) => gm.offset < it.offset + it.length && gm.offset + gm.length > it.offset,
          )
        ) {
          merged.push(gm);
        }
      }
      return merged.sort((a, b) => a.offset - b.offset);
    },
    [sessionIgnored, spellLang],
  );

  const recomputePositions = useCallback(() => {
    // While pages change nothing is where it will be; STAGE_REST brings the marks back.
    if (!enabled || stageMoves()) {
      setPositionedIssues([]);
      setControlSummary(null);
      return;
    }

    const items: PositionedIssue[] = [];
    const activeEl = document.activeElement;
    const focusedControl = isEligibleTextControl(activeEl) ? activeEl : null;
    const focusedEditable = !focusedControl && isEligibleContentEditable(activeEl) ? activeEl : null;
    const recentlyTyped = Date.now() - lastTypedAtRef.current < 680;

    let summary: ActiveControlSummary | null = null;

    if (focusedControl) {
      const value = focusedControl.value;
      const issues = mergeWithCachedOnline(value);
      const selStart = focusedControl.selectionStart ?? -1;
      const selEnd = focusedControl.selectionEnd ?? -1;
      const isCollapsed = selStart >= 0 && selStart === selEnd;

      const boxRect = focusedControl.getBoundingClientRect();
      if (boxRect.width > 40 && boxRect.height > 18) {
        summary = { el: focusedControl, rect: boxRect, text: value, issues };
      }

      for (const issue of issues) {
        if (
          recentlyTyped &&
          isCollapsed &&
          selStart >= issue.offset &&
          selStart <= issue.offset + issue.length
        ) {
          continue;
        }
        const rects = getTextControlSpanRects(focusedControl, issue.offset, issue.length);
        if (rects.length === 0) continue;
        items.push({
          key: `ctrl:${issue.id}:${issue.offset}`,
          issue,
          rects,
          anchorRect: rects[0],
          target: { kind: 'control', el: focusedControl },
        });
      }
    } else if (focusedEditable) {
      const collected = collectDomText(focusedEditable);
      const issues = mergeWithCachedOnline(collected.text);
      const boxRect = focusedEditable.getBoundingClientRect();
      if (boxRect.width > 40 && boxRect.height > 18) {
        summary = { el: focusedEditable, rect: boxRect, text: collected.text, issues };
      }
      for (const issue of issues) {
        const rects = getDomSpanRects(boxRect, collected.nodes, issue.offset, issue.length);
        if (rects.length === 0) continue;
        items.push({
          key: `ce:${issue.id}:${issue.offset}`,
          issue,
          rects,
          anchorRect: rects[0],
          target: { kind: 'contenteditable', el: focusedEditable },
        });
      }
    }

    // Also inspect visible rendered blocks in active BlockEditor so errors show before clicking
    const renderedBoxes = document.querySelectorAll(
      '.editor-stage .block-content [role="textbox"], .editor-stage .pore-callout-rendered',
    );
    const seenOccurrence = new Map<string, number>();
    const maxScan = Math.min(renderedBoxes.length, 45);
    for (let i = 0; i < maxScan; i += 1) {
      const box = renderedBoxes[i] as HTMLElement;
      if (box === focusedEditable) continue;
      const boxRect = box.getBoundingClientRect();
      if (boxRect.height <= 0 || boxRect.bottom < 40 || boxRect.top > window.innerHeight - 20) {
        continue;
      }
      const collected = collectDomText(box);
      if (!collected.text.trim()) continue;
      const issues = mergeWithCachedOnline(collected.text);
      for (const issue of issues) {
        const occ = seenOccurrence.get(issue.original) ?? 0;
        seenOccurrence.set(issue.original, occ + 1);
        const rects = getDomSpanRects(boxRect, collected.nodes, issue.offset, issue.length);
        if (rects.length === 0) continue;
        items.push({
          key: `rb:${i}:${issue.offset}:${issue.original}`,
          issue,
          rects,
          anchorRect: rects[0],
          target: { kind: 'rendered-block', el: box, occurrenceIndex: occ },
        });
      }
    }

    setControlSummary(summary);
    setPositionedIssues(items.slice(0, 120));
  }, [enabled, mergeWithCachedOnline]);

  const scheduleRecompute = useCallback(() => {
    if (recomputeRafRef.current !== null) {
      window.cancelAnimationFrame(recomputeRafRef.current);
    }
    recomputeRafRef.current = window.requestAnimationFrame(() => {
      recomputeRafRef.current = null;
      recomputePositions();
    });
  }, [recomputePositions]);

  // Background deep grammar analysis on active control with debounce
  const scheduleDeepGrammar = useCallback(
    (text: string) => {
      if (!allowOnline || !enabled || isProtectedNote || text.trim().length < 5) return;
      if (!document.activeElement?.closest('.editor-stage')) return;
      if (onlineResultsRef.current.has(text)) return;
      if (grammarDebounceRef.current !== null) {
        window.clearTimeout(grammarDebounceRef.current);
      }
      grammarDebounceRef.current = window.setTimeout(() => {
        grammarDebounceRef.current = null;
        void analyzeTextProactiveCached(text, spellLang, sessionIgnored, true).then((issues) => {
          if (onlineResultsRef.current.size >= 40) onlineResultsRef.current.clear();
          onlineResultsRef.current.set(
            text,
            issues.filter((it) => it.source === 'grammar'),
          );
          scheduleRecompute();
        });
      }, 760);
    },
    [allowOnline, enabled, isProtectedNote, scheduleRecompute, sessionIgnored, spellLang],
  );

  useEffect(() => {
    if (!enabled) {
      setPositionedIssues([]);
      setControlSummary(null);
      setOpenIssueKey(null);
      return;
    }

    scheduleRecompute();

    const onInputOrFocus = () => {
      const el = document.activeElement;
      if (isEligibleTextControl(el)) {
        lastTypedAtRef.current = Date.now();
        scheduleDeepGrammar(el.value);
        window.setTimeout(scheduleRecompute, 700);
      } else if (isEligibleContentEditable(el)) {
        lastTypedAtRef.current = Date.now();
        scheduleDeepGrammar(el.innerText || '');
        window.setTimeout(scheduleRecompute, 700);
      }
      scheduleRecompute();
    };

    const onPointerOrKey = () => {
      scheduleRecompute();
    };

    const onScrollOrResize = () => {
      scheduleRecompute();
    };

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenIssueKey(null);
      }
    };

    document.addEventListener('input', onInputOrFocus, true);
    document.addEventListener('focusin', onInputOrFocus, true);
    document.addEventListener('focusout', onPointerOrKey, true);
    document.addEventListener('keyup', onPointerOrKey, true);
    document.addEventListener('click', onPointerOrKey, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener(STAGE_REST, onScrollOrResize);
    window.addEventListener('keydown', onEsc);

    return () => {
      document.removeEventListener('input', onInputOrFocus, true);
      document.removeEventListener('focusin', onInputOrFocus, true);
      document.removeEventListener('focusout', onPointerOrKey, true);
      document.removeEventListener('keyup', onPointerOrKey, true);
      document.removeEventListener('click', onPointerOrKey, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener(STAGE_REST, onScrollOrResize);
      window.removeEventListener('keydown', onEsc);
      if (grammarDebounceRef.current !== null) window.clearTimeout(grammarDebounceRef.current);
      if (recomputeRafRef.current !== null) window.cancelAnimationFrame(recomputeRafRef.current);
      clearHoverCloseTimer();
    };
  }, [activeNoteContent, dictTick, enabled, scheduleDeepGrammar, scheduleRecompute, sessionIgnored, spellLang]);

  const activeIssueItem = useMemo(
    () => positionedIssues.find((it) => it.key === openIssueKey) || null,
    [openIssueKey, positionedIssues],
  );

  // Close popover if underlying issue disappeared after edit
  useEffect(() => {
    if (openIssueKey && !activeIssueItem) {
      setOpenIssueKey(null);
    }
  }, [activeIssueItem, openIssueKey]);
  // Android's back closes the suggestion popover, like Escape.
  useBackLayer(Boolean(activeIssueItem), () => setOpenIssueKey(null));

  const applySuggestion = (item: PositionedIssue, replacement: string) => {
    setOpenIssueKey(null);
    if (item.target.kind === 'control') {
      replaceTextControlValue(item.target.el, item.issue.offset, item.issue.length, replacement);
      onNotify?.(`Corrigido para "${replacement}"`);
      scheduleRecompute();
      return;
    }

    if (item.target.kind === 'contenteditable') {
      const collected = collectDomText(item.target.el);
      const ok = replaceInContentEditable(
        collected.nodes,
        item.issue.offset,
        item.issue.length,
        replacement,
      );
      if (ok) {
        item.target.el.dispatchEvent(new Event('input', { bubbles: true }));
        onNotify?.(`Corrigido para "${replacement}"`);
      }
      scheduleRecompute();
      return;
    }

    if (item.target.kind === 'rendered-block') {
      if (activeNoteContent !== undefined && onApplyNoteContent) {
        const updated = replaceNthOccurrence(
          activeNoteContent,
          item.issue.original,
          item.target.occurrenceIndex,
          replacement,
        );
        if (updated && updated !== activeNoteContent) {
          onApplyNoteContent(updated);
          onNotify?.(`Corrigido para "${replacement}"`);
          return;
        }
      }
      item.target.el.click();
    }
  };

  const applyAllInFocusedControl = () => {
    if (!controlSummary) return;
    const { el, text, issues } = controlSummary;
    const { content: next, appliedCount } = applyAllUnambiguousIssues(text, issues);
    if (appliedCount > 0 && (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) {
      replaceTextControlValue(el, 0, text.length, next);
      onNotify?.(
        appliedCount === 1
          ? '1 correção aplicada'
          : `${appliedCount} correções aplicadas`,
      );
      scheduleRecompute();
    }
  };

  if (!enabled) return null;

  const badgePos = controlSummary
    ? {
        left: Math.min(window.innerWidth - 46, controlSummary.rect.right - 34),
        top: Math.min(window.innerHeight - 38, Math.max(12, controlSummary.rect.bottom - 26)),
      }
    : null;

  const popoverStyle = (() => {
    if (!activeIssueItem) return null;
    const a = activeIssueItem.anchorRect;
    const width = 264;
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, a.left));
    const preferBelow = a.top + a.height + 145 < window.innerHeight;
    const top = preferBelow ? a.top + a.height + 6 : Math.max(12, a.top - 128);
    return { left, top, width };
  })();

  return (
    <div className="pore-proactive-layer" aria-hidden={positionedIssues.length === 0 && !badgePos}>
      {positionedIssues.map((item) =>
        item.rects.map((r, rIdx) => (
          <button
            key={`${item.key}#${rIdx}`}
            type="button"
            className={`pore-proactive-underline pore-proactive-underline--${item.issue.category}`}
            style={{
              left: `${r.left}px`,
              top: `${r.top + r.height - 3}px`,
              width: `${Math.max(8, r.width)}px`,
            }}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => {
              clearHoverCloseTimer();
              setOpenIssueKey(item.key);
            }}
            onMouseLeave={scheduleHoverClose}
            onClick={(e) => {
              e.stopPropagation();
              clearHoverCloseTimer();
              setOpenIssueKey(item.key);
            }}
            aria-label={`${CATEGORY_LABEL[item.issue.category]}: ${item.issue.original}`}
          />
        )),
      )}

      {/* Only speak up when there is something to fix: a "✓" on every line is noise. */}
      {badgePos && controlSummary && controlSummary.issues.length > 0 && (
        <button
          type="button"
          className={`pore-quill-badge${
            controlSummary.issues.length > 0 ? ' has-issues' : ' is-clean'
          }`}
          style={{ left: `${badgePos.left}px`, top: `${badgePos.top}px` }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const first = positionedIssues.find((it) => it.target.kind === 'control' || it.target.kind === 'contenteditable');
            if (first) {
              setOpenIssueKey((cur) => (cur === first.key ? null : first.key));
            }
          }}
          title={
            controlSummary.issues.length > 0
              ? `${controlSummary.issues.length} ajuste(s) sugerido(s) — clique para ver`
              : 'Escrita revisada · nenhum erro encontrado'
          }
          aria-label="Assistente de escrita proativo"
        >
          {controlSummary.issues.length > 0 ? controlSummary.issues.length : <CheckIcon size={12} />}
        </button>
      )}

      {activeIssueItem && popoverStyle && (
        <div
          className="pore-quill-popover"
          style={{
            left: `${popoverStyle.left}px`,
            top: `${popoverStyle.top}px`,
            width: `${popoverStyle.width}px`,
          }}
          role="dialog"
          aria-label="Sugestão de correção"
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={clearHoverCloseTimer}
          onMouseLeave={scheduleHoverClose}
        >
          <div className="pore-quill-popover-head">
            <span className={`pore-quill-cat is-${activeIssueItem.issue.category}`}>
              {CATEGORY_LABEL[activeIssueItem.issue.category]}
            </span>
            <span className="pore-quill-orig">{activeIssueItem.issue.original}</span>
          </div>

          <p className="pore-quill-msg">{activeIssueItem.issue.message}</p>

          {activeIssueItem.issue.suggestions.length > 0 && (
            <div className="pore-quill-suggestions">
              {activeIssueItem.issue.suggestions.slice(0, 4).map((sug) => (
                <button
                  key={sug}
                  type="button"
                  className="pore-quill-fix-btn"
                  onClick={() => applySuggestion(activeIssueItem, sug)}
                >
                  {sug}
                </button>
              ))}
            </div>
          )}

          <div className="pore-quill-popover-foot">
            <button
              type="button"
              className="pore-quill-link-btn"
              onClick={() => {
                const key = activeIssueItem.issue.original.trim().toLowerCase();
                setSessionIgnored((prev) => {
                  const next = new Set(prev);
                  next.add(key);
                  return next;
                });
                setOpenIssueKey(null);
              }}
            >
              Ignorar
            </button>
            <button
              type="button"
              className="pore-quill-link-btn"
              onClick={() => {
                addWordToPersonalDictionary(activeIssueItem.issue.original);
                setDictTick((n) => n + 1);
                onNotify?.(`"${activeIssueItem.issue.original}" salvo no dicionário`);
                setOpenIssueKey(null);
              }}
            >
              + Dicionário
            </button>
            {controlSummary && controlSummary.issues.filter((it) => it.suggestions.length > 0).length > 1 && (
              <button
                type="button"
                className="pore-quill-link-btn"
                onClick={applyAllInFocusedControl}
              >
                Corrigir tudo
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
