import { makeWorker } from '../make-worker.js';
import { builtinModule } from './builtin.js';
import { TaskRunner } from './runner.js';
/** Other extensions find the service under this key of the VM's runtime. Look it up when it is needed, not at load time. */
export const WORKER_TASKS_PORT = Symbol.for('@kubohiroya/turbowarp-parallel/worker-tasks/v1');
/** Installs the service once for each VM. Nothing is started before the first task. */
export function installWorkerTasks(runtime, runner = new TaskRunner({ createWorker: makeWorker })) {
    const existing = Reflect.get(runtime, WORKER_TASKS_PORT);
    if (existing)
        return existing;
    runner.register(builtinModule);
    const port = Object.freeze({
        version: 1,
        register: (module) => runner.register(module),
        has: (task) => runner.has(task),
        submit: (request, hooks) => runner.submit(request, hooks),
        buffers: runner.buffers
    });
    Object.defineProperty(runtime, WORKER_TASKS_PORT, { value: port, configurable: true });
    for (const event of ['PROJECT_STOP_ALL', 'PROJECT_LOADED'])
        runtime.on?.(event, () => runner.reset());
    runtime.on?.('targetWasRemoved', (target) => { if (target)
        runner.releaseOwner(target.id); });
    runtime.on?.('RUNTIME_DISPOSED', () => {
        runner.reset('The runtime was disposed.');
        if (Reflect.get(runtime, WORKER_TASKS_PORT) === port)
            Reflect.deleteProperty(runtime, WORKER_TASKS_PORT);
    });
    return port;
}
