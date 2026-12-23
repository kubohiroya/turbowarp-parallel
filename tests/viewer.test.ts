import { it, expect } from 'vitest';
import { Metrics } from '../src/metrics.js';
import { timeline } from '../src/viewer.js';
it.each([4, 80])('replays %i bands in completion order without mutating the trace', (n) => {
  const metrics = new Metrics(1, 'a', 't', 'dynamic');
  for (let i = 1; i <= n; i++) {
    const task = {
      task: i,
      worker: (i % 4) + 1,
      start: ((i - 1) * 800) / n,
      end: (i * 800) / n,
      bytes: (800 * 800 * 4) / n,
    };
    for (const [kind, time] of [
      ['queued', 0],
      ['assigned', 1],
      ['started', 2],
      ['finished', 4],
      ['received', 5],
      ['drawn', 6 + n - i],
    ] as const)
      metrics.record({ ...task, kind, time });
  }
  const model = timeline(metrics);
  expect(model.frames[1]?.task).toBe(n);
  expect(model.frames.at(-1)).toEqual({ task: 1, bytes: 2560000, work: n * 2 });
  expect(model.order.get(1)).toBe(n);
  metrics.tasks.clear();
  expect(model.rows).toHaveLength(n);
});
it('separates a cancelled band from an outstanding one', () => {
  const m = new Metrics(1, 'a', 't', 'static');
  const task = { worker: 1, start: 0, end: 12, bytes: 48 };
  m.record({ ...task, task: 1, kind: 'queued', time: 0 });
  m.record({ ...task, task: 2, kind: 'queued', time: 0 });
  m.record({ ...task, task: 1, kind: 'cancelled', time: 1 });
  expect(timeline(m).frames).toEqual([
    { task: 0, work: 0, bytes: 0 },
    { task: 1, work: 0, bytes: 0 },
  ]);
});

it('reports discarded history and keeps the full prefix in the surviving frame', () => {
  const m = new Metrics(9, 'stage', 'script', 'dynamic');
  for (const task of [1, 2]) {
    const band = { task, worker: 1, start: task - 1, end: task, bytes: 4 };
    for (const kind of ['queued', 'received', 'drawn'] as const)
      m.record({ ...band, kind, time: task });
  }
  const replay = timeline(m, 1);
  expect(replay.dropped).toBe(1);
  expect(replay.ends.map(r => r.id)).toEqual([2]);
  expect(replay.frames[1]).toEqual({ task: 2, bytes: 8, work: 0 });
});
