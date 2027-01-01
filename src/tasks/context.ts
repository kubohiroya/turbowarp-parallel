import {messageOf, pack, TaskError, type RunRequest, type RunResponse, type TaskArrays, type TaskHost, type TaskShapes} from './protocol.js';

export interface TaskInput {
  data: unknown;
  arrays: TaskArrays;
  /** `[rows, columns]`, or `[height, width, 4]` for a picture. */
  shapes: TaskShapes;
}

export interface TaskOutput {
  data?: unknown;
  /** These arrays are moved to the main thread. Do not use them afterwards. */
  arrays?: TaskArrays;
  /** A lent array that comes back with the same length keeps its shape without this. */
  shapes?: TaskShapes;
}

export interface TaskContext {
  /**
   * Aborted on cancellation or timeout. A Worker can only notice it while the task awaits something;
   * a task that never does is ended together with its Worker.
   */
  readonly signal: AbortSignal;
  /** Can be called as often as you like, also from a synchronous loop: only some calls are sent. */
  progress(done: number, total: number): void;
  /** Sends and goes on at once, also from a synchronous loop. What is on its way is limited. */
  post(name: string, data?: unknown, arrays?: TaskArrays, shapes?: TaskShapes): void;
  /** Waits until the main thread has accepted it, so a slow receiver slows the task down. */
  emit(name: string, data?: unknown, arrays?: TaskArrays, shapes?: TaskShapes): Promise<void>;
  /** Waits for the answer of the main thread. */
  call(name: string, data?: unknown, arrays?: TaskArrays, shapes?: TaskShapes): Promise<unknown>;
}

export type Task = (input: TaskInput, context: TaskContext) => TaskOutput | void | Promise<TaskOutput | void>;
export type Tasks = Readonly<Record<string, Task>>;

export const PROGRESS_INTERVAL_MS = 50;
/** Posts that the main thread has not confirmed. A synchronous loop sees no confirmation before it ends. */
export const MAX_POSTS = 1024;
export const MAX_POST_BYTES = 64 * 1024 * 1024;

/**
 * Runs one task against a host. A Worker reaches its host through Comlink; on the main thread the host can be
 * a plain object, so the same task can be compared and tested without a Worker.
 */
export async function runTask(tasks: Tasks, {method, data, arrays, shapes = {}, lent}: Omit<RunRequest, 'protocol' | 'job'>,
  host: TaskHost, signal: AbortSignal, prepare: typeof pack = pack): Promise<RunResponse> {
  const borrowed = lent.map((name) => ({name, array: arrays[name]!, bytes: arrays[name]!.byteLength}));
  // The task may have sent a borrowed array elsewhere. Then it cannot be given back.
  const returned = (): TaskArrays => Object.fromEntries(
    borrowed.filter(({array, bytes}) => array.byteLength === bytes).map(({name, array}) => [name, array]));
  const sending = connect(host, signal, prepare);
  try {
    const task = Object.hasOwn(tasks, method) ? tasks[method] : undefined;
    if (!task) throw new Error(`There is no task ${method}.`);
    signal.throwIfAborted();
    const output = await task({data, arrays, shapes}, sending.context) ?? {};
    await sending.finish();
    return {ok: true, data: output.data, arrays: {...returned(), ...output.arrays}, shapes: output.shapes};
  } catch (error) {
    return {ok: false, message: messageOf(error), arrays: returned()};
  }
}

function connect(host: TaskHost, signal: AbortSignal, prepare: typeof pack) {
  const pending = new Set<Promise<void>>();
  let broken: {error: unknown} | undefined;
  let posts = 0, postBytes = 0;
  let sentAt = -Infinity;
  let held: [number, number] | undefined;

  /** Starts at once. Every message is waited for before the result is sent: ports keep no order among each other. */
  function send<T>(action: () => T): Promise<Awaited<T>> {
    const sent = new Promise<T>((resolve) => resolve(action())) as Promise<Awaited<T>>;
    const settled: Promise<void> = sent.then(() => undefined, () => undefined).then(() => { pending.delete(settled); });
    pending.add(settled);
    return sent;
  }
  /** The host never fails a message without an answer, so an error is about sending and must not get lost. */
  const oneWay = (action: () => unknown, done?: () => void) => {
    void send(action).catch((error: unknown) => { broken ??= {error}; }).then(done);
  };
  const sendProgress = (done: number, total: number) => {
    held = undefined;
    sentAt = performance.now();
    oneWay(() => host.progress(done, total));
  };

  const context: TaskContext = {
    signal,
    progress(done, total) {
      if (performance.now() - sentAt >= PROGRESS_INTERVAL_MS) sendProgress(done, total);
      else held = [done, total];
    },
    post(name, data, arrays, shapes) {
      const packed = prepare(arrays);
      if (posts >= MAX_POSTS || (posts > 0 && postBytes + packed.bytes > MAX_POST_BYTES)) {
        throw new TaskError('LIMIT', 'Too much was posted at once. Use emit, which waits.');
      }
      posts++;
      postBytes += packed.bytes;
      oneWay(() => host.post(name, data, packed.arrays, shapes), () => {
        posts--;
        postBytes -= packed.bytes;
      });
    },
    async emit(name, data, arrays, shapes) {
      signal.throwIfAborted();
      await unlessAborted(send(() => host.emit(name, data, prepare(arrays).arrays, shapes)), signal);
    },
    async call(name, data, arrays, shapes) {
      signal.throwIfAborted();
      return unlessAborted(send(() => host.call(name, data, prepare(arrays).arrays, shapes)), signal);
    }
  };
  return {
    context,
    async finish() {
      if (held) sendProgress(...held);
      while (pending.size) await unlessAborted(Promise.all(pending), signal);
      if (broken) throw broken.error;
    }
  };
}

async function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  let stop!: () => void;
  const aborted = new Promise<never>((_, reject) => { stop = () => reject(signal.reason); });
  signal.addEventListener('abort', stop, {once: true});
  if (signal.aborted) stop();
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}
