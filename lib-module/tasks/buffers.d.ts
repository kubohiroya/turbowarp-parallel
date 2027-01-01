import { type TaskArray } from './protocol.js';
/** Stands for an array in blocks, events and results, where the array itself could be changed or emptied by others. */
export type BufferRef = Readonly<{
    $buffer: string;
}>;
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
export declare const MAX_BUFFER_BYTES: number;
export declare const MAX_BUFFERS = 4096;
/** Arrays by reference. An array has exactly one owner at a time: this table or a task. */
export declare class BufferTable {
    private readonly maxBytes;
    private readonly all;
    private readonly gone;
    private used;
    private nextId;
    constructor(maxBytes?: number);
    /** Bytes of all arrays that are here or lent. */
    get bytes(): number;
    get count(): number;
    /** Takes the array over: the caller must not use it any more. A view of a part of a buffer is copied. */
    adopt(given: TaskArray, owner?: string): BufferRef;
    /** The array itself, for reading at once. Do not change or keep it: a task may take it away later. */
    read(ref: BufferRef): TaskArray;
    info(ref: BufferRef): BufferInfo | undefined;
    /** Gives the array away for good. */
    take(ref: BufferRef): TaskArray;
    /** Gives the array away until `restore` or `lose`. */
    lend(ref: BufferRef): TaskArray;
    /** Does nothing if the buffer was released in the meantime. */
    restore(ref: BufferRef, given: TaskArray): void;
    lose(ref: BufferRef): void;
    release(ref: BufferRef): boolean;
    releaseOwner(owner: string): void;
    clear(): void;
    private ready;
    private useUp;
    private remove;
}
