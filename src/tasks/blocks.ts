import type {ScratchApi} from '../runtime-api.js';
import type {BufferRef} from './buffers.js';
import {WORKER_TASKS_PORT, type WorkerTasksPort} from './port.js';
import {messageOf, TaskError, type TaskArray, type TaskArrays} from './protocol.js';
import {eventsOf, functionsOf, scopesOf, symbolsOf, type EventSender, type TaskBlocksRuntime} from './providers.js';
import type {BufferInput, TaskHandle, TaskOutcome, TaskUses} from './runner.js';
import {StageImage} from './stage-image.js';

type Args = Record<string, unknown>;
interface Util {
  thread: object & {peekStack?(): string | null};
  target: {id: string};
}

/** What a receiver gets as the data of the event, and what `await` gives for a task that is done. */
export interface TaskNotice {
  /** `progress`, `done`, `failed`, `cancelled`, or a name that the task chose. */
  readonly kind: string;
  readonly task: string;
  readonly progress: number;
  readonly data?: unknown;
  readonly arrays: Readonly<Record<string, BufferRef>>;
  readonly error: string;
}

interface TaskRecord {
  id: string;
  targetId: string;
  handle: TaskHandle;
  started: number;
  outcome: TaskOutcome | undefined;
  /** In percent. */
  progress: number;
  /** A progress notice waits for its turn. It takes the progress of that time. */
  progressWaits: boolean;
  channel: {event: string; sender: EventSender} | undefined;
  /** Notices go out one after another, and each waits for the receivers of the one before. */
  last: Promise<unknown>;
  /** The project was stopped: nobody is to hear of the task any more. */
  silent: boolean;
}

const RESERVED = new Set(['progress', 'done', 'failed', 'cancelled']);
/** Tasks that the blocks can still ask about. */
const MAX_RECORDS = 256;
const RETRY_MS = 50;
const ARRAY_TYPES = {
  f64: Float64Array, f32: Float32Array, i32: Int32Array, u32: Uint32Array,
  i16: Int16Array, u16: Uint16Array, i8: Int8Array, u8: Uint8Array, color: Uint8ClampedArray
};

/** The blocks that run registered tasks. Every public method but `resetTasks` and the menus is a block. */
export class TaskBlocks {
  private readonly taskRecords = new Map<string, TaskRecord>();
  private readonly startedBy = new WeakMap<object, string>();
  private readonly taskErrors = new WeakMap<object, string>();
  private readonly notices = new WeakSet<object>();
  private readonly image = new StageImage();
  private readonly vm: ScratchApi['vm'];
  private taskCount = 0;

  public constructor(private readonly api: ScratchApi) {
    this.vm = api.vm;
  }

  protected resetTasks(): void {
    for (const record of this.taskRecords.values()) record.silent = true;
    this.taskRecords.clear();
    this.image.clear();
  }

  // Menus

  protected registerEventMenu(): void {
    const opcode = 'kubohiroyaparallel_menu_taskEvents';
    symbolsOf(this.runtimeOfTasks)?.registerMenu?.({
      opcode: this.api.extensions?.projectOpcode?.('menu_taskEvents') ?? opcode, field: 'taskEvents', use: 'event'
    });
  }

  public taskMenu(): {text: string; value: string}[] {
    const names = this.tasksPort()?.list() ?? [];
    return (names.length ? names : ['parallel/mandelbrot']).map((name) => ({text: name, value: name}));
  }

  public taskEventMenu(): {text: string; value: string}[] {
    this.registerEventMenu();
    const target = this.vm?.editingTarget ?? this.runtimeOfTasks?.getEditingTarget?.();
    const none = {text: /^ja\b/iu.test(this.api.translate.language ?? '') ? 'なし' : 'none', value: ''};
    return [none, ...(target ? symbolsOf(this.runtimeOfTasks)?.menuItems?.(target.id, 'event') ?? [] : [])];
  }

  // Tasks

  public startTask(args: Args, util: Util): void {
    this.attempt(util, undefined, () => void this.begin(args, util, this.text(args.EVENT)));
  }

