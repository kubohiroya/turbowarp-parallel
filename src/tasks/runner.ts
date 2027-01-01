import {expose, releaseProxy, transfer, wrap, type Remote} from 'comlink';
import {installArrays, type ArrayRef, type ArraysPort, type Loan} from '@kubohiroya/turbowarp-arrays/port';
import {
  codeOf, messageOf, pack, TASK_PROTOCOL, TaskError, type RunResponse, type TaskArray, type TaskArrays, type TaskErrorCode, type TaskHost,
  type TaskShapes, type TaskWorkerApi
} from './protocol.js';

/** Names that a task takes from the blocks of a project. */
export interface TaskUses {
  /** Arrays that it needs in `input.arrays`. */
  buffers?: readonly string[];
  /** Functions that it can ask for with `context.call`. */
  functions?: readonly string[];
}

export interface WorkerModule {
  /** Tasks are called `id/method`. */
  id: string;
  /** A classic script without imports that calls `exposeTasks`. */
  source: string;
  methods: readonly string[];
  /** For the blocks, by method. They give a task the scope variables with these names, and nothing else. */
  uses?: Readonly<Record<string, TaskUses>>;
}

/**
 * `copy` leaves the array as it is. `move` uses it up. `lend` takes it away until the task has ended;
 * it is lost if the Worker has to be ended by force.
 */
export type PassMode = 'copy' | 'move' | 'lend';
export interface BufferInput {buffer: ArrayRef; mode?: PassMode}

export interface TaskRequest {
  task: string;
  /** Anything that can be cloned. */
  data?: unknown;
  buffers?: Readonly<Record<string, BufferInput>>;
  /** Owns the results. Usually the ID of a sprite or clone. */
  owner?: string;
  /** From when a Worker takes the task. 0 is no limit. Default 30 seconds. */
  timeoutMs?: number;
}

/** None of them is called after the task has ended or was cancelled. The arrays belong to the receiver. */
export interface TaskHooks {
  onProgress?(done: number, total: number): void;
  /** A post counts as on its way until this has settled. The task does not wait for it. */
  onPost?(name: string, data: unknown, arrays: TaskArrays, shapes: TaskShapes): unknown;
  /** The task goes on when this has settled. */
  onEmit?(name: string, data: unknown, arrays: TaskArrays, shapes: TaskShapes): void | Promise<void>;
  /** The answer has to be something that can be cloned. */
  onCall?(name: string, data: unknown, arrays: TaskArrays, shapes: TaskShapes): unknown;
}

export interface TaskStats {
  /** From `submit` to the end. */
  totalMs: number;
  /** From when a Worker took the task to the end. */
  runMs: number;
}
export type TaskOutcome =
  | {state: 'done'; data: unknown; buffers: Record<string, ArrayRef>; stats: TaskStats}
  | {state: 'failed' | 'cancelled'; error: TaskError; stats: TaskStats};
export type TaskState = 'queued' | 'running' | TaskOutcome['state'];

export interface TaskHandle {
  readonly id: number;
  readonly state: TaskState;
  /** Never rejects. */
  readonly done: Promise<TaskOutcome>;
  cancel(reason?: string): void;
}

export interface TaskRunnerOptions {
  createWorker(source: string): Worker;
  /** Default: a table of its own. */
  arrays?: ArraysPort;
  /** Default: the logical processors but one, from 1 to 4. */
  workers?: number;
  /** Tasks that wait for a Worker. */
  maxQueued?: number;
  /** An unused Worker ends after this time. */
  idleMs?: number;
  /** Time for a task to end by itself after cancellation or timeout, before its Worker is ended. */
  graceMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const NAME = /^[a-z0-9][a-z0-9._-]*$/iu;

interface Job {
  id: number;
  module: WorkerModule;
  method: string;
  data: unknown;
  owner: string;
  arrays: TaskArrays;
  shapes: TaskShapes;
  lent: {name: string; ref: ArrayRef; loan: Loan; byteLength: number}[];
  timeoutMs: number;
  hooks: TaskHooks;
  state: TaskState;
  /** Why it has to end. From then on it cannot reach anything here. */
  stopped: TaskError | undefined;
  submitted: number;
  started: number | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
  port: MessagePort | undefined;
  slot: Slot | undefined;
  finish(outcome: TaskOutcome): void;
}

interface Slot {
  module: WorkerModule;
  worker: Worker;
  api: Remote<TaskWorkerApi>;
  job: Job | undefined;
  /** It answered at least once, so Workers can run here. */
  proven: boolean;
  idle: ReturnType<typeof setTimeout> | undefined;
  /** Ends the wait for an answer. Comlink itself would wait for ever. */
  fail: ((error: TaskError) => void) | undefined;
}

/** Runs registered tasks in a few Workers, one task in each, so that ending a Worker never harms another task. */
export class TaskRunner {
  public readonly arrays: ArraysPort;
  private readonly modules = new Map<string, WorkerModule>();
  private readonly queue: Job[] = [];
  private readonly slots = new Set<Slot>();
  private readonly size: number;
  private readonly maxQueued: number;
  private readonly idleMs: number;
  private readonly graceMs: number;
  private nextId = 1;

