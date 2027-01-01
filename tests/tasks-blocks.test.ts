import {afterEach, expect, it, vi} from 'vitest';
import {TaskBlocks} from '../src/tasks/blocks.js';
import {WORKER_TASKS_PORT} from '../src/tasks/port.js';
import {BufferTable} from '../src/tasks/buffers.js';
import type {TaskHooks, TaskOutcome, TaskRequest, TaskUses} from '../src/tasks/runner.js';
import type {TaskNotice} from '../src/tasks/blocks.js';

const key = (name: string) => Symbol.for(`@kubohiroya/turbowarp-${name}/v1`);
const stats = {totalMs: 1, runMs: 1};

/** The blocks with a task that the test itself plays. */
function project(uses: TaskUses = {}, scope: Record<string, unknown> = {}) {
  const buffers = new BufferTable();
  const started: {request: TaskRequest; hooks: TaskHooks; end(outcome: TaskOutcome): void}[] = [];
  const submit = (request: TaskRequest, hooks: TaskHooks) => {
    let end!: (outcome: TaskOutcome) => void;
    const done = new Promise<TaskOutcome>((resolve) => { end = resolve; });
    const handle = {id: 1, state: 'running', done, cancel: vi.fn()};
    started.push({request, hooks, end});
    return handle;
  };
  const sendAndWait = vi.fn<(event: string, notice: TaskNotice) => Promise<{ok: true; value: null} | {ok: false; code: string}>>(
    async () => ({ok: true, value: null}));
  const contexts = new Map<object, {data: unknown}>();
  const call = vi.fn(async () => 'answer');
  const read = vi.fn((names: string[]) => Object.fromEntries(names.filter((name) => name in scope).map((name) => [name, scope[name]])));
  const runtime = {
    [WORKER_TASKS_PORT]: {buffers, submit, uses: (task: string) => task === 'a/b' ? uses : undefined, list: () => ['a/b']},
    [key('events/events')]: {
      forTarget: () => ({sendAndWait, receivers: (event: string) => event === 'e' ? {ok: true, value: []} : {ok: false, code: 'NOT_FOUND'}}),
      contextFor: (thread: object) => contexts.get(thread)
    },
    [key('named-values/scopes')]: {read},
    [key('named-functions/function-calls')]: {call, resolve: (callee: string) => callee === 'nobody' ? undefined : {}, adopt: () => ({$promise: 'p'})}
  };
  class Blocks extends TaskBlocks {
    public stop() { this.resetTasks(); }
  }
  const blocks = new Blocks({vm: {runtime}, Cast: {toString: String}, translate: (text: string) => text} as never);
  const util = {thread: {peekStack: () => 'block'}, target: {id: 'cat'}};
  const start = (given: {DATA?: unknown; EVENT?: string; TASK?: string} = {}) => {
    blocks.startTask({TASK: 'a/b', DATA: '{}', EVENT: 'e', ...given}, util);
    return started.at(-1)!;
  };
  return {blocks, util, start, started, buffers, sendAndWait, contexts, call, read, error: () => blocks.lastTaskError({}, util),
    notices: () => sendAndWait.mock.calls.map(([, notice]) => notice)};
}
const tick = () => new Promise((resolve) => setTimeout(resolve));
afterEach(() => vi.useRealTimers());

it('says why a task was not started, and does not name an older one', () => {
  const {blocks, util, start, error, started} = project();
  start();
  expect(blocks.lastTask({}, util)).toBe('t1');
  for (const [given, code] of [[{TASK: 'no/task'}, 'UNKNOWN_TASK'], [{DATA: '{'}, 'INVALID_INPUT'], [{EVENT: 'gone'}, 'INVALID_INPUT']] as const) {
    start(given);
    expect(error()).toMatch(new RegExp(`^${code}: `));
    expect(blocks.lastTask({}, util)).toBe('');
  }
  expect(started).toHaveLength(1);
});

it('asks the scopes only for what the task declares', async () => {
  const buffers = {$buffer: 'b1', mode: 'move'};
  const made = project({buffers: ['pixels'], functions: ['draw']}, {pixels: JSON.stringify(buffers), draw: {$function: 'f'}, secret: 'x'});
  const {hooks, request} = made.start();
  expect(made.read).toHaveBeenCalledExactlyOnceWith(['pixels', 'draw'], 'block', made.util.thread);
  expect(request.buffers).toEqual({pixels: {buffer: {$buffer: 'b1'}, mode: 'move'}});
  expect(await hooks.onCall!('draw', {n: 1}, {row: new Uint8Array([7])})).toBe('answer');
  expect(made.call).toHaveBeenCalledWith('{"$function":"f"}', {n: 1, row: {$buffer: 'b1'}}, 'cat');
  expect(made.buffers.count).toBe(0);
  await expect(hooks.onCall!('secret', {}, {})).rejects.toThrow('did not declare');
});

