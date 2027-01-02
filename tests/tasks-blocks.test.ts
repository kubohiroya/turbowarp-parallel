import {afterEach, expect, it, vi} from 'vitest';
import {TaskBlocks} from '../src/tasks/blocks.js';
import {WORKER_TASKS_PORT} from '../src/tasks/port.js';
import type {TaskHooks, TaskOutcome, TaskRequest, TaskUses} from '../src/tasks/runner.js';
import type {TaskNotice} from '../src/tasks/blocks.js';
import {arraysOf} from './fixtures/arrays.js';

const key = (name: string) => Symbol.for(`@kubohiroya/turbowarp-${name}/v1`);
const stats = {totalMs: 1, runMs: 1};

/** The blocks with a task that the test itself plays. */
function project(uses: TaskUses = {}, scope: Record<string, unknown> = {}) {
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
  const call = vi.fn<(callee: string, args: unknown, targetId: string) => Promise<unknown>>(async () => 'answer');
  const read = vi.fn((names: string[]) => Object.fromEntries(names.filter((name) => name in scope).map((name) => [name, scope[name]])));
  const runtime = {
    [WORKER_TASKS_PORT]: {submit, uses: (task: string) => task === 'a/b' ? uses : undefined, list: () => ['a/b']},
    [key('events/events')]: {
      forTarget: () => ({sendAndWait, receivers: (event: string) => event === 'e' ? {ok: true, value: []} : {ok: false, code: 'NOT_FOUND'}}),
      contextFor: (thread: object) => contexts.get(thread)
    },
    [key('named-values/scopes')]: {read},
    [key('named-functions/function-calls')]: {call, resolve: (callee: string) => callee === 'nobody' ? undefined : {}, adopt: () => ({$promise: 'p'})}
  };
  const arrays = arraysOf(runtime);
  class Blocks extends TaskBlocks {
    public stop() { this.resetTasks(); }
  }
  const blocks = new Blocks({vm: {runtime}, Cast: {toString: String}, translate: (text: string) => text} as never);
  const util = {thread: {peekStack: () => 'block'}, target: {id: 'cat'}};
  const start = (given: {DATA?: unknown; EVENT?: string; TASK?: string} = {}) => {
    blocks.startTask({TASK: 'a/b', DATA: '{}', EVENT: 'e', ...given}, util);
    return started.at(-1)!;
  };
  return {runtime, blocks, util, start, started, arrays, sendAndWait, contexts, call, read, error: () => blocks.lastTaskError({}, util),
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
  const given = {$array: 'a1', mode: 'move'};
  const made = project({buffers: ['pixels'], functions: ['draw']}, {pixels: JSON.stringify(given), draw: {$function: 'f'}, secret: 'x'});
  const {hooks, request} = made.start();
  expect(made.read).toHaveBeenCalledExactlyOnceWith(['pixels', 'draw'], 'block', made.util.thread);
  expect(request.buffers).toEqual({pixels: {buffer: {$array: 'a1'}, mode: 'move'}});
  made.call.mockImplementationOnce(async (_, args) => String(made.arrays.read((args as {row: {$array: string}}).row).shape));
  expect(await hooks.onCall!('draw', {n: 1}, {row: new Uint8Array(4)}, {row: [1, 1, 4]})).toBe('1,1,4');
  expect(made.call).toHaveBeenCalledWith('{"$function":"f"}', {n: 1, row: {$array: expect.any(String)}}, 'cat');
  expect(made.arrays.count).toBe(0);
  await expect(hooks.onCall!('secret', {}, {}, {})).rejects.toThrow('did not declare');
});

it('calls functions of Named Functions 0.30.0 or newer, which has callResult in place of call', async () => {
  const made = project({functions: ['draw']}, {draw: {$function: 'f'}});
  const {hooks} = made.start();
  const calls = made.runtime[key('named-functions/function-calls')] as object;
  const callResult = vi.fn<(callee: string, args: unknown, targetId: string) => Promise<object>>(async () => ({ok: true, value: 'new'}));
  Object.assign(calls, {call: undefined, callResult});
  expect(await hooks.onCall!('draw', {n: 1}, {}, {})).toBe('new');
  expect(callResult).toHaveBeenCalledExactlyOnceWith('{"$function":"f"}', {n: 1}, 'cat');

  callResult.mockResolvedValueOnce({ok: false, code: 'CALL_FAILED', message: 'A block failed.'});
  await expect(hooks.onCall!('draw', {}, {row: new Uint8Array(4)}, {})).rejects.toThrow('A block failed.');
  expect(made.arrays.count).toBe(0);

  Object.assign(calls, {callResult: undefined});
  await expect(hooks.onCall!('draw', {}, {}, {})).rejects.toThrow('offers no way to call');
});

