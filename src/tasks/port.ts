import {makeWorker} from '../make-worker.js';
import type {BufferTable} from './buffers.js';
import {builtinModule} from './builtin.js';
import {TaskRunner, type TaskHandle, type TaskHooks, type TaskRequest, type WorkerModule} from './runner.js';

/** Other extensions find the service under this key of the VM's runtime. Look it up when it is needed, not at load time. */
export const WORKER_TASKS_PORT = Symbol.for('@kubohiroya/turbowarp-parallel/worker-tasks/v1');

export interface WorkerTasksPort {
  readonly version: 1;
  register(module: WorkerModule): () => void;
  has(task: string): boolean;
  submit(request: TaskRequest, hooks?: TaskHooks): TaskHandle;
  readonly buffers: BufferTable;
}

export interface TaskRuntime {
  on?(event: string, listener: (target?: {id: string}) => void): unknown;
}

/** Installs the service once for each VM. Nothing is started before the first task. */
export function installWorkerTasks(runtime: TaskRuntime, runner = new TaskRunner({createWorker: makeWorker})): WorkerTasksPort {
  const existing: WorkerTasksPort | undefined = Reflect.get(runtime, WORKER_TASKS_PORT);
  if (existing) return existing;
  runner.register(builtinModule);
  const port: WorkerTasksPort = Object.freeze({
    version: 1,
    register: (module: WorkerModule) => runner.register(module),
    has: (task: string) => runner.has(task),
    submit: (request: TaskRequest, hooks?: TaskHooks) => runner.submit(request, hooks),
    buffers: runner.buffers
  });
  Object.defineProperty(runtime, WORKER_TASKS_PORT, {value: port, configurable: true});
  for (const event of ['PROJECT_STOP_ALL', 'PROJECT_LOADED']) runtime.on?.(event, () => runner.reset());
  runtime.on?.('targetWasRemoved', (target) => { if (target) runner.releaseOwner(target.id); });
  runtime.on?.('RUNTIME_DISPOSED', () => {
    runner.reset('The runtime was disposed.');
    if (Reflect.get(runtime, WORKER_TASKS_PORT) === port) Reflect.deleteProperty(runtime, WORKER_TASKS_PORT);
  });
  return port;
}