  public promiseTask(args: Args, util: Util): string {
    return this.attempt(util, '', () => {
      const functions = functionsOf(this.runtimeOfTasks);
      if (!functions?.adopt) throw new TaskError('UNAVAILABLE', 'This block needs Named Functions. Use the one with an event.');
      const record = this.begin(args, util, '');
      return JSON.stringify(functions.adopt(record.handle.done.then((outcome) => {
        if (outcome.state !== 'done') throw new Error(textOf(outcome.error));
        return {task: record.id, data: outcome.data, arrays: outcome.buffers};
      })));
    });
  }

  public passArray({ARRAY, MODE}: Args, util: Util): string {
    return this.attempt(util, '', () => {
      const ref = this.refOf(ARRAY);
      // Says so here, and not only when a task is started with it.
      this.needTasks().buffers.read(ref);
      return JSON.stringify({...ref, mode: this.text(MODE) === 'move' ? 'move' : 'lend'});
    });
  }

  public lastTask(_: unknown, {thread}: Util): string {
    return this.startedBy.get(thread) ?? '';
  }

  public taskInfo({INFO, TASK}: Args, util: Util): unknown {
    return this.attempt(util, '', () => {
      const {handle, outcome, progress, started} = this.recordOf(TASK);
      switch (this.text(INFO)) {
        case 'state': return handle.state;
        case 'progress': return Math.round(progress);
        case 'time': return Math.round((outcome?.stats.totalMs ?? performance.now() - started) * 100) / 100;
        case 'result': return outcome?.state === 'done' ? reported(outcome.data) : '';
        case 'error': return outcome && outcome.state !== 'done' ? textOf(outcome.error) : '';
        default: return '';
      }
    });
  }

  public taskArray({TASK, NAME}: Args, util: Util): string {
    return this.attempt(util, '', () => {
      const {id, outcome} = this.recordOf(TASK);
      return arrayIn(outcome?.state === 'done' ? outcome.buffers : {}, this.text(NAME), `The result of task ${id}`);
    });
  }

  public waitTask({TASK}: Args, util: Util): Promise<void> | undefined {
    return this.attempt(util, undefined, () => {
      const record = this.recordOf(TASK);
      if (!record.outcome && this.noticeOf(util)?.task === record.id) {
        throw new TaskError('INVALID_INPUT', `Task ${record.id} waits for this script, so this script cannot wait for the task.`);
      }
      return record.handle.done.then(() => undefined);
    });
  }

  public cancelTask({TASK}: Args, util: Util): void {
    this.attempt(util, undefined, () => this.recordOf(TASK).handle.cancel());
  }

  public lastTaskError(_: unknown, {thread}: Util): string {
    return this.taskErrors.get(thread) ?? '';
  }

  // Notices

  public notice({INFO}: Args, util: Util): unknown {
    return this.attempt(util, '', () => {
      const notice = this.needNotice(util);
      switch (this.text(INFO)) {
        case 'kind': return notice.kind;
        case 'task': return notice.task;
        case 'progress': return Math.round(notice.progress);
        case 'error': return notice.error;
        default: return '';
      }
    });
  }

  public noticeData({NAME}: Args, util: Util): unknown {
    return this.attempt(util, '', () => {
      const {data} = this.needNotice(util);
      const name = this.text(NAME);
      if (!name) return reported(data);
      return reported(typeof data === 'object' && data !== null && Object.hasOwn(data, name) ? Reflect.get(data, name) : '');
    });
  }

  public noticeArray({NAME}: Args, util: Util): string {
    return this.attempt(util, '', () => arrayIn(this.needNotice(util).arrays, this.text(NAME), 'This notice'));
  }

  // Arrays

  public makeArray({NUMBERS, TYPE}: Args, util: Util): string {
    return this.attempt(util, '', () => {
      const type = this.text(TYPE);
      const Kind = Object.hasOwn(ARRAY_TYPES, type) ? ARRAY_TYPES[type as keyof typeof ARRAY_TYPES] : undefined;
      if (!Kind) throw new TaskError('INVALID_INPUT', `There is no type ${type}.`);
      const given = typeof NUMBERS === 'object' ? NUMBERS : readJson(this.text(NUMBERS));
      if (!Array.isArray(given)) throw new TaskError('INVALID_INPUT', 'Give a list of numbers such as [1,2,3].');
      const numbers = given.map((value: unknown, at) => {
        const number = typeof value === 'string' && value.trim() ? Number(value) : value;
        if (typeof number !== 'number' || Number.isNaN(number)) throw new TaskError('INVALID_INPUT', `Item ${at} is not a number.`);
        return number;
      });
      return JSON.stringify(this.needTasks().buffers.adopt(Kind.from(numbers) as TaskArray, util.target.id));
    });
  }

