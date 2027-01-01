import type { BufferTable } from './buffers.js';
import { TaskRunner, type TaskHandle, type TaskHooks, type TaskRequest, type TaskUses, type WorkerModule } from './runner.js';
/** Other extensions find the service under this key of the VM's runtime. Look it up when it is needed, not at load time. */
export declare const WORKER_TASKS_PORT: unique symbol;
export interface WorkerTasksPort {
    readonly version: 1;
    register(module: WorkerModule): () => void;
    has(task: string): boolean;
    list(): string[];
    uses(task: string): TaskUses | undefined;
    submit(request: TaskRequest, hooks?: TaskHooks): TaskHandle;
    readonly buffers: BufferTable;
}
export interface TaskRuntime {
    on?(event: string, listener: (target?: {
        id: string;
    }) => void): unknown;
}
/** Installs the service once for each VM. Nothing is started before the first task. */
export declare function installWorkerTasks(runtime: TaskRuntime, runner?: TaskRunner): WorkerTasksPort;
