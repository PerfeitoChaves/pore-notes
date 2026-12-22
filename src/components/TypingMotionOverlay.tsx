import { useEffect, useRef, useState } from 'react';
import { startTypingMotion } from '../lib/motion/typing';

import type { MotionLevel, ThemeMode, TypingAnimationStyle } from '../types/note';

interface TypingMotionOverlayProps {
  enabled: boolean;
  styleMode?: TypingAnimationStyle;
  theme?: ThemeMode;
  motionLevel?: MotionLevel;
}

const REDUCED = '(prefers-reduced-motion: reduce)';

/**
 * Turns the typing motion on and off with the settings, and gives it a place
 * above the app to draw over plain fields. Everything else is in lib/motion/typing.
 */
export function TypingMotionOverlay({
  enabled,
  styleMode = 'comet',
  theme,
  motionLevel = 'fluid',
}: TypingMotionOverlayProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia?.(REDUCED).matches ?? false);

  useEffect(() => {
    const query = window.matchMedia?.(REDUCED);
    if (!query) return;
    const onChange = () => setReducedMotion(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const active = enabled && !reducedMotion && motionLevel !== 'minimal' && motionLevel !== 'calm';

  useEffect(() => {
    if (!active || !hostRef.current) return;
    return startTypingMotion({ fieldHost: hostRef.current, letters: styleMode === 'comet' });
  }, [active, styleMode]);

  if (!active) return null;
  return <div ref={hostRef} className="pore-typing-overlay" data-page-theme={theme} aria-hidden="true" />;
}
