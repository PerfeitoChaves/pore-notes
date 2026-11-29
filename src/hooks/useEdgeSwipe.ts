import { useEffect } from 'react';

interface UseEdgeSwipeOptions {
  enabled: boolean;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
  onCloseSidebar: () => void;
}

/**
 * Enables HyperOS-style edge swipe gestures on touchscreens (< 768px)
 * to open/close the sidebar cleanly without interfering with vertical scrolling.
 */
export function useEdgeSwipe({
  enabled,
  sidebarOpen,
  onOpenSidebar,
  onCloseSidebar,
}: UseEdgeSwipeOptions): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let startX = 0;
    let startY = 0;
    let tracking: 'open' | 'close' | null = null;

    const handleTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= 768 || e.touches.length !== 1) {
        tracking = null;
        return;
      }
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;

      if (!sidebarOpen && startX <= 24) {
        tracking = 'open';
      } else if (sidebarOpen && startX <= 320) {
        tracking = 'close';
      } else {
        tracking = null;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!tracking || e.changedTouches.length === 0) return;
      const touch = e.changedTouches[0];
      const deltaX = touch.clientX - startX;
      const deltaY = Math.abs(touch.clientY - startY);

      if (tracking === 'open' && deltaX >= 56 && deltaY <= 44) {
        onOpenSidebar();
      } else if (tracking === 'close' && deltaX <= -64 && deltaY <= 48) {
        onCloseSidebar();
      }
      tracking = null;
    };

    const handleTouchCancel = () => {
      tracking = null;
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [enabled, sidebarOpen, onOpenSidebar, onCloseSidebar]);
}