it.each([
  [{}, /NOT_FOUND: .*pixels, draw/], [{pixels: 'text', draw: 'f'}, /INVALID_INPUT: pixels/], [{pixels: '{"$array":"a1"}', draw: 'nobody'}, /NOT_FOUND: draw/]
])('does not start with a scope of %j', (scope, message) => {
  const {start, started, error} = project({buffers: ['pixels'], functions: ['draw']}, scope);
  start();
  expect(started).toHaveLength(0);
  expect(error()).toMatch(message);
});

it('sends one notice at a time, and only the newest progress', async () => {
  const {start, sendAndWait, notices, arrays} = project();
  const {hooks, end} = start();
  let received!: () => void;
  sendAndWait.mockImplementationOnce(() => new Promise((resolve) => { received = () => resolve({ok: true, value: null}); }));
  const band = hooks.onEmit!('band', {start: 0}, {rgba: new Uint8Array(4)}, {rgba: [1, 1, 4]});
  for (const done of [1, 2, 3]) hooks.onProgress!(done, 4);
  await tick();
  expect(notices()).toEqual([{kind: 'band', task: 't1', progress: 75, data: {start: 0}, arrays: {rgba: {$array: expect.any(String)}}, error: ''}]);
  expect(arrays.info(notices()[0]!.arrays.rgba!)?.shape).toEqual([1, 1, 4]);
  expect(arrays.count).toBe(1);
  received();
  await band;
  expect(arrays.count).toBe(0);
  await tick();
  end({state: 'done', data: 5, buffers: {}, stats});
  await tick();
  expect(notices().slice(1).map(({kind, progress}) => [kind, progress])).toEqual([['progress', 75], ['done', 100]]);
});

it('tries again when the receivers are full, and keeps the names of its own notices', async () => {
  vi.useFakeTimers();
  const {start, sendAndWait, notices} = project();
  const {hooks, end} = start();
  await expect(hooks.onEmit!('done', {}, {}, {})).rejects.toThrow('cannot use the name');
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
  await hooks.onEmit!('band', {start: 3, size: {w: 2}}, {}, {});
  contexts.set(util.thread, {data: notices()[0]});
  expect(['start', 'size', 'toString', ''].map((NAME) => blocks.noticeData({NAME}, util))).toEqual([3, '{"w":2}', '', '{"start":3,"size":{"w":2}}']);
  expect(blocks.waitTask({TASK: 't1'}, util)).toBeUndefined();
  expect(error()).toMatch(/waits for this script/);
  contexts.set(util.thread, {data: {kind: 'band', task: 't1'}});
  expect(blocks.notice({INFO: 'kind'}, util)).toBe('');
  expect(error()).toMatch(/^NOT_FOUND/);
});

it('marks how an array is passed, and leaves errors to the block that starts the task', () => {
  const {blocks, util, arrays, error} = project();
  const ref = arrays.adopt(new Uint8Array(1));
  const ARRAY = JSON.stringify(ref);
  const marked = [{...ref, mode: 'lend'}, {...ref, mode: 'move'}];
  const pass = () => ['lend', 'move'].map((MODE) => JSON.parse(blocks.passArray({ARRAY, MODE}) as string) as unknown);
  expect(pass()).toEqual(marked);
  blocks.taskInfo({INFO: 'state', TASK: 'none'}, util);
  const before = error();
  expect(before).toMatch(/^NOT_FOUND/);
  arrays.lend(ref);
  expect([pass(), blocks.passArray({ARRAY: '[1]', MODE: 'lend'}), error()]).toEqual([marked, '[1]', before]);
});

it('sends no notice without an event', () => {
  const {start, started, notices} = project();
  for (const EVENT of ['none', '']) start({EVENT});
  expect(started).toHaveLength(2);
  for (const {hooks} of started) hooks.onProgress?.(1, 2);
  expect(notices()).toEqual([]);
});

it('leaves an error to the try of Named Functions', () => {
  const {runtime, blocks, util, start, error} = project();
  Object.assign(runtime, {[Symbol.for('@kubohiroya/turbowarp-named-functions/errors/v1')]: {catches: (thread: object) => thread === util.thread}});
  expect(() => start({DATA: '{'})).toThrow(expect.objectContaining({code: 'INVALID_INPUT'}));
  expect(() => blocks.cancelTask({TASK: 99}, util)).toThrow(expect.objectContaining({code: 'NOT_FOUND'}));
  expect(error()).toBe('');
});
