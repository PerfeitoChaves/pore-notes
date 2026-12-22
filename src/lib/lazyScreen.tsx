import { lazy, useState, type ComponentType } from 'react';

/**
 * Like React.lazy, for screens and dialogs, but the code is fetched ahead of
 * time, once the app is idle. Two things made the first opening of anything
 * lag behind the tap: waiting for its code and, once React has shown a
 * placeholder, the 300 ms it keeps that placeholder up on purpose. A screen
 * whose code has already arrived renders at once, with no placeholder.
 */
type When =
  /** Likely to be the user's next tap. */
  | 'first'
  | 'idle'
  /** Big and rarely opened: only when asked for. */
  | 'on-demand';

const waiting: Record<'first' | 'idle', (() => Promise<unknown>)[]> = { first: [], idle: [] };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any component, whatever its props
export function lazyScreen<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
  when: When = 'idle',
): T {
  let ready: T | null = null;
  const fetch = () =>
    load().then((module) => {
      ready = module.default;
      return module;
    });
  const Fallback = lazy(fetch);
  if (when !== 'on-demand') waiting[when].push(fetch);
  function Screen(props: object) {
    // Chosen once per mount: swapping it later would throw the screen's state away.
    const [Component] = useState<ComponentType<object>>(
      () => (ready ?? Fallback) as unknown as ComponentType<object>,
    );
    return <Component {...props} />;
  }
  return Screen as unknown as T;
}

const whenIdle = (run: () => void): void => {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2000 });
  else window.setTimeout(run, 120);
};

let started = false;

/** Fetches the screens one at a time, each in its own idle moment. Call once the app is on screen. */
export function preloadScreens(): void {
  if (started) return;
  started = true;
  const queue = [...waiting.first, ...waiting.idle];
  const next = () => {
    const fetch = queue.shift();
    if (!fetch) return;
    // Offline or a failed chunk: the screen tries again when it is opened.
    void fetch().catch(() => undefined).then(() => whenIdle(next));
  };
  whenIdle(next);
}