it.each([
  [{}, /NOT_FOUND: .*pixels, draw/], [{pixels: 'text', draw: 'f'}, /INVALID_INPUT: pixels/], [{pixels: '{"$buffer":"b1"}', draw: 'nobody'}, /NOT_FOUND: draw/]
])('does not start with a scope of %j', (scope, message) => {
  const {start, started, error} = project({buffers: ['pixels'], functions: ['draw']}, scope);
  start();
  expect(started).toHaveLength(0);
  expect(error()).toMatch(message);
});

it('sends one notice at a time, and only the newest progress', async () => {
  const {start, sendAndWait, notices, buffers} = project();
  const {hooks, end} = start();
  let received!: () => void;
  sendAndWait.mockImplementationOnce(() => new Promise((resolve) => { received = () => resolve({ok: true, value: null}); }));
  const band = hooks.onEmit!('band', {start: 0}, {rgba: new Uint8Array(4)});
  for (const done of [1, 2, 3]) hooks.onProgress!(done, 4);
  await tick();
  expect(notices()).toEqual([{kind: 'band', task: 't1', progress: 75, data: {start: 0}, arrays: {rgba: {$buffer: 'b1'}}, error: ''}]);
  expect(buffers.count).toBe(1);
  received();
  await band;
  expect(buffers.count).toBe(0);
  await tick();
  end({state: 'done', data: 5, buffers: {}, stats});
  await tick();
  expect(notices().slice(1).map(({kind, progress}) => [kind, progress])).toEqual([['progress', 75], ['done', 100]]);
});

it('tries again when the receivers are full, and keeps the names of its own notices', async () => {
  vi.useFakeTimers();
  const {start, sendAndWait, notices} = project();
  const {hooks, end} = start();
  await expect(hooks.onEmit!('done', {}, {})).rejects.toThrow('cannot use the name');
  sendAndWait.mockResolvedValueOnce({ok: false, code: 'FULL'});
  end({state: 'done', data: 1, buffers: {}, stats});
  await vi.advanceTimersByTimeAsync(60);
  expect(notices().map(({kind}) => kind)).toEqual(['done', 'done']);
});

it('is silent after the project stopped', async () => {
  const {blocks, util, start, sendAndWait, error} = project();
  const {end} = start();
  const id = blocks.lastTask({}, util);
  blocks.stop();
  end({state: 'failed', error: new Error() as never, stats});
  await tick();
  expect(sendAndWait).not.toHaveBeenCalled();
  expect(blocks.taskInfo({TASK: id, INFO: 'state'}, util)).toBe('');
  expect(error()).toMatch(/^NOT_FOUND/);
});

it('knows its own notices from other events', async () => {
  const {blocks, util, start, notices, contexts, error} = project();
  const {hooks} = start();
  await hooks.onEmit!('band', {start: 3, size: {w: 2}}, {});
  contexts.set(util.thread, {data: notices()[0]});
  expect(['start', 'size', 'toString', ''].map((NAME) => blocks.noticeData({NAME}, util))).toEqual([3, '{"w":2}', '', '{"start":3,"size":{"w":2}}']);
  expect(blocks.waitTask({TASK: 't1'}, util)).toBeUndefined();
  expect(error()).toMatch(/waits for this script/);
  contexts.set(util.thread, {data: {kind: 'band', task: 't1'}});
  expect(blocks.notice({INFO: 'kind'}, util)).toBe('');
  expect(error()).toMatch(/^NOT_FOUND/);
});

it('makes, reads and copies arrays', () => {
  const {blocks, util, buffers, error} = project();
  const ARRAY = blocks.makeArray({NUMBERS: '[1,"2",300]', TYPE: 'color'}, util);
  expect(ARRAY).toBe('{"$buffer":"b1"}');
  expect([0, 1, 2].map((INDEX) => blocks.arrayItem({ARRAY, INDEX}, util))).toEqual([1, 2, 255]);
  expect(blocks.arrayLength({ARRAY}, util)).toBe(3);
  const copy = blocks.copyArray({ARRAY}, util);
  buffers.lend({$buffer: 'b1'});
  expect(blocks.arrayItem({ARRAY, INDEX: 0}, util)).toBe('');
  expect(error()).toMatch(/^LENT/);
  blocks.deleteArray({ARRAY: copy}, util);
  expect(blocks.arrayLength({ARRAY: copy}, util)).toBe('');
  for (const wrong of [{NUMBERS: '[1,"x"]', TYPE: 'f64'}, {NUMBERS: '5', TYPE: 'f64'}, {NUMBERS: '[1]', TYPE: 'constructor'}]) {
    expect(blocks.makeArray(wrong, util)).toBe('');
    expect(error()).toMatch(/^INVALID_INPUT/);
  }
});
