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
  private readonly maxReady: number;
  private readonly onEvict?: (id: string, value: Made) => void;
  private working = 0;

  constructor(
    private readonly make: (job: J) => Promise<Made | null>,
    private readonly atOnce: number,
    options?: { maxReady?: number; onEvict?: (id: string, value: Made) => void },
  ) {
    this.maxReady = options?.maxReady ?? Infinity;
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

  /** Takes back one nobody is waiting for any more, if it was not started. */
  forget(id: string): void {
    const at = this.waiting.findIndex(({ job }) => job.id === id);
    if (at < 0) return;
    this.waiting.splice(at, 1);
    this.made.delete(id);
  }

  /** Drops cached entries (all, or only the given ids) and disposes any held resources. */
  evict(ids?: Set<string>): void {
    if (!ids) {
      for (const [id, val] of this.ready) {
        if (val !== null) this.onEvict?.(id, val);
      }
      this.ready.clear();
      for (const id of this.made.keys()) this.dropped.add(id);
      this.made.clear();
      this.waiting.length = 0;
      return;
    }
    for (const id of ids) {
      this.forget(id);
      if (this.made.has(id)) {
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

  private next(): void {
    // Last in, first out: after a long scroll, what is on screen comes first.
    while (this.working < this.atOnce && this.waiting.length > 0) {
      const { job, done } = this.waiting.pop()!;
      this.working += 1;
      this.make(job)
        .catch(() => null)
        .then((made) => {
          if (this.dropped.delete(job.id)) {
            if (made !== null) this.onEvict?.(job.id, made);
          } else {
            this.ready.set(job.id, made);
            this.trim();
          }
          done();
          this.working -= 1;
          this.next();
        });
    }
  }
}

/** Something made on demand, once its place on the page is near the screen. */
export function useOnDemand<J extends Job, Made>(
  ref: RefObject<Element | null>,
  store: OnDemand<J, Made>,
  job: J | null,
): Made | null | undefined {
  const [, setMade] = useState(0);
  const id = job?.id ?? '';
  const pending = job !== null && store.get(id) === undefined;

  useEffect(() => {
    const el = ref.current;
    if (!pending || !el || !job) return;
    let gone = false;
    const stop = watchNear(el, (isNear) => {
      if (isNear) void store.ask(job).then(() => !gone && setMade((n) => n + 1));
      else store.forget(id);
    });
    return () => {
      gone = true;
      stop();
      store.forget(id);
    };
    // The same id is the same thing to make.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, pending, ref, store]);

  return job ? store.get(id) : undefined;
}