  public arrayItem({ARRAY, INDEX}: Args, util: Util): unknown {
    return this.attempt(util, '', () => {
      const array = this.read(ARRAY);
      const index = Number(INDEX);
      if (!Number.isInteger(index) || index < 0 || index >= array.length) {
        throw new TaskError('INVALID_INPUT', `The array has the numbers 0 to ${array.length - 1}, not ${this.text(INDEX)}.`);
      }
      return reported(array[index]);
    });
  }

  public arrayLength({ARRAY}: Args, util: Util): number | '' {
    return this.attempt<number | ''>(util, '', () => this.read(ARRAY).length);
  }

  public copyArray({ARRAY}: Args, util: Util): string {
    return this.attempt(util, '', () =>
      JSON.stringify(this.needTasks().buffers.adopt(this.read(ARRAY).slice(), util.target.id)));
  }

  public deleteArray({ARRAY}: Args, util: Util): void {
    this.attempt(util, undefined, () => void this.needTasks().buffers.release(this.refOf(ARRAY)));
  }

  public showArray({ARRAY, WIDTH, TOP}: Args, util: Util): void {
    this.attempt(util, undefined, () =>
      this.image.draw(this.runtimeOfTasks ?? {}, this.read(ARRAY), Number(WIDTH), Number(TOP)));
  }

  // Starting

  private begin({TASK, DATA}: Args, util: Util, event: string): TaskRecord {
    const {target, thread} = util;
    // So that a script that goes on does not take an older task for this one.
    this.startedBy.delete(thread);
    const tasks = this.needTasks();
    const task = this.text(TASK);
    const uses = tasks.uses(task);
    if (!uses) throw new TaskError('UNKNOWN_TASK', `There is no task ${task}.`);
    const data = typeof DATA === 'object' ? DATA : readJson(this.text(DATA) || '{}');
    const {buffers, functions} = this.fromScopes(uses, util);
    const channel = event ? {event, sender: this.senderFor(event, target)} : undefined;
    const id = `t${++this.taskCount}`;
    const record: TaskRecord = {
      id, targetId: target.id, started: performance.now(), outcome: undefined, progress: 0, progressWaits: false, channel,
      last: Promise.resolve(), silent: false,
      handle: tasks.submit({task, data, buffers, owner: target.id}, {
        onProgress: (done, total) => this.progressed(record, done, total),
        onPost: (name, sent, arrays) => this.pass(record, name, sent, arrays),
        onEmit: (name, sent, arrays) => this.pass(record, name, sent, arrays),
        onCall: (name, sent, arrays) => this.callFor(record, functions, name, sent, arrays)
      })
    };
    this.remember(record);
    this.startedBy.set(thread, id);
    void record.handle.done.then((outcome) => {
      record.outcome = outcome;
      if (outcome.state === 'done') record.progress = 100;
      void this.send(record, () => ({
        kind: outcome.state,
        ...(outcome.state === 'done' ? {data: outcome.data, arrays: outcome.buffers, error: ''} : {arrays: {}, error: textOf(outcome.error)})
      }));
    });
    return record;
  }

