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

it('keeps a bounded result cache and never changes pixels for a throwing observer', async () => {
  const api = new ParallelExtension({} as ScratchApi);
  const u = { thread: {}, target: { id: 'Stage' } };
  const args = { SIZE: 12, FROM: 0, TO: -1, MODE: 'main', ITER: 32, COUNT: 1, ROWS: 3, SEND: 'copy' };
  api.submit(args, u);
  await api.waitAll({}, u);
  const first = api.pixel({ ID: 1, X: 1, Y: 0 }, u);
  api.connectTrace({
    hasSubscribers: () => true,
    emit: () => {
      throw Error('unmounted');
    },
  });
  for (let i = 0; i < 16; i++) {
    api.submit(args, u);
    await api.waitAll({}, u);
  }
  expect(api.metric({ ID: 1, FIELD: 'state' }, u)).toBe('unknown job');
  expect(api.pixel({ ID: 'last', X: 1, Y: 0 }, u)).toBe(first);
});

it('binds completion to the right target and event thread', async () => {
  const eventThread = {};
  const a = { thread: {}, target: { id: 'A' } };
  const calls: string[] = [];
  const api = new ParallelExtension({
    vm: {
      runtime: {
        startHats(name: string, _: object, target: object) {
          expect(target).toBe(a.target);
          calls.push(name);
          return name.endsWith('_completed') ? [eventThread] : [];
        },
      },
    },
  } as unknown as ScratchApi);
  api.submit({ SIZE: 10, FROM: 0, TO: -1, MODE: 'main', ITER: 8, COUNT: 1, ROWS: 3, SEND: 'copy' }, a);
  await api.waitAll({}, a);
  expect(calls).toEqual(['kubohiroyaparallel_completed', 'kubohiroyaparallel_idle', 'kubohiroyaparallel_allDone']);
  expect(api.eventJob({}, { thread: eventThread, target: a.target })).toBe(1);
  expect(api.eventJob({}, a)).toBe(0);
});

it('replays a v2 trace in delivery order including cancellation and startup failure', async () => {
  const {default: fixture} = await import('./fixtures/parallel-trace-v2.json');
  const {version, runId, targetId, threadId, name, op, mode, transport, diffVersion, columns, events} = fixture;
  const records: unknown[] = [];
  const sink: import('../src/metrics.js').TracePort = {
    hasSubscribers: source => source.targetId === targetId && source.name === name,
    emit: (header, detail) => records.push({version: 1, runId, sequence: records.length + 1, ...header, ...detail()}),
  };
  const jobs = [1, 2, 3].map(job => new Metrics(job, targetId, threadId, mode, sink));
  for (const row of events) {
    const values = Object.fromEntries(columns.map((k, i) => [k, row[i]]));
    const {job, sequence, ...event} = values;
    const m = jobs[Number(job) - 1]!;
    m.record({...event, transport} as import('../src/pool.js').PoolEvent);
    expect(records.at(-1)).toEqual({version, runId, sequence, targetId, threadId, name, op,
      diff: {version: diffVersion, job, mode, transport, ...event}});
  }
  expect(jobs.map(m => [m.sentBytes, m.receivedBytes])).toEqual([[108, 32], [54, 0], [0, 0]]);
  expect(jobs[0]!.duration('started', 'finished')).toBe(8);
  expect(jobs[0]!.duration('assigned', 'received')).toBe(14);
  expect(jobs[1]!.duration('started', 'finished')).toBe('');
  expect(jobs[2]!.duration('queued', 'assigned')).toBe('');
});
