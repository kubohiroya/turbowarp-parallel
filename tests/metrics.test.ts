import { describe, it, expect } from 'vitest';
import { Metrics, ratio, median } from '../src/metrics.js';
import { ParallelExtension } from '../src/extension.js';
import type { ScratchApi } from '../src/runtime-api.js';
describe('timing and job identity', () => {
  it('keeps logical order separate from timestamps without summing wall time', () => {
    const records: unknown[] = [];
    const m = new Metrics(3, 'actor', 't1', 'dynamic', {
      hasSubscribers: () => true,
      emit: (_, detail) => records.push(detail()),
    });
    const event = { worker: 1, task: 1, start: 0, end: 1, bytes: 16 };
    m.record({ ...event, kind: 'started', time: 4 });
    expect(m.duration('started', 'finished')).toBe('');
    m.record({ ...event, kind: 'finished', time: 14 });
    m.record({ ...event, kind: 'received', time: 15 });
    expect(m.duration('started', 'finished')).toBe(10);
    expect(records).toHaveLength(3);
    expect(m.bytes).toBe(16);
    expect(median([2, 4, 8, 10])).toBe(6);
    expect(ratio(60, 20, 4)).toBe(0.75);
    expect(ratio(60, 0, 4)).toBe('');
  });
  it('isolates clones and scripts and cancels on reset', async () => {
    const api = new ParallelExtension({} as ScratchApi);
    const a = { thread: {}, target: { id: 'a' } },
      b = { thread: {}, target: { id: 'b' } };
    const args = { SIZE: 12, FROM: 0, TO: -1, MODE: 'main', ITER: 32, COUNT: 2, ROWS: 3, SEND: 'copy' };
    api.submit(args, a);
    await api.waitAll({}, a);
    expect(api.metric({ ID: 'last', FIELD: 'match' }, a)).toBe('yes');
    expect(api.metric({ ID: 1, FIELD: 'state' }, b)).toBe('unknown job');
    api.submit({ ...args, MODE: 'yield' }, b);
    expect(api.last({}, a)).toBe(1);
    expect(api.last({}, b)).toBe(2);
    api.abort({ ID: 2 }, b);
    await api.waitAll({}, b);
    expect(api.metric({ ID: 2, FIELD: 'state' }, b)).toBe('cancelled');
    api.reset();
    expect(api.last({}, a)).toBe(0);
  });
});