  public constructor(private readonly options: TaskRunnerOptions) {
    this.arrays = options.arrays ?? installArrays({});
    this.size = Math.max(1, options.workers ?? Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
    this.maxQueued = options.maxQueued ?? 256;
    this.idleMs = options.idleMs ?? 30_000;
    this.graceMs = options.graceMs ?? 200;
  }

  public get liveWorkers(): number {
    return this.slots.size;
  }

  /** Registering the same module again changes nothing. Returns a function that removes it. */
  public register({id, source, methods, uses = {}}: WorkerModule): () => void {
    if (!NAME.test(id) || !source || !methods.length || !methods.every((name) => NAME.test(name))) {
      throw new TaskError('INVALID_INPUT', 'A Worker module needs an id, a source and the names of its methods.');
    }
    if (!Object.keys(uses).every((name) => methods.includes(name))) {
      throw new TaskError('INVALID_INPUT', 'Only a method of the module can declare what it uses.');
    }
    const known = this.modules.get(id);
    if (known && (known.source !== source || known.methods.join() !== methods.join() || JSON.stringify(known.uses) !== JSON.stringify(uses))) {
      throw new TaskError('DUPLICATE', `Another Worker module has the id ${id}.`);
    }
    const module = known ?? {id, source, methods: [...methods], uses: structuredClone(uses)};
    this.modules.set(id, module);
    return () => {
      if (this.modules.get(id) !== module) return;
      this.modules.delete(id);
      this.stopNow((job) => job.module === module, 'The Worker module was removed.');
      for (const slot of [...this.slots]) if (slot.module === module) this.end(slot);
    };
  }

  public has(task: string): boolean {
    return this.find(task) !== undefined;
  }

  /** The names of all tasks. */
  public list(): string[] {
    return [...this.modules.values()].flatMap(({id, methods}) => methods.map((method) => `${id}/${method}`));
  }

  /** What a task declares. Undefined if there is no such task. */
  public uses(task: string): TaskUses | undefined {
    const found = this.find(task);
    return found && (Object.hasOwn(found.module.uses!, found.method) ? found.module.uses![found.method] : {});
  }

  /** Throws without touching any array if the task cannot be queued. */
  public submit(request: TaskRequest, hooks: TaskHooks = {}): TaskHandle {
    const found = this.find(request.task);
    if (!found) throw new TaskError('UNKNOWN_TASK', `There is no task ${request.task}.`);
    const {timeoutMs = DEFAULT_TIMEOUT_MS, owner = '', data} = request;
    if (!(timeoutMs >= 0)) throw new TaskError('INVALID_INPUT', 'The time limit must be 0 or more.');
    if (this.queue.length >= this.maxQueued) throw new TaskError('QUEUE_FULL', `${this.maxQueued} tasks are waiting already.`);
    const {arrays, shapes, lent} = this.collect(request.buffers ?? {});
    let finish!: (outcome: TaskOutcome) => void;
    const done = new Promise<TaskOutcome>((resolve) => { finish = resolve; });
    const job: Job = {
      id: this.nextId++, ...found, data, owner, arrays, shapes, lent, hooks, finish, timeoutMs: Math.min(timeoutMs, MAX_TIMEOUT_MS),
      state: 'queued', stopped: undefined, submitted: performance.now(), started: undefined,
      timer: undefined, port: undefined, slot: undefined
    };
    this.queue.push(job);
    this.pump();
    return {
      id: job.id, done,
      get state() { return job.state; },
      cancel: (reason = 'The task was cancelled.') => this.stop(job, new TaskError('CANCELLED', reason))
    };
  }

  /** Ends the tasks of a sprite or clone that is no longer there. The arrays follow their owner by themselves. */
  public releaseOwner(owner: string): void {
    this.stopNow((job) => job.owner === owner, 'The owner of the task was removed.');
  }

  /** Ends all tasks and Workers at once. Modules stay registered. */
  public reset(reason = 'The project was stopped.'): void {
    this.stopNow(() => true, reason);
    for (const slot of [...this.slots]) this.end(slot);
  }

  private find(task: string): {module: WorkerModule; method: string} | undefined {
    const [id = '', method = '', ...rest] = String(task).split('/');
    const module = this.modules.get(id);
    return module?.methods.includes(method) && !rest.length ? {module, method} : undefined;
  }

  private collect(inputs: Readonly<Record<string, BufferInput>>): Pick<Job, 'arrays' | 'shapes' | 'lent'> {
    const entries = Object.entries(inputs).map(([name, {buffer, mode = 'copy'}]) => ({name, buffer, mode}));
    const uses = new Map<string, number>();
    const shapes: Record<string, readonly number[]> = {};
    for (const {name, buffer, mode} of entries) {
      if (!['copy', 'move', 'lend'].includes(mode)) throw new TaskError('INVALID_INPUT', 'Use copy, move or lend.');
      shapes[name] = this.arrays.read(buffer).shape;
      uses.set(buffer.$array, (uses.get(buffer.$array) ?? 0) + 1);
    }
    if (entries.some(({buffer, mode}) => mode !== 'copy' && uses.get(buffer.$array)! > 1)) {
      throw new TaskError('INVALID_INPUT', 'An array that is moved or lent can only be given once.');
    }
    // Copies come first, since they are all that can still fail.
    const copies = new Map(entries.filter(({mode}) => mode === 'copy')
      .map(({name, buffer}) => [name, this.arrays.read(buffer).array.slice()]));
    const lent: Job['lent'] = [];
    const arrays = Object.fromEntries(entries.map(({name, buffer, mode}): [string, TaskArray] => {
      if (mode === 'copy') return [name, copies.get(name)!];
      if (mode === 'move') return [name, this.arrays.take(buffer).array];
      const loan = this.arrays.lend(buffer);
      lent.push({name, ref: buffer, loan, byteLength: loan.array.byteLength});
      return [name, loan.array];
    }));
    return {arrays, shapes, lent};
  }

  private pump(): void {
    while (this.queue.length) {
      const job = this.queue[0]!;
      const slots = [...this.slots];
      let slot = slots.find((candidate) => !candidate.job && candidate.module === job.module);
      if (!slot) {
        if (slots.length >= this.size) {
          const unused = slots.find((candidate) => !candidate.job);
          if (!unused) return;
          this.end(unused);
        }
        try {
          slot = this.start(job.module);
        } catch (error) {
          this.queue.shift();
          this.settle(job, new TaskError('UNAVAILABLE', `A Worker cannot be started here: ${messageOf(error)}`));
          continue;
        }
      }
      this.queue.shift();
      void this.run(slot, job);
    }
  }

  private start(module: WorkerModule): Slot {
    const worker = this.options.createWorker(module.source);
    const slot: Slot = {
      module, worker, api: wrap<TaskWorkerApi>(worker), job: undefined, proven: false, idle: undefined, fail: undefined
    };
    const lost = (event: Event) => {
      const {message = ''} = event as Partial<ErrorEvent>;
      const detail = message ? `: ${message}` : '.';
      this.end(slot, slot.proven ? new TaskError('WORKER_LOST', `The Worker stopped${detail}`)
        : new TaskError('UNAVAILABLE', `A Worker cannot run here${detail}`));
    };
    worker.addEventListener('error', lost);
    worker.addEventListener('messageerror', lost);
    this.slots.add(slot);
    return slot;
  }

  private async run(slot: Slot, job: Job): Promise<void> {
    clearTimeout(slot.idle);
    slot.job = job;
    job.slot = slot;
    job.state = 'running';
    job.started = performance.now();
    if (job.timeoutMs) {
      job.timer = setTimeout(() => this.stop(job,
        new TaskError('TIMEOUT', `The task did not finish within ${job.timeoutMs / 1000} seconds.`)), job.timeoutMs);
    }
    // Comlink.proxy would keep this side of the channel to itself, and nobody could close it when the Worker is ended.
    const {port1, port2} = new MessageChannel();
    job.port = port1;
    expose(hostFor(job), port1);
    let response: RunResponse;
    try {
      const {arrays, transfers} = pack(job.arrays);
      const ended = new Promise<never>((_, reject) => { slot.fail = reject; });
      response = await Promise.race([ended, slot.api.run(transfer({
        protocol: TASK_PROTOCOL, job: job.id, method: job.method, data: job.data, arrays, shapes: job.shapes, lent: job.lent.map(({name}) => name)
      }, transfers), transfer(port2, [port2])) as Promise<RunResponse>]);
    } catch (error) {
      this.end(slot);
      this.settle(job, error instanceof TaskError ? error : new TaskError('TASK_FAILED', messageOf(error)));
      this.pump();
      return;
    }
    slot.proven = true;
    slot.job = undefined;
    slot.fail = undefined;
    // A task that failed may have left its module half changed.
    if (!response.ok) this.end(slot);
    else slot.idle = setTimeout(() => this.end(slot), this.idleMs);
    this.settle(job, response);
    this.pump();
  }

  /** Lets a running task end by itself first, so that it can give back what it was lent. */
  private stop(job: Job, error: TaskError): void {
    if (job.stopped || (job.state !== 'queued' && job.state !== 'running')) return;
    job.stopped = error;
    clearTimeout(job.timer);
    const {slot} = job;
    if (!slot) {
      this.queue.splice(this.queue.indexOf(job), 1);
      this.settle(job, error);
      return;
    }
    void Promise.resolve(slot.api.cancel(job.id)).catch(() => undefined);
    job.timer = setTimeout(() => this.end(slot, error), this.graceMs);
  }

  private stopNow(matches: (job: Job) => boolean, reason: string): void {
    const error = new TaskError('CANCELLED', reason);
    // The queue first, so that ending a task does not start another that is about to end as well.
    for (const job of this.queue.filter(matches)) this.stop(job, error);
    for (const slot of [...this.slots]) {
      const {job} = slot;
      if (!job || !matches(job)) continue;
      job.stopped ??= error;
      this.end(slot, job.stopped);
      // At once, so that arrays and hooks are settled when this returns.
      this.settle(job, job.stopped);
    }
  }

  private end(slot: Slot, error?: TaskError): void {
    if (!this.slots.delete(slot)) return;
    clearTimeout(slot.idle);
    slot.worker.terminate();
    slot.api[releaseProxy]();
    slot.fail?.(error ?? new TaskError('WORKER_LOST', 'The Worker was ended.'));
  }

  private settle(job: Job, given: RunResponse | TaskError): void {
    if (job.state !== 'queued' && job.state !== 'running') return;
    clearTimeout(job.timer);
    job.port?.close();
    let result = given;
    const received = result instanceof TaskError ? {} : result.arrays;
    const shapes = !(result instanceof TaskError) && result.ok ? result.shapes ?? {} : {};
    for (const {name, loan, byteLength} of job.lent) {
      // Not sent at all, for example because the task was still waiting.
      const back = Object.hasOwn(received, name) ? received[name] : loan.array.byteLength === byteLength ? loan.array : undefined;
      if (!back) loan.lose();
      else try {
        loan.restore(back, shapeOf(shapes, name));
      } catch (error) {
        loan.restore(back);
        result = asTaskError(error);
      }
    }
    const now = performance.now();
    const stats = {totalMs: now - job.submitted, runMs: job.started === undefined ? 0 : now - job.started};
    const outcome = this.outcomeOf(job, result, shapes);
    job.state = outcome.state;
    job.arrays = {};
    job.finish({...outcome, stats});
  }

  private outcomeOf(job: Job, result: RunResponse | TaskError, shapes: TaskShapes) {
    const failed = (error: TaskError) =>
      ({state: error.code === 'CANCELLED' ? 'cancelled' as const : 'failed' as const, error});
    if (job.stopped) return failed(job.stopped);
    if (result instanceof TaskError) return failed(result);
    if (!result.ok) return failed(new TaskError('TASK_FAILED', result.message));
    const buffers: Record<string, ArrayRef> = Object.fromEntries(job.lent.map(({name, ref}) => [name, ref]));
    const adopted: ArrayRef[] = [];
    try {
      for (const [name, array] of Object.entries(result.arrays)) {
        if (Object.hasOwn(buffers, name)) continue;
        adopted.push(buffers[name] = this.arrays.adopt(array, {owner: job.owner, shape: shapeOf(shapes, name)}));
      }
    } catch (error) {
      for (const ref of adopted) this.arrays.release(ref);
      return failed(asTaskError(error));
    }
    return {state: 'done' as const, data: result.data, buffers};
  }
}

export const shapeOf = (shapes: TaskShapes, name: string) => Object.hasOwn(shapes, name) ? shapes[name] : undefined;
const asTaskError = (error: unknown): TaskError => new TaskError((codeOf(error) ?? 'TASK_FAILED') as TaskErrorCode, messageOf(error));

function hostFor(job: Job): TaskHost {
  const live = () => job.state === 'running' && !job.stopped;
  const check = () => { if (!live()) throw new TaskError('CANCELLED', 'The task has ended.'); };
  // What a hook throws must not look like a mistake of the task, which does not wait for it.
  const notify = async (action: () => unknown) => {
    if (!live()) return;
    try {
      await action();
    } catch (error) {
      console.error(error);
    }
  };
  return {
    progress: (done, total) => notify(() => job.hooks.onProgress?.(done, total)),
    post: (name, data, arrays, shapes = {}) => notify(() => job.hooks.onPost?.(name, data, arrays, shapes)),
    async emit(name, data, arrays, shapes = {}) {
      check();
      await job.hooks.onEmit?.(name, data, arrays, shapes);
    },
    async call(name, data, arrays, shapes = {}) {
      check();
      if (!job.hooks.onCall) throw new TaskError('UNAVAILABLE', `Nothing answers the call ${name}.`);
      return job.hooks.onCall(name, data, arrays, shapes);
    }
  };
}
