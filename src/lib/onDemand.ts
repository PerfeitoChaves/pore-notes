import { useEffect, useState, type RefObject } from 'react';

/** Shared by everything in a list: tells each one when it comes near the screen, and when it leaves. */
const near = new WeakMap<Element, (isNear: boolean) => void>();
let watcher: IntersectionObserver | null = null;

export function watchNear(el: Element, onChange: (isNear: boolean) => void): () => void {
  watcher ??= new IntersectionObserver(
    (entries) => entries.forEach((entry) => near.get(entry.target)?.(entry.isIntersecting)),
    { rootMargin: '300px' },
  );
  near.set(el, onChange);
  watcher.observe(el);
  return () => {
    near.delete(el);
    watcher?.unobserve(el);
  };
}

interface Job {
  id: string;
}

interface ActiveRun {
  cancelled: boolean;
}

/**
 * Things that are slow to make and only worth it for what is on screen, a few
 * at a time. They live in memory only: a copy on disk would outlive the lock
 * of the page its file came from.
 */
export class OnDemand<J extends Job, Made> {
  private readonly made = new Map<string, Promise<void>>();
  private readonly ready = new Map<string, Made | null>();
  private readonly waiting: { job: J; done: () => void }[] = [];
  private readonly dropped = new Set<string>();
  private readonly active = new Map<string, ActiveRun>();
  private readonly make: (job: J, isCancelled: () => boolean) => Promise<Made | null>;
  private readonly atOnce: number;
  private readonly maxReady: number;
  private readonly yieldBetweenJobs: boolean;
  private readonly onEvict?: (id: string, value: Made) => void;
  private working = 0;
  private scheduled = false;

  constructor(
    make: (job: J, isCancelled: () => boolean) => Promise<Made | null>,
    atOnce: number,
    options?: {
      maxReady?: number;
      yieldBetweenJobs?: boolean;
      onEvict?: (id: string, value: Made) => void;
    },
  ) {
    this.make = make;
    this.atOnce = atOnce;
    this.maxReady = options?.maxReady ?? Infinity;
    this.yieldBetweenJobs = options?.yieldBetweenJobs ?? false;
    this.onEvict = options?.onEvict;
  }

  /** What was made; null when it could not be, undefined when it was not yet. */
  get(id: string): Made | null | undefined {
    if (!this.ready.has(id)) return undefined;
    const value = this.ready.get(id);
    // Touch for LRU ordering.
    this.ready.delete(id);
    this.ready.set(id, value ?? null);
    return value;
  }

  ask(job: J): Promise<void> {
    this.dropped.delete(job.id);
    let promise = this.made.get(job.id);
    if (!promise) {
      promise = new Promise((done) => this.waiting.push({ job, done }));
      this.made.set(job.id, promise);
      this.next();
    }
    return promise;
  }

  /** Takes back one nobody is waiting for any more, and cancels it if it is already running. */
  forget(id: string): void {
    const at = this.waiting.findIndex(({ job }) => job.id === id);
    if (at >= 0) {
      this.waiting.splice(at, 1);
      this.made.delete(id);
      return;
    }
    const run = this.active.get(id);
    if (run) {
      run.cancelled = true;
      this.made.delete(id);
    }
  }

  /** Drops cached entries (all, or only the given ids) and disposes any held resources. */
  evict(ids?: Set<string>): void {
    if (!ids) {
      for (const [id, val] of this.ready) {
        if (val !== null) this.onEvict?.(id, val);
      }
      this.ready.clear();
      for (const id of this.made.keys()) this.dropped.add(id);
      for (const [id, run] of this.active) {
        run.cancelled = true;
        this.dropped.add(id);
      }
      this.made.clear();
      this.waiting.length = 0;
      return;
    }
    for (const id of ids) {
      this.forget(id);
      if (this.active.has(id)) {
        this.dropped.add(id);
        this.made.delete(id);
      } else if (this.made.has(id)) {
        this.dropped.add(id);
        this.made.delete(id);
      }
      if (this.ready.has(id)) {
        const val = this.ready.get(id);
        this.ready.delete(id);
        if (val !== null && val !== undefined) this.onEvict?.(id, val);
      }
    }
  }

  private trim(): void {
    while (this.ready.size > this.maxReady) {
      const oldest = this.ready.entries().next().value as [string, Made | null] | undefined;
      if (!oldest) break;
      const [id, val] = oldest;
      this.ready.delete(id);
      this.made.delete(id);
      if (val !== null) this.onEvict?.(id, val);
    }
  }

  private scheduleNext(): void {
    if (!this.yieldBetweenJobs) {
      this.next();
      return;
    }
    if (this.scheduled || this.waiting.length === 0 || this.working >= this.atOnce) return;
    this.scheduled = true;
    const run = () => {
      this.scheduled = false;
      this.next();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(run, 16));
    } else {
      setTimeout(run, 16);
    }
  }

  private next(): void {
    // Last in, first out: after a long scroll, what is on screen comes first.
    while (this.working < this.atOnce && this.waiting.length > 0) {
      const { job, done } = this.waiting.pop()!;
      const run: ActiveRun = { cancelled: false };
      this.active.set(job.id, run);
      this.working += 1;
      const isCancelled = () => run.cancelled || this.dropped.has(job.id);
      this.make(job, isCancelled)
        .catch(() => null)
        .then((made) => {
          if (this.active.get(job.id) === run) {
            this.active.delete(job.id);
          }
          const wasDropped = this.dropped.delete(job.id);
          if (wasDropped || run.cancelled) {
            if (made !== null) this.onEvict?.(job.id, made);
          } else {
            this.ready.set(job.id, made);
            this.trim();
          }
          done();
          this.working -= 1;
          this.scheduleNext();
        });
    }
  }
}

/** Something made on demand, once its place on the page is near the screen. */
export function useOnDemand<J extends Job, Made>(
  ref: RefObject<Element | null>,
  store: OnDemand<J, Made>,
  job: J | null,
  delayMs = 0,
): Made | null | undefined {
  const [, setMade] = useState(0);
  const id = job?.id ?? '';
  const pending = job !== null && store.get(id) === undefined;

  useEffect(() => {
    const el = ref.current;
    if (!pending || !el || !job) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const request = () => {
      if (gone) return;
      void store.ask(job).then(() => !gone && setMade((n) => n + 1));
    };
    const stop = watchNear(el, (isNear) => {
      if (isNear) {
        if (delayMs > 0) {
          clearTimer();
          timer = setTimeout(() => {
            timer = null;
            request();
          }, delayMs);
        } else {
          request();
        }
      } else {
        clearTimer();
        store.forget(id);
      }
    });
    return () => {
      gone = true;
      clearTimer();
      stop();
      store.forget(id);
    };
    // The same id is the same thing to make.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delayMs, id, pending, ref, store]);

  return job ? store.get(id) : undefined;
}
