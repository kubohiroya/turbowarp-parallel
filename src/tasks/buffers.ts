import {isTaskArray, isWhole, TaskError, type TaskArray} from './protocol.js';

/** Stands for an array in blocks, events and results, where the array itself could be changed or emptied by others. */
export type BufferRef = Readonly<{$buffer: string}>;
export type BufferState = 'ready' | 'lent' | 'moved' | 'lost';
export interface BufferInfo {
  state: BufferState;
  /** For example `Float64Array`. */
  type: string;
  length: number;
  byteLength: number;
  /** Where the numbers are. Arrays that stay in a Worker are planned. */
  location: 'main' | 'worker' | 'nowhere';
}

interface Entry {
  owner: string;
  state: BufferState;
  type: string;
  length: number;
  byteLength: number;
  array: TaskArray | undefined;
}

export const MAX_BUFFER_BYTES = 256 * 1024 * 1024;
export const MAX_BUFFERS = 4096;
/** Used-up buffers that still explain what became of them. */
const MAX_REMEMBERED = 256;

const PROBLEMS = {
  lent: ['LENT', 'is lent to a task'],
  moved: ['MOVED', 'was moved to a task'],
  lost: ['LOST', 'was lost together with the Worker it was lent to']
} as const;

/** Arrays by reference. An array has exactly one owner at a time: this table or a task. */
export class BufferTable {
  private readonly all = new Map<string, Entry>();
  private readonly gone = new Set<string>();
  private used = 0;
  private nextId = 1;

  public constructor(private readonly maxBytes = MAX_BUFFER_BYTES) {}

  /** Bytes of all arrays that are here or lent. */
  public get bytes(): number {
    return this.used;
  }

  public get count(): number {
    return this.all.size - this.gone.size;
  }

  /** Takes the array over: the caller must not use it any more. A view of a part of a buffer is copied. */
  public adopt(given: TaskArray, owner = ''): BufferRef {
    if (!isTaskArray(given)) throw new TaskError('INVALID_INPUT', 'Only typed arrays can be kept as buffers.');
    if (this.count >= MAX_BUFFERS) throw new TaskError('LIMIT', `There are ${MAX_BUFFERS} buffers already.`);
    if (this.used + given.byteLength > this.maxBytes) {
      throw new TaskError('LIMIT', `All buffers together can take ${this.maxBytes} bytes. Release some of them.`);
    }
    const array = isWhole(given) ? given : given.slice();
    const id = `b${this.nextId++}`;
    this.all.set(id, {owner, state: 'ready', array, ...shape(array)});
    this.used += array.byteLength;
    return Object.freeze({$buffer: id});
  }

  /** The array itself, for reading at once. Do not change or keep it: a task may take it away later. */
  public read(ref: BufferRef): TaskArray {
    return this.ready(ref).array!;
  }

  public info(ref: BufferRef): BufferInfo | undefined {
    const entry = this.all.get(ref?.$buffer);
    if (!entry) return undefined;
    const {state, type, length, byteLength} = entry;
    return {state, type, length, byteLength, location: state === 'ready' ? 'main' : state === 'lent' ? 'worker' : 'nowhere'};
  }

  /** Gives the array away for good. */
  public take(ref: BufferRef): TaskArray {
    const entry = this.ready(ref);
    const array = entry.array!;
    this.useUp(ref.$buffer, entry, 'moved');
    return array;
  }

  /** Gives the array away until `restore` or `lose`. */
  public lend(ref: BufferRef): TaskArray {
    const entry = this.ready(ref);
    const array = entry.array!;
    entry.array = undefined;
    entry.state = 'lent';
    return array;
  }

  /** Does nothing if the buffer was released in the meantime. */
  public restore(ref: BufferRef, given: TaskArray): void {
    const entry = this.all.get(ref.$buffer);
    if (entry?.state !== 'lent') return;
    const array = isWhole(given) ? given : given.slice();
    this.used += array.byteLength - entry.byteLength;
    Object.assign(entry, {state: 'ready', array, ...shape(array)});
  }

  public lose(ref: BufferRef): void {
    const entry = this.all.get(ref.$buffer);
    if (entry?.state === 'lent') this.useUp(ref.$buffer, entry, 'lost');
  }

  public release(ref: BufferRef): boolean {
    return this.remove(ref.$buffer);
  }

  public releaseOwner(owner: string): void {
    for (const [id, entry] of this.all) if (entry.owner === owner) this.remove(id);
  }

  public clear(): void {
    this.all.clear();
    this.gone.clear();
    this.used = 0;
  }

  private ready(ref: BufferRef): Entry {
    const entry = this.all.get(ref?.$buffer);
    if (!entry) throw new TaskError('NOT_FOUND', `There is no buffer ${String(ref?.$buffer)}.`);
    if (entry.state !== 'ready') {
      const [code, text] = PROBLEMS[entry.state];
      throw new TaskError(code, `The buffer ${ref.$buffer} ${text}.`);
    }
    return entry;
  }

  private useUp(id: string, entry: Entry, state: 'moved' | 'lost'): void {
    this.used -= entry.byteLength;
    entry.array = undefined;
    entry.state = state;
    this.gone.add(id);
    if (this.gone.size > MAX_REMEMBERED) this.remove(this.gone.values().next().value!);
  }

  private remove(id: string): boolean {
    const entry = this.all.get(id);
    if (!entry) return false;
    if (!this.gone.delete(id)) this.used -= entry.byteLength;
    return this.all.delete(id);
  }
}

const shape = (array: TaskArray) =>
  ({type: Object.prototype.toString.call(array).slice(8, -1), length: array.length, byteLength: array.byteLength});
