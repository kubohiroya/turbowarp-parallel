import {installArrays} from '@kubohiroya/turbowarp-arrays/port';
import {makeWorker} from '../make-worker.js';
import {buffersOf, type TaskBuffers} from './buffers.js';
import {builtinModules} from './builtin.js';
import {TaskRunner, type TaskHandle, type TaskHooks, type TaskRequest, type TaskUses, type WorkerModule} from './runner.js';

/** Other extensions find the service under this key of the VM's runtime. Look it up when it is needed, not at load time. */
export const WORKER_TASKS_PORT = Symbol.for('@kubohiroya/turbowarp-parallel/worker-tasks/v1');

export interface WorkerTasksPort {
  readonly version: 1;
  register(module: WorkerModule): () => void;
  has(task: string): boolean;
  list(): string[];
  uses(task: string): TaskUses | undefined;
  submit(request: TaskRequest, hooks?: TaskHooks): TaskHandle;
  readonly buffers: TaskBuffers;
}

export interface TaskRuntime {
  on?(event: string, listener: (target?: {id: string}) => void): unknown;
}

/** Installs the service once for each VM. Nothing is started before the first task. */
export function installWorkerTasks(runtime: TaskRuntime, given?: TaskRunner): WorkerTasksPort {
  const existing: WorkerTasksPort | undefined = Reflect.get(runtime, WORKER_TASKS_PORT);
  if (existing) return existing;
  const arrays = installArrays(runtime);
  const runner = given ?? new TaskRunner({createWorker: makeWorker, arrays});
  for (const module of builtinModules) runner.register(module);
  const port: WorkerTasksPort = Object.freeze({
    version: 1,
    register: (module: WorkerModule) => runner.register(module),
    has: (task: string) => runner.has(task),
    list: () => runner.list(),
    uses: (task: string) => runner.uses(task),
    submit: (request: TaskRequest, hooks?: TaskHooks) => runner.submit(request, hooks),
    buffers: buffersOf(arrays)
  });
  Object.defineProperty(runtime, WORKER_TASKS_PORT, {value: port, configurable: true});
  // The VM also says RUNTIME_DISPOSED before it loads another project, and then goes on with the same extensions. So the port stays.
  for (const event of ['PROJECT_STOP_ALL', 'PROJECT_LOADED', 'RUNTIME_DISPOSED']) runtime.on?.(event, () => runner.reset());
  runtime.on?.('targetWasRemoved', (target) => { if (target) runner.releaseOwner(target.id); });
  return port;
}
