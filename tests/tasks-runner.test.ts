import {nodeless} from './fixtures/local-worker.js';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {BufferTable} from '../src/tasks/buffers.js';
import type {Tasks} from '../src/tasks/context.js';
import {TaskRunner, type TaskOutcome, type TaskRunnerOptions} from '../src/tasks/runner.js';

const runners: TaskRunner[] = [];
/** Tasks run in this thread behind real MessagePorts, so transfers are real and the order is under control. */
function setup(tasks: Tasks, options: Partial<TaskRunnerOptions> = {}) {
  const workers: ReturnType<typeof nodeless>[] = [];
  const runner = new TaskRunner({
    workers: 1, graceMs: 20, createWorker: () => {
      const worker = nodeless(tasks);
      workers.push(worker);
      return worker as unknown as Worker;
    }, ...options
  });
  runners.push(runner);
  runner.register({id: 'm', source: 'x', methods: Object.keys(tasks)});
  return {runner, workers, buffers: runner.buffers};
}
const never = () => new Promise<never>(() => undefined);
const codeOf = (outcome: TaskOutcome) => 'error' in outcome ? outcome.error.code : outcome.state;
const thrown = (action: () => unknown) => {
  try {
    action();
  } catch (error) {
    return (error as {code?: string}).code;
  }
  return undefined;
};

afterEach(() => {
  for (const runner of runners.splice(0)) runner.reset();
  vi.restoreAllMocks();
});

