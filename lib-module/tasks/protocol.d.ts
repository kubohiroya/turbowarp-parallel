/** Both sides check this number, since a Worker module is bundled by the extension that registers it. */
export declare const TASK_PROTOCOL = 1;
export type TaskArray = Int8Array<ArrayBuffer> | Uint8Array<ArrayBuffer> | Uint8ClampedArray<ArrayBuffer> | Int16Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Int32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer> | Float64Array<ArrayBuffer> | BigInt64Array<ArrayBuffer> | BigUint64Array<ArrayBuffer>;
export type TaskArrays = Record<string, TaskArray>;
export type TaskErrorCode = 'INVALID_INPUT' | 'UNKNOWN_TASK' | 'DUPLICATE' | 'QUEUE_FULL' | 'LIMIT' | 'UNAVAILABLE' | 'WORKER_LOST' | 'TIMEOUT' | 'CANCELLED' | 'TASK_FAILED' | 'NOT_FOUND' | 'LENT' | 'MOVED' | 'LOST';
export declare class TaskError extends Error {
    readonly code: TaskErrorCode;
    readonly name = "TaskError";
    constructor(code: TaskErrorCode, message: string);
}
export interface RunRequest {
    protocol: number;
    job: number;
    method: string;
    data: unknown;
    arrays: TaskArrays;
    /** Names of the arrays that go back to the main thread, also when the task fails. */
    lent: readonly string[];
}
export type RunResponse = {
    ok: true;
    data: unknown;
    arrays: TaskArrays;
} | {
    ok: false;
    message: string;
    arrays: TaskArrays;
};
/** What a running task can reach on the main thread. Every job has a MessagePort of its own for it. */
export interface TaskHost {
    progress(done: number, total: number): unknown;
    post(name: string, data: unknown, arrays: TaskArrays): unknown;
    emit(name: string, data: unknown, arrays: TaskArrays): unknown;
    call(name: string, data: unknown, arrays: TaskArrays): unknown;
}
export interface TaskWorkerApi {
    run(request: RunRequest, port: MessagePort): Promise<RunResponse>;
    cancel(job: number): void;
}
/**
 * Makes every array the only owner of its buffer and lists the buffers to transfer. Cloning or transferring
 * a part of a buffer would take all of it along, for example the entire memory of a WebAssembly module.
 */
export declare function pack(arrays?: TaskArrays): {
    arrays: TaskArrays;
    transfers: ArrayBuffer[];
    bytes: number;
};
export declare function isTaskArray(value: unknown): value is TaskArray;
export declare function isWhole({ buffer, byteLength }: TaskArray): boolean;
export declare const messageOf: (error: unknown) => string;
