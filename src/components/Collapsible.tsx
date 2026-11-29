import type { ReactNode } from 'react';

interface CollapsibleProps {
  open: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Smooth GPU-friendly height & opacity accordion using CSS Grid `0fr -> 1fr`.
 * Collapsed contents remain hidden from keyboard tab navigation.
 */
export function Collapsible({ open, children, className = '' }: CollapsibleProps) {
  return (
    <div
      className={`pore-collapsible${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
      aria-hidden={!open}
    >
      <div className="pore-collapsible-inner">{children}</div>
    </div>
  );
}
