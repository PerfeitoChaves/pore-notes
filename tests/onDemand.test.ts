import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OnDemand } from '../src/lib/onDemand.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('OnDemand', () => {
  it('cancels an in-flight job on forget() and discards its result via onEvict without caching', async () => {
    const gate = deferred<string>();
    const evicted: Array<[string, string]> = [];
    let cancelledFlag = false;

    const store = new OnDemand<{ id: string }, string>(
      async (_job, isCancelled) => {
        const result = await gate.promise;
        cancelledFlag = isCancelled();
        return result;
      },
      1,
      {
        maxReady: 10,
        onEvict: (id, value) => evicted.push([id, value]),
      },
    );

    const pending = store.ask({ id: 'pdf-1' });
    store.forget('pdf-1');
    gate.resolve('blob:stale');
    await pending;

    assert.equal(cancelledFlag, true);
    assert.equal(store.get('pdf-1'), undefined);
    assert.deepEqual(evicted, [['pdf-1', 'blob:stale']]);
  });

  it('enforces LRU maxReady eviction ordering', async () => {
    const evicted: string[] = [];
    const store = new OnDemand<{ id: string }, string>(
      async (job) => `val:${job.id}`,
      2,
      {
        maxReady: 2,
        onEvict: (id) => evicted.push(id),
      },
    );

    await store.ask({ id: 'a' });
    await store.ask({ id: 'b' });
    // Touch 'a' so 'b' becomes least-recently used
    assert.equal(store.get('a'), 'val:a');
    await store.ask({ id: 'c' });

    assert.deepEqual(evicted, ['b']);
    assert.equal(store.get('b'), undefined);
    assert.equal(store.get('a'), 'val:a');
    assert.equal(store.get('c'), 'val:c');
  });

  it('yields between queued jobs when yieldBetweenJobs is true and runs LIFO', async () => {
    const order: string[] = [];
    const started = deferred<void>();
    const firstGate = deferred<string>();

    const store = new OnDemand<{ id: string }, string>(
      async (job) => {
        order.push(`start:${job.id}`);
        if (job.id === 'a') {
          started.resolve();
          return firstGate.promise;
        }
        return `ok:${job.id}`;
      },
      1,
      { yieldBetweenJobs: true },
    );

    const pA = store.ask({ id: 'a' });
    await started.promise;
    const pB = store.ask({ id: 'b' });
    const pC = store.ask({ id: 'c' });

    firstGate.resolve('ok:a');
    await pA;
    // Immediately after first job finishes, next job must not have started synchronously yet.
    assert.deepEqual(order, ['start:a']);

    await Promise.all([pB, pC]);
    assert.deepEqual(order, ['start:a', 'start:c', 'start:b']);
  });
});
