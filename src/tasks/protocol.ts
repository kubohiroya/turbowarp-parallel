import type {Shape} from '@kubohiroya/turbowarp-arrays/port';

/** Both sides check this number, since a Worker module is bundled by the extension that registers it. */
export const TASK_PROTOCOL = 1;

export type TaskArray =
  | Int8Array<ArrayBuffer> | Uint8Array<ArrayBuffer> | Uint8ClampedArray<ArrayBuffer>
  | Int16Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Int32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>
  | Float32Array<ArrayBuffer> | Float64Array<ArrayBuffer> | BigInt64Array<ArrayBuffer> | BigUint64Array<ArrayBuffer>;
export type TaskArrays = Record<string, TaskArray>;
/** Rows and columns by the name of the array. An array without an entry is one row of numbers. */
export type TaskShapes = Readonly<Record<string, Shape>>;

export type TaskErrorCode =
  | 'INVALID_INPUT' | 'UNKNOWN_TASK' | 'DUPLICATE' | 'QUEUE_FULL' | 'LIMIT' | 'UNAVAILABLE' | 'WORKER_LOST'
  | 'TIMEOUT' | 'CANCELLED' | 'TASK_FAILED' | 'NOT_FOUND' | 'LENT' | 'MOVED' | 'LOST' | 'SHAPE';

export class TaskError extends Error {
  public override readonly name = 'TaskError';
  public constructor(public readonly code: TaskErrorCode, message: string) {
    super(message);
  }
}

export interface RunRequest {
  protocol: number;
  job: number;
  method: string;
  data: unknown;
  arrays: TaskArrays;
  /** Missing if the other side was built before 0.5.0. */
  shapes?: TaskShapes | undefined;
  /** Names of the arrays that go back to the main thread, also when the task fails. */
  lent: readonly string[];
}

export type RunResponse =
  | {ok: true; data: unknown; arrays: TaskArrays; shapes?: TaskShapes | undefined}
  | {ok: false; message: string; arrays: TaskArrays};

/** What a running task can reach on the main thread. Every job has a MessagePort of its own for it. */
export interface TaskHost {
  progress(done: number, total: number): unknown;
  post(name: string, data: unknown, arrays: TaskArrays, shapes?: TaskShapes): unknown;
  emit(name: string, data: unknown, arrays: TaskArrays, shapes?: TaskShapes): unknown;
  call(name: string, data: unknown, arrays: TaskArrays, shapes?: TaskShapes): unknown;
}

export interface TaskWorkerApi {
  run(request: RunRequest, port: MessagePort): Promise<RunResponse>;
  cancel(job: number): void;
}

/**
 * Makes every array the only owner of its buffer and lists the buffers to transfer. Cloning or transferring
 * a part of a buffer would take all of it along, for example the entire memory of a WebAssembly module.
 */
export function pack(arrays: TaskArrays = {}): {arrays: TaskArrays; transfers: ArrayBuffer[]; bytes: number} {
  const buffers = new Set<ArrayBuffer>();
  let bytes = 0;
  const entries = Object.entries(arrays).map(([name, array]): [string, TaskArray] => {
    if (!isTaskArray(array)) throw new TaskError('INVALID_INPUT', `${name} is not a typed array.`);
    const own = isWhole(array) && !buffers.has(array.buffer) ? array : array.slice();
    buffers.add(own.buffer);
    bytes += own.byteLength;
    return [name, own];
  });
  return {arrays: Object.fromEntries(entries), transfers: [...buffers], bytes};
}

export function isTaskArray(value: unknown): value is TaskArray {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

export function isWhole({buffer, byteLength}: TaskArray): boolean {
  return buffer instanceof ArrayBuffer && buffer.byteLength === byteLength;
}

/** The code of an error of a task or an array. By its form, since each extension carries a class of its own. */
export function codeOf(error: unknown): string | undefined {
  const code: unknown = error instanceof Error ? Reflect.get(error, 'code') : undefined;
  return typeof code === 'string' ? code : undefined;
}
export const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error);
