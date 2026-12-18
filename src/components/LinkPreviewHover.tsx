import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../hooks/useBackLayer';
import { getUrlHost, isPreviewableUrl, useLinkPreview } from '../lib/linkPreview';

const OPEN_DELAY_MS = 380;
const CLOSE_DELAY_MS = 160;
const CARD_WIDTH = 320;
const GAP = 8;

function LinkPreviewHoverCard({
  url,
  anchor,
  onPointerEnter,
  onPointerLeave,
}: {
  url: string;
  anchor: DOMRect;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const state = useLinkPreview(url, true);
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const height = card.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(GAP, Math.min(anchor.left, vw - CARD_WIDTH - GAP));
    const below = anchor.bottom + GAP;
    const top = below + height <= vh - GAP ? below : Math.max(GAP, anchor.top - GAP - height);
    setPos({ top, left });
  }, [anchor, state.status]);

  const preview = state.status === 'ready' ? state.preview : null;
  const host = getUrlHost(preview?.url || url);
  const siteLabel = preview?.siteName && preview.siteName !== host ? preview.siteName : host;

  return (
    <div
      ref={cardRef}
      className="link-hover-card"
      role="tooltip"
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: CARD_WIDTH }}
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
    >
      {preview?.image && !imageFailed && (
        <img
          className="link-hover-card-image"
          src={preview.image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
        />
      )}
      <div className="link-hover-card-body">
        <div className="link-hover-card-site">
          {preview?.favicon && !faviconFailed && (
            <img
              src={preview.favicon}
              alt=""
              width={14}
              height={14}
              referrerPolicy="no-referrer"
              onError={() => setFaviconFailed(true)}
            />
          )}
          <span>{siteLabel}</span>
        </div>
        {state.status === 'loading' || state.status === 'idle' ? (
          <div className="link-hover-card-skeleton" aria-label="Carregando prévia">
            <span />
            <span />
          </div>
        ) : preview ? (
          <>
            <div className="link-hover-card-title">{preview.title || host}</div>
            {preview.description && (
              <div className="link-hover-card-desc">{preview.description}</div>
            )}
          </>
        ) : (
          <div className="link-hover-card-desc">Prévia indisponível para este site.</div>
        )}
        <div className="link-hover-card-url">{url}</div>
      </div>
    </div>
  );
}

/** An external link that shows a rich preview card after hovering (or focusing) it briefly. */
export function PreviewableLink({ url, children }: { url: string; children: ReactNode }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  // Android's back closes the preview, like Escape.
  useBackLayer(anchor !== null, () => setAnchor(null));
  const previewable = isPreviewableUrl(url);

  const clearTimers = () => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
  };
  const scheduleOpen = () => {
    if (!previewable) return;
    clearTimers();
    openTimer.current = window.setTimeout(() => {
      const el = linkRef.current;
      if (el) setAnchor(el.getBoundingClientRect());
    }, OPEN_DELAY_MS);
  };
  const scheduleClose = () => {
    clearTimers();
    closeTimer.current = window.setTimeout(() => setAnchor(null), CLOSE_DELAY_MS);
  };

  useEffect(() => {
    if (!anchor) return;
    const close = () => setAnchor(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [anchor]);

  useEffect(() => clearTimers, []);

  return (
    <>
      <a
        ref={linkRef}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onFocus={scheduleOpen}
        onBlur={scheduleClose}
        onClick={() => {
          clearTimers();
          setAnchor(null);
        }}
      >
        {children}
      </a>
      {anchor &&
        createPortal(
          <LinkPreviewHoverCard
            url={url}
            anchor={anchor}
            onPointerEnter={clearTimers}
            onPointerLeave={scheduleClose}
          />,
          document.body,
        )}
    </>
  );
}
