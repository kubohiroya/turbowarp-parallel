import { type Tasks } from './tasks/context.js';
import { type TaskArray } from './tasks/protocol.js';
export { runTask } from './tasks/context.js';
export type { Task, TaskContext, TaskInput, TaskOutput, Tasks } from './tasks/context.js';
export type { RunResponse, TaskArray, TaskArrays, TaskHost, TaskShapes } from './tasks/protocol.js';
/** Keeps the names of the tasks for the type checker. */
export declare const defineTasks: <T extends Tasks>(tasks: T) => T;
/** Where requests come from. Comlink is bundled, so its own type is not available to users of this module. */
export interface TaskEndpoint {
    postMessage(message: unknown, transfer?: Transferable[]): void;
    addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: object): void;
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: object): void;
    start?: () => void;
}
/** Call this once in the entry of a Worker module. */
export declare function exposeTasks(tasks: Tasks, endpoint?: TaskEndpoint): void;
/** Grows a WebAssembly memory to at least this many bytes. Views that were made before can no longer be used. */
export declare function reserveMemory(memory: WebAssembly.Memory, bytes: number): void;
type ArrayKind<T extends TaskArray> = new (buffer: ArrayBuffer, offset: number, length: number) => T;
/** Copies an array out of a WebAssembly memory, which itself can never be transferred. */
export declare function copyFromMemory<T extends TaskArray>(memory: WebAssembly.Memory, Kind: ArrayKind<T>, address: number, length: number): T;