  /** The values now, from the scopes around the block. A task never gets a variable that it did not declare. */
  private fromScopes({buffers = [], functions = []}: TaskUses, {thread, target}: Util) {
    const names = [...buffers, ...functions];
    const given = {buffers: {} as Record<string, BufferInput>, functions: new Map<string, string>()};
    if (!names.length) return given;
    const read = scopesOf(this.runtimeOfTasks)?.read;
    if (!read) throw new TaskError('UNAVAILABLE', `The task takes ${names.join(', ')} from a scope. This needs Named Values 0.10.0.`);
    const values = read(names, thread.peekStack?.() ?? '', thread);
    const missing = names.filter((name) => !Object.hasOwn(values, name));
    if (missing.length) throw new TaskError('NOT_FOUND', `Put the block into a scope with ${missing.join(', ')}.`);
    for (const name of buffers) {
      const {mode, ...buffer} = this.refOf(values[name], name);
      given.buffers[name] = mode ? {buffer, mode} : {buffer};
    }
    if (functions.length) {
      const calls = functionsOf(this.runtimeOfTasks);
      if (!calls) throw new TaskError('UNAVAILABLE', 'The task calls functions. This needs Named Functions.');
      for (const name of functions) {
        const callee = typeof values[name] === 'object' ? JSON.stringify(values[name]) : this.text(values[name]);
        if (!callee || !resolves(calls, callee, target.id)) throw new TaskError('NOT_FOUND', `${name} is not a function here.`);
        given.functions.set(name, callee);
      }
    }
    return given;
  }

  private senderFor(event: string, target: Util['target']): EventSender {
    const events = eventsOf(this.runtimeOfTasks);
    if (!events) throw new TaskError('UNAVAILABLE', 'Notices need the extension Events.');
    const sender = events.forTarget(target);
    const found = sender.receivers(event);
    if (!found.ok) throw new TaskError('INVALID_INPUT', `The event cannot be used here: ${found.code}`);
    return sender;
  }

  private remember(record: TaskRecord): void {
    this.taskRecords.set(record.id, record);
    if (this.taskRecords.size <= MAX_RECORDS) return;
    for (const {id, outcome} of this.taskRecords.values()) {
      if (!outcome) continue;
      this.taskRecords.delete(id);
      return;
    }
  }

  // While a task runs

  private progressed(record: TaskRecord, done: number, total: number): void {
    record.progress = total > 0 ? Math.min(100, Math.max(0, 100 * done / total)) : 0;
    if (!record.channel || record.progressWaits) return;
    record.progressWaits = true;
    void this.send(record, () => {
      record.progressWaits = false;
      return record.outcome ? undefined : {kind: 'progress', arrays: {}, error: ''};
    });
  }

  /** The arrays last until all receivers are through. */
  private async pass(record: TaskRecord, kind: string, data: unknown, arrays: TaskArrays): Promise<void> {
    if (RESERVED.has(kind)) throw new TaskError('INVALID_INPUT', `A task cannot use the name ${kind} for its own notices.`);
    if (!record.channel) return;
    let refs: Record<string, BufferRef> = {};
    try {
      await this.send(record, () => {
        if (record.outcome) return undefined;
        refs = this.adoptAll(record, arrays);
        return {kind, data, arrays: refs, error: ''};
      });
    } finally {
      this.releaseAll(refs);
    }
  }

  private async callFor(record: TaskRecord, functions: ReadonlyMap<string, string>, name: string, data: unknown, arrays: TaskArrays) {
    const callee = functions.get(name);
    const calls = functionsOf(this.runtimeOfTasks);
    if (!callee || !calls) throw new TaskError('UNAVAILABLE', `The task did not declare that it calls ${name}.`);
    const isObject = typeof data === 'object' && data !== null && !Array.isArray(data);
    if (Object.keys(arrays).length && data !== undefined && !isObject) {
      throw new TaskError('INVALID_INPUT', 'Together with arrays, the arguments must be an object.');
    }
    const refs = this.adoptAll(record, arrays);
    try {
      return await calls.call(callee, Object.keys(refs).length ? {...data as object, ...refs} : data ?? {}, record.targetId);
    } finally {
      this.releaseAll(refs);
    }
  }

  /** Rejects only if the notice could not be made. */
  private send(record: TaskRecord, make: () => Pick<TaskNotice, 'kind' | 'data' | 'arrays' | 'error'> | undefined): Promise<void> {
    const {channel} = record;
    if (!channel) return Promise.resolve();
    const sent = record.last.then(async () => {
      const made = record.silent ? undefined : make();
      if (!made) return;
      const notice: TaskNotice = Object.freeze({task: record.id, progress: record.progress, ...made});
      this.notices.add(notice);
      for (;;) {
        const result = await channel.sender.sendAndWait(channel.event, notice);
        // Many tasks can share an event. A notice must not get lost only because its receivers are busy.
        if (result.ok || result.code !== 'FULL') return;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        if (record.silent) return;
      }
    });
    record.last = sent.catch(() => undefined);
    return sent;
  }

