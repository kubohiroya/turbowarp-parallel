import { installArrays } from '@kubohiroya/turbowarp-arrays/port';
import { makeWorker } from '../make-worker.js';
import { buffersOf } from './buffers.js';
import { builtinModules } from './builtin.js';
import { TaskRunner } from './runner.js';
/** Other extensions find the service under this key of the VM's runtime. Look it up when it is needed, not at load time. */
export const WORKER_TASKS_PORT = Symbol.for('@kubohiroya/turbowarp-parallel/worker-tasks/v1');
/** Installs the service once for each VM. Nothing is started before the first task. */
export function installWorkerTasks(runtime, given) {
    const existing = Reflect.get(runtime, WORKER_TASKS_PORT);
    if (existing)
        return existing;
    const arrays = installArrays(runtime);
    const runner = given ?? new TaskRunner({ createWorker: makeWorker, arrays });
    for (const module of builtinModules)
        runner.register(module);
    const port = Object.freeze({
        version: 1,
        register: (module) => runner.register(module),
        has: (task) => runner.has(task),
        list: () => runner.list(),
        uses: (task) => runner.uses(task),
        submit: (request, hooks) => runner.submit(request, hooks),
        buffers: buffersOf(arrays)
    });
    Object.defineProperty(runtime, WORKER_TASKS_PORT, { value: port, configurable: true });
    // The VM also says RUNTIME_DISPOSED before it loads another project, and then goes on with the same extensions. So the port stays.
    for (const event of ['PROJECT_STOP_ALL', 'PROJECT_LOADED', 'RUNTIME_DISPOSED'])
        runtime.on?.(event, () => runner.reset());
    runtime.on?.('targetWasRemoved', (target) => { if (target)
        runner.releaseOwner(target.id); });
    return port;
}