describe('TaskRunner', () => {
  it('passes buffers by copy, move and loan', async () => {
    const {runner, buffers} = setup({
      add({arrays}) {
        for (const array of Object.values(arrays)) (array as Uint8Array)[0]! += 10;
        return {data: 'ok', arrays: {copied: arrays.copied!, sum: new Float64Array([1.5])}};
      }
    });
    const [copied, moved, lent] = [1, 2, 3].map((value) => buffers.adopt(new Uint8Array([value]), 'me'));
    const handle = runner.submit({task: 'm/add', owner: 'me', buffers: {
      copied: {buffer: copied!}, moved: {buffer: moved!, mode: 'move'}, lent: {buffer: lent!, mode: 'lend'}
    }});
    expect(buffers.info(lent!)?.state).toBe('lent');
    const outcome = await handle.done;
    if (outcome.state !== 'done') throw outcome.error;
    expect(outcome.data).toBe('ok');
    expect([...buffers.read(copied!)]).toEqual([1]);
    expect(buffers.info(moved!)?.state).toBe('moved');
    // The task did not mention it: a loan always comes back, under the same reference.
    expect([...buffers.read(lent!)]).toEqual([13]);
    expect(outcome.buffers.lent).toEqual(lent);
    expect([...buffers.read(outcome.buffers.copied!)]).toEqual([11]);
    expect([...buffers.read(outcome.buffers.sum!)]).toEqual([1.5]);
  });

  it('refuses a request without touching its buffers', () => {
    const {runner, buffers} = setup({run: never}, {maxQueued: 1});
    const buffer = buffers.adopt(new Uint8Array(1));
    const gone = {$buffer: 'gone'};
    const lend = {buffer, mode: 'lend' as const};
    expect(thrown(() => runner.submit({task: 'm/other', buffers: {lend}}))).toBe('UNKNOWN_TASK');
    expect(thrown(() => runner.submit({task: 'm/run', buffers: {lend, gone: {buffer: gone}}}))).toBe('NOT_FOUND');
    expect(thrown(() => runner.submit({task: 'm/run', buffers: {lend, twice: {buffer}}}))).toBe('INVALID_INPUT');
    runner.submit({task: 'm/run'});
    runner.submit({task: 'm/run'});
    expect(thrown(() => runner.submit({task: 'm/run', buffers: {lend}}))).toBe('QUEUE_FULL');
    expect(buffers.info(buffer)?.state).toBe('ready');
  });

  it('delivers every message before the result and the latest progress of a tight loop', async () => {
    const {runner} = setup({
      loop(_, context) {
        for (let done = 1; done <= 1000; done++) context.progress(done, 1000);
        for (let part = 0; part < 3; part++) context.post('part', part, {row: new Uint8Array([part])});
        return {data: 'end'};
      }
    });
    const log: unknown[] = [], progress: number[] = [];
    const {done} = runner.submit({task: 'm/loop'}, {
      onProgress: (value) => progress.push(value),
      onPost: (name, data, {row}) => log.push([name, data, row![0]])
    });
    log.push((await done).state);
    expect(log).toEqual([['part', 0, 0], ['part', 1, 1], ['part', 2, 2], 'done']);
    expect(progress.at(-1)).toBe(1000);
    expect(progress.length).toBeLessThan(50);
  });

  it('holds a task back until emit is accepted, and answers calls', async () => {
    const order: string[] = [];
    const {runner} = setup({
      async run(_, context) {
        await context.emit('a');
        order.push('after emit');
        return {data: await context.call('twice', 21)};
      }
    });
    let accept!: () => void;
    const arrived = new Promise<void>((resolve) => {
      const {done} = runner.submit({task: 'm/run'}, {
        onEmit: () => new Promise<void>((next) => { accept = next; resolve(); }),
        onCall: (_, data) => 2 * (data as number)
      });
      void done.then((outcome) => order.push(`result ${(outcome as {data: unknown}).data}`));
    });
    await arrived;
    order.push('accepting');
    accept();
    await vi.waitFor(() => expect(order).toEqual(['accepting', 'after emit', 'result 42']));
  });

  it('fails a task whose message cannot be sent, and one that posts without end', async () => {
    const {runner} = setup({
      bad(_, context) { context.post('x', () => undefined); },
      flood(_, context) { for (;;) context.post('x'); }
    });
    expect(codeOf(await runner.submit({task: 'm/bad'}).done)).toBe('TASK_FAILED');
    expect(codeOf(await runner.submit({task: 'm/flood'}).done)).toBe('TASK_FAILED');
  });

  it('keeps going when a hook throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const {runner} = setup({run(_, context) { context.post('x'); }});
    expect((await runner.submit({task: 'm/run'}, {onPost() { throw new Error('mine'); }}).done).state).toBe('done');
    expect(console.error).toHaveBeenCalledOnce();
  });

  it('gets a loan back from a task that fails or stops when asked', async () => {
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    const {runner, buffers} = setup({
      fail() { throw new Error('broken'); },
      async polite(_, context) { started(); await context.emit('stuck'); }
    });
    const buffer = buffers.adopt(new Uint8Array([7]));
    const lent = {buffers: {it: {buffer, mode: 'lend' as const}}};
    const failed = await runner.submit({task: 'm/fail', ...lent}).done;
    expect(failed).toMatchObject({state: 'failed', error: {code: 'TASK_FAILED', message: 'broken'}});
    expect([...buffers.read(buffer)]).toEqual([7]);
    const handle = runner.submit({task: 'm/polite', ...lent}, {onEmit: never});
    await running;
    handle.cancel();
    expect((await handle.done).state).toBe('cancelled');
    expect([...buffers.read(buffer)]).toEqual([7]);
  });

  it('ends the Worker of a task that does not stop, then runs the next one', async () => {
    const {runner, workers, buffers} = setup({deaf: never, next: () => ({data: 1})});
    const buffer = buffers.adopt(new Uint8Array(1));
    const deaf = runner.submit({task: 'm/deaf', timeoutMs: 10, buffers: {it: {buffer, mode: 'lend'}}});
    const next = runner.submit({task: 'm/next'});
    expect(codeOf(await deaf.done)).toBe('TIMEOUT');
    expect(buffers.info(buffer)?.state).toBe('lost');
    expect((await next.done).state).toBe('done');
    expect(workers.map(({ended}) => ended)).toEqual([true, false]);
  });

  it('gives a loan back when the task never started', async () => {
    const {runner, buffers} = setup({run: never});
    runner.submit({task: 'm/run'});
    const buffer = buffers.adopt(new Uint8Array([5]));
    const waiting = runner.submit({task: 'm/run', buffers: {it: {buffer, mode: 'lend'}}});
    waiting.cancel();
    expect(waiting.state).toBe('cancelled');
    expect([...buffers.read(buffer)]).toEqual([5]);
  });

  it('stops everything at once on reset and calls no hook afterwards', async () => {
    const onPost = vi.fn();
    let post!: () => void;
    const started = new Promise<void>((resolve) => { post = resolve; });
    const {runner, workers, buffers} = setup({
      async run(_, context) { post(); context.post('late'); await never(); }
    });
    buffers.adopt(new Uint8Array(1));
    const handles = [runner.submit({task: 'm/run'}, {onPost}), runner.submit({task: 'm/run'}, {onPost})];
    await started;
    runner.reset();
    expect(handles.map(({state}) => state)).toEqual(['cancelled', 'cancelled']);
    expect([runner.liveWorkers, buffers.count, workers.length, workers[0]!.ended]).toEqual([0, 0, 1, true]);
    await Promise.all(handles.map(({done}) => done));
    await new Promise((resolve) => setTimeout(resolve));
    expect(onPost).not.toHaveBeenCalled();
  });

  it('ends only the tasks of a removed owner', async () => {
    const {runner, buffers} = setup({run: never, next: () => ({})});
    const mine = runner.submit({task: 'm/run', owner: 'a'});
    const other = runner.submit({task: 'm/next', owner: 'b'});
    const kept = buffers.adopt(new Uint8Array(1), 'b');
    buffers.adopt(new Uint8Array(1), 'a');
    runner.releaseOwner('a');
    expect(mine.state).toBe('cancelled');
    expect((await other.done).state).toBe('done');
    expect([buffers.count, buffers.info(kept)?.state]).toEqual([1, 'ready']);
  });

  it('reports a Worker that cannot start and one that stops', async () => {
    const refusing = setup({run: never}, {createWorker() { throw new Error('policy'); }});
    expect(codeOf(await refusing.runner.submit({task: 'm/run'}).done)).toBe('UNAVAILABLE');
    const {runner, workers} = setup({run: never, next: () => ({})});
    await runner.submit({task: 'm/next'}).done;
    const handle = runner.submit({task: 'm/run'});
    workers[0]!.dispatchEvent(new Event('error'));
    expect(codeOf(await handle.done)).toBe('WORKER_LOST');
  });

  it('uses a Worker again, and replaces one of another module', async () => {
    const {runner, workers} = setup({next: () => ({})});
    runner.register({id: 'n', source: 'y', methods: ['next']});
    for (const task of ['m/next', 'm/next', 'n/next']) expect((await runner.submit({task}).done).state).toBe('done');
    expect(workers.map(({ended}) => ended)).toEqual([true, false]);
  });

  it('accepts the same module twice but no other with its id', () => {
    const {runner} = setup({next: () => ({})});
    runner.register({id: 'm', source: 'x', methods: ['next']});
    expect(thrown(() => runner.register({id: 'm', source: 'z', methods: ['next']}))).toBe('DUPLICATE');
  });

  it('fails a task whose results do not fit and keeps none of them', async () => {
    const buffers = new BufferTable(10);
    const {runner} = setup({run: () => ({arrays: {a: new Uint8Array(8), b: new Uint8Array(8)}})}, {buffers});
    expect(codeOf(await runner.submit({task: 'm/run'}).done)).toBe('LIMIT');
    expect(buffers.bytes).toBe(0);
  });
});
