import { pack, type RunRequest, type RunResponse, type TaskArrays, type TaskHost, type TaskShapes } from './protocol.js';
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
export declare const PROGRESS_INTERVAL_MS = 50;
/** Posts that the main thread has not confirmed. A synchronous loop sees no confirmation before it ends. */
export declare const MAX_POSTS = 1024;
export declare const MAX_POST_BYTES: number;
/**
 * Runs one task against a host. A Worker reaches its host through Comlink; on the main thread the host can be
 * a plain object, so the same task can be compared and tested without a Worker.
 */
export declare function runTask(tasks: Tasks, { method, data, arrays, shapes, lent }: Omit<RunRequest, 'protocol' | 'job'>, host: TaskHost, signal: AbortSignal, prepare?: typeof pack): Promise<RunResponse>;
