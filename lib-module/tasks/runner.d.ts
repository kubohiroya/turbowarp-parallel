import { type ArrayRef, type ArraysPort } from '@kubohiroya/turbowarp-arrays/port';
import { TaskError, type TaskArrays, type TaskShapes } from './protocol.js';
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
export interface BufferInput {
    buffer: ArrayRef;
    mode?: PassMode;
}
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
export type TaskOutcome = {
    state: 'done';
    data: unknown;
    buffers: Record<string, ArrayRef>;
    stats: TaskStats;
} | {
    state: 'failed' | 'cancelled';
    error: TaskError;
    stats: TaskStats;
};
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
export declare const DEFAULT_TIMEOUT_MS = 30000;
/** Runs registered tasks in a few Workers, one task in each, so that ending a Worker never harms another task. */
export declare class TaskRunner {
    private readonly options;
    readonly arrays: ArraysPort;
    private readonly modules;
    private readonly queue;
    private readonly slots;
    private readonly size;
    private readonly maxQueued;
    private readonly idleMs;
    private readonly graceMs;
    private nextId;
    constructor(options: TaskRunnerOptions);
    get liveWorkers(): number;
    /** Registering the same module again changes nothing. Returns a function that removes it. */
    register({ id, source, methods, uses }: WorkerModule): () => void;
    has(task: string): boolean;
    /** The names of all tasks. */
    list(): string[];
    /** What a task declares. Undefined if there is no such task. */
    uses(task: string): TaskUses | undefined;
    /** Throws without touching any array if the task cannot be queued. */
    submit(request: TaskRequest, hooks?: TaskHooks): TaskHandle;
    /** Ends the tasks of a sprite or clone that is no longer there. The arrays follow their owner by themselves. */
    releaseOwner(owner: string): void;
    /** Ends all tasks and Workers at once. Modules stay registered. */
    reset(reason?: string): void;
    private find;
    private collect;
    private pump;
    private start;
    private run;
    /** Lets a running task end by itself first, so that it can give back what it was lent. */
    private stop;
    private stopNow;
    private end;
    private settle;
    private outcomeOf;
}
export declare const shapeOf: (shapes: TaskShapes, name: string) => import("@kubohiroya/turbowarp-arrays/port").Shape | undefined;
