import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Shown instead of the label, which stays as the name of the button. */
  icon?: ReactNode;
  hideBelowLg?: boolean;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  role?: 'tablist' | 'group';
}

/**
 * Segmented control with a sliding physical pill indicator (HyperOS-style spring).
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  role = 'tablist',
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeBtn = btnRefs.current[value];
    if (!container || !activeBtn) return;

    const width = activeBtn.offsetWidth;
    const left = activeBtn.offsetLeft;
    if (width <= 0) {
      setThumb((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    setThumb((prev) => {
      if (prev.ready && prev.left === left && prev.width === width) {
        return prev;
      }
      return { left, width, ready: true };
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(container);
    Object.values(btnRefs.current).forEach((btn) => {
      if (btn) observer.observe(btn);
    });
    return () => observer.disconnect();
  }, [measure, options]);

  return (
    <div
      ref={containerRef}
      className={`segmented-control${thumb.ready ? ' segmented-control--animated' : ''}${
        className ? ` ${className}` : ''
      }`}
      role={role}
      aria-label={ariaLabel}
    >
      {thumb.ready && (
        <span
          className="segmented-thumb"
          aria-hidden="true"
          style={{
            width: `${thumb.width}px`,
            transform: `translate3d(${thumb.left}px, 0, 0)`,
          }}
        />
      )}
      {options.map((opt) => {
        const isActive = value === opt.value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[opt.value] = el;
            }}
            type="button"
            role={role === 'tablist' ? 'tab' : undefined}
            aria-selected={role === 'tablist' ? isActive : undefined}
            aria-pressed={role === 'group' ? isActive : undefined}
            className={`segmented-btn${isActive ? ' segmented-btn--active' : ''}${
              opt.hideBelowLg ? ' hide-below-lg' : ''
            }`}
            aria-label={opt.icon ? opt.label : undefined}
            title={opt.icon ? opt.label : undefined}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon ?? opt.label}
          </button>
        );
      })}
    </div>
  );
}
