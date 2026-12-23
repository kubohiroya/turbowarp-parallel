import {afterEach, describe, expect, it, vi} from 'vitest';
import {expose, transfer} from 'comlink';
import {assemble, render, type Params} from '../src/kernel.js';
import {Pool, type Options, type PoolEvent} from '../src/pool.js';
import {Metrics} from '../src/metrics.js';
import {makeWorker} from '../src/make-worker.js';

vi.mock('../src/make-worker.js', () => ({makeWorker: vi.fn()}));

const p = {width: 13, height: 7, iterations: 32};
const options: Options = {mode: 'dynamic', rows: 2, workers: 3, transfer: true};
const sent: Uint8ClampedArray[] = [];
const stopped = vi.fn();

// A real structured-clone boundary and Comlink RPC, without a browser.
function worker(respond = true): Worker {
  const {port1, port2} = new MessageChannel();
  if (respond) expose({
    calculate(params: Params, start: number, end: number, move: boolean) {
      const started = performance.now();
      const rgba = render(params, start, end);
      sent.push(rgba);
      const result = {origin: performance.timeOrigin, started, finished: performance.now(), rgba};
      return move ? transfer(result, [rgba.buffer]) : result;
    }
  }, port2);
  return Object.assign(port1, {
    terminate() { stopped(); port1.close(); port2.close(); }
  }) as unknown as Worker;
}

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  sent.length = 0;
});

describe('pool scheduling', () => {
  it.each(['main', 'yield', 'dynamic', 'static'] as const)('assembles %s', async mode => {
    vi.mocked(makeWorker).mockImplementation(() => worker());
    const parts: {start: number; rgba: Uint8ClampedArray}[] = [];
    const events: PoolEvent[] = [];
    await new Pool().run(p, {...options, mode}, (start, rgba) => parts.push({start, rgba}), e => events.push(e));
    expect(assemble(p, parts)).toEqual(render(p));
    const count = {main: 1, yield: 7, dynamic: 4, static: 3}[mode];
    expect(parts).toHaveLength(count);
    for (let i = 1; i <= count; i++) {
      expect(events.filter(e => e.task === i).map(e => e.kind))
        .toEqual(['queued', 'assigned', 'started', 'finished', 'received', 'drawn']);
    }
    if (mode === 'dynamic' || mode === 'static') {
      expect(stopped).toHaveBeenCalledTimes(3);
      expect(sent.map(a => a.byteLength)).toEqual(Array(count).fill(0));
    }
  });

  it.each([false, true])('counts request arguments and delivered pixels once, transfer=%s', async move => {
    vi.mocked(makeWorker).mockImplementation(() => worker());
    const m = new Metrics(1, 'a', 'script', 'dynamic');
    await new Pool().run(p, {...options, transfer: move}, () => {}, event => m.record(event));
    let requests = 0;
    for (const [id, t] of m.tasks) {
      const start = (id - 1) * 2;
      const end = Math.min(start + 2, p.height);
      const size = Buffer.byteLength(JSON.stringify([p, start, end, move, false]));
      requests += size;
      expect(t.sentBytes).toBe(size);
      expect(t.receivedBytes).toBe((end - start) * p.width * 4);
    }
    expect(m.sentBytes).toBe(requests);
    expect(m.receivedBytes).toBe(p.width * p.height * 4);
  });

  it('copies a single explicit band; extra workers are not started', async () => {
    vi.mocked(makeWorker).mockImplementation(() => worker());
    const accept = vi.fn();
    await new Pool().run(p, {...options, transfer: false}, accept, () => {throw new Error('observer');}, [4, 5]);
    expect(accept).toHaveBeenCalledWith(4, render(p, 4, 5));
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(sent[0]?.byteLength).toBe(4 * p.width);
  });

  it('rejects an abandoned call and does not accept stale results after restarting', async () => {
    vi.mocked(makeWorker).mockImplementation(() => worker(false));
    const pool = new Pool();
    const stale = vi.fn();
    const first = pool.run(p, options, stale, vi.fn());
    await pool.run(p, {...options, mode: 'main'}, vi.fn(), vi.fn());
    await expect(first).rejects.toMatchObject({name: 'AbortError'});
    expect(stale).not.toHaveBeenCalled();
    expect(stopped).toHaveBeenCalledTimes(3);
  });

  it('times out, then rejects bad worker counts without dispatching', async () => {
    vi.useFakeTimers();
    vi.mocked(makeWorker).mockImplementation(() => worker(false));
    const pool = new Pool();
    const rejected = expect(pool.run(p, options, vi.fn(), vi.fn())).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(30001);
    await rejected;
    expect(stopped).toHaveBeenCalledTimes(3);
    await expect(pool.run(p, {...options, workers: 9}, vi.fn(), vi.fn())).rejects.toThrow(RangeError);
    expect(makeWorker).toHaveBeenCalledTimes(3);
  });

  it('cleans up other lanes on construction failure; successful retry draws only once', async () => {
    vi.mocked(makeWorker).mockImplementationOnce(() => worker(false))
      .mockImplementationOnce(() => {throw new Error('blocked');}).mockImplementation(() => worker());
    const pool = new Pool();
    const accept = vi.fn();
    await expect(pool.run(p, options, accept, vi.fn())).rejects.toThrow('blocked');
    await pool.run(p, options, accept, vi.fn(), [0, 1]);
    expect(accept).toHaveBeenCalledTimes(1);
    expect(stopped).toHaveBeenCalledTimes(3);
  });
});