  private adoptAll(record: TaskRecord, arrays: TaskArrays): Record<string, BufferRef> {
    const refs: Record<string, BufferRef> = {};
    try {
      for (const [name, array] of Object.entries(arrays)) refs[name] = this.needTasks().buffers.adopt(array, record.targetId);
    } catch (error) {
      this.releaseAll(refs);
      throw error;
    }
    return refs;
  }

  private releaseAll(refs: Readonly<Record<string, BufferRef>>): void {
    for (const ref of Object.values(refs)) this.tasksPort()?.buffers.release(ref);
  }

  // Reading arguments

  private get runtimeOfTasks(): TaskBlocksRuntime | undefined {
    return this.vm?.runtime;
  }

  private tasksPort(): WorkerTasksPort | undefined {
    const runtime = this.runtimeOfTasks;
    return runtime && Reflect.get(runtime, WORKER_TASKS_PORT) as WorkerTasksPort | undefined;
  }

  private needTasks(): WorkerTasksPort {
    const port = this.tasksPort();
    if (!port) throw new TaskError('UNAVAILABLE', 'Tasks cannot run without the VM.');
    return port;
  }

  private recordOf(task: unknown): TaskRecord {
    const record = this.taskRecords.get(this.text(task));
    if (!record) throw new TaskError('NOT_FOUND', `There is no task ${this.text(task) || '""'}.`);
    return record;
  }

  private noticeOf({thread}: Util): TaskNotice | undefined {
    const data = eventsOf(this.runtimeOfTasks)?.contextFor(thread)?.data;
    return typeof data === 'object' && data !== null && this.notices.has(data) ? data as TaskNotice : undefined;
  }

  private needNotice(util: Util): TaskNotice {
    const notice = this.noticeOf(util);
    if (!notice) throw new TaskError('NOT_FOUND', 'This script does not handle a notice of a task.');
    return notice;
  }

  private read(value: unknown): TaskArray {
    return this.needTasks().buffers.read(this.refOf(value));
  }

  private refOf(value: unknown, name = 'The value'): BufferRef & {mode?: 'move' | 'lend'} {
    let given = value;
    if (typeof value === 'string') try { given = JSON.parse(value); } catch { /* Reported below. */ }
    const {$buffer, mode} = (typeof given === 'object' && given !== null ? given : {}) as {$buffer?: unknown; mode?: unknown};
    if (typeof $buffer !== 'string') throw new TaskError('INVALID_INPUT', `${name} is not an array of a task.`);
    return {$buffer, ...(mode === 'move' || mode === 'lend' ? {mode} : {})};
  }

  private text(value: unknown): string {
    return this.api.Cast.toString(value);
  }

  private attempt<T>({thread}: Util, otherwise: T, work: () => T): T {
    this.taskErrors.delete(thread);
    try {
      return work();
    } catch (error) {
      this.taskErrors.set(thread, textOf(error));
      return otherwise;
    }
  }
}

function resolves(calls: {resolve(callee: string, targetId: string): object | undefined}, callee: string, targetId: string): boolean {
  try {
    return calls.resolve(callee, targetId) !== undefined;
  } catch {
    return false;
  }
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new TaskError('INVALID_INPUT', `This is not JSON: ${text.slice(0, 80)}`);
  }
}

function arrayIn(arrays: Readonly<Record<string, BufferRef>>, name: string, where: string): string {
  if (!Object.hasOwn(arrays, name)) throw new TaskError('NOT_FOUND', `${where} has no array ${name || '""'}.`);
  return JSON.stringify(arrays[name]);
}

/** Starts with the code, which stays the same when the words change. */
const textOf = (error: unknown): string => `${error instanceof TaskError ? error.code : 'INVALID_INPUT'}: ${messageOf(error)}`;

/** As a block can report it. */
function reported(value: unknown): unknown {
  if (value === undefined || value === null) return '';
  if (typeof value === 'bigint') return String(value);
  return typeof value === 'object' ? JSON.stringify(value) : value;
}
