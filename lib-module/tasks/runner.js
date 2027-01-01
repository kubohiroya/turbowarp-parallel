import { expose, releaseProxy, transfer, wrap } from 'comlink';
import { installArrays } from '@kubohiroya/turbowarp-arrays/port';
import { codeOf, messageOf, pack, TASK_PROTOCOL, TaskError } from './protocol.js';
export const DEFAULT_TIMEOUT_MS = 30000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const NAME = /^[a-z0-9][a-z0-9._-]*$/iu;
/** Runs registered tasks in a few Workers, one task in each, so that ending a Worker never harms another task. */
export class TaskRunner {
    constructor(options) {
        this.options = options;
        this.modules = new Map();
        this.queue = [];
        this.slots = new Set();
        this.nextId = 1;
        this.arrays = options.arrays ?? installArrays({});
        this.size = Math.max(1, options.workers ?? Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
        this.maxQueued = options.maxQueued ?? 256;
        this.idleMs = options.idleMs ?? 30000;
        this.graceMs = options.graceMs ?? 200;
    }
    get liveWorkers() {
        return this.slots.size;
    }
    /** Registering the same module again changes nothing. Returns a function that removes it. */
    register({ id, source, methods, uses = {} }) {
        if (!NAME.test(id) || !source || !methods.length || !methods.every((name) => NAME.test(name))) {
            throw new TaskError('INVALID_INPUT', 'A Worker module needs an id, a source and the names of its methods.');
        }
        if (!Object.keys(uses).every((name) => methods.includes(name))) {
            throw new TaskError('INVALID_INPUT', 'Only a method of the module can declare what it uses.');
        }
        const known = this.modules.get(id);
        if (known && (known.source !== source || known.methods.join() !== methods.join() || JSON.stringify(known.uses) !== JSON.stringify(uses))) {
            throw new TaskError('DUPLICATE', `Another Worker module has the id ${id}.`);
        }
        const module = known ?? { id, source, methods: [...methods], uses: structuredClone(uses) };
        this.modules.set(id, module);
        return () => {
            if (this.modules.get(id) !== module)
                return;
            this.modules.delete(id);
            this.stopNow((job) => job.module === module, 'The Worker module was removed.');
            for (const slot of [...this.slots])
                if (slot.module === module)
                    this.end(slot);
        };
    }
    has(task) {
        return this.find(task) !== undefined;
    }
    /** The names of all tasks. */
    list() {
        return [...this.modules.values()].flatMap(({ id, methods }) => methods.map((method) => `${id}/${method}`));
    }
    /** What a task declares. Undefined if there is no such task. */
    uses(task) {
        const found = this.find(task);
        return found && (Object.hasOwn(found.module.uses, found.method) ? found.module.uses[found.method] : {});
    }
    /** Throws without touching any array if the task cannot be queued. */
    submit(request, hooks = {}) {
        const found = this.find(request.task);
        if (!found)
            throw new TaskError('UNKNOWN_TASK', `There is no task ${request.task}.`);
        const { timeoutMs = DEFAULT_TIMEOUT_MS, owner = '', data } = request;
        if (!(timeoutMs >= 0))
            throw new TaskError('INVALID_INPUT', 'The time limit must be 0 or more.');
        if (this.queue.length >= this.maxQueued)
            throw new TaskError('QUEUE_FULL', `${this.maxQueued} tasks are waiting already.`);
        const { arrays, shapes, lent } = this.collect(request.buffers ?? {});
        let finish;
        const done = new Promise((resolve) => { finish = resolve; });
        const job = {
            id: this.nextId++, ...found, data, owner, arrays, shapes, lent, hooks, finish, timeoutMs: Math.min(timeoutMs, MAX_TIMEOUT_MS),
            state: 'queued', stopped: undefined, submitted: performance.now(), started: undefined,
            timer: undefined, port: undefined, slot: undefined
        };
        this.queue.push(job);
        this.pump();
        return {
            id: job.id, done,
            get state() { return job.state; },
            cancel: (reason = 'The task was cancelled.') => this.stop(job, new TaskError('CANCELLED', reason))
        };
    }
    /** Ends the tasks of a sprite or clone that is no longer there. The arrays follow their owner by themselves. */
    releaseOwner(owner) {
        this.stopNow((job) => job.owner === owner, 'The owner of the task was removed.');
    }
    /** Ends all tasks and Workers at once. Modules stay registered. */
    reset(reason = 'The project was stopped.') {
        this.stopNow(() => true, reason);
        for (const slot of [...this.slots])
            this.end(slot);
    }
    find(task) {
        const [id = '', method = '', ...rest] = String(task).split('/');
        const module = this.modules.get(id);
        return module?.methods.includes(method) && !rest.length ? { module, method } : undefined;
    }
    collect(inputs) {
        const entries = Object.entries(inputs).map(([name, { buffer, mode = 'copy' }]) => ({ name, buffer, mode }));
        const uses = new Map();
        const shapes = {};
        for (const { name, buffer, mode } of entries) {
            if (!['copy', 'move', 'lend'].includes(mode))
                throw new TaskError('INVALID_INPUT', 'Use copy, move or lend.');
            shapes[name] = this.arrays.read(buffer).shape;
            uses.set(buffer.$array, (uses.get(buffer.$array) ?? 0) + 1);
        }
        if (entries.some(({ buffer, mode }) => mode !== 'copy' && uses.get(buffer.$array) > 1)) {
            throw new TaskError('INVALID_INPUT', 'An array that is moved or lent can only be given once.');
        }
        // Copies come first, since they are all that can still fail.
        const copies = new Map(entries.filter(({ mode }) => mode === 'copy')
            .map(({ name, buffer }) => [name, this.arrays.read(buffer).array.slice()]));
        const lent = [];
        const arrays = Object.fromEntries(entries.map(({ name, buffer, mode }) => {
            if (mode === 'copy')
                return [name, copies.get(name)];
            if (mode === 'move')
                return [name, this.arrays.take(buffer).array];
            const loan = this.arrays.lend(buffer);
            lent.push({ name, ref: buffer, loan, byteLength: loan.array.byteLength });
            return [name, loan.array];
        }));
        return { arrays, shapes, lent };
    }
    pump() {
        while (this.queue.length) {
            const job = this.queue[0];
            const slots = [...this.slots];
            let slot = slots.find((candidate) => !candidate.job && candidate.module === job.module);
            if (!slot) {
                if (slots.length >= this.size) {
                    const unused = slots.find((candidate) => !candidate.job);
                    if (!unused)
                        return;
                    this.end(unused);
                }
                try {
                    slot = this.start(job.module);
                }
                catch (error) {
                    this.queue.shift();
                    this.settle(job, new TaskError('UNAVAILABLE', `A Worker cannot be started here: ${messageOf(error)}`));
                    continue;
                }
            }
            this.queue.shift();
            void this.run(slot, job);
        }
    }
    start(module) {
        const worker = this.options.createWorker(module.source);
        const slot = {
            module, worker, api: wrap(worker), job: undefined, proven: false, idle: undefined, fail: undefined
        };
        const lost = (event) => {
            const { message = '' } = event;
            const detail = message ? `: ${message}` : '.';
            this.end(slot, slot.proven ? new TaskError('WORKER_LOST', `The Worker stopped${detail}`)
                : new TaskError('UNAVAILABLE', `A Worker cannot run here${detail}`));
        };
        worker.addEventListener('error', lost);
        worker.addEventListener('messageerror', lost);
        this.slots.add(slot);
        return slot;
    }
    async run(slot, job) {
        clearTimeout(slot.idle);
        slot.job = job;
        job.slot = slot;
        job.state = 'running';
        job.started = performance.now();
        if (job.timeoutMs) {
            job.timer = setTimeout(() => this.stop(job, new TaskError('TIMEOUT', `The task did not finish within ${job.timeoutMs / 1000} seconds.`)), job.timeoutMs);
        }
        // Comlink.proxy would keep this side of the channel to itself, and nobody could close it when the Worker is ended.
        const { port1, port2 } = new MessageChannel();
        job.port = port1;
        expose(hostFor(job), port1);
        let response;
        try {
            const { arrays, transfers } = pack(job.arrays);
            const ended = new Promise((_, reject) => { slot.fail = reject; });
            response = await Promise.race([ended, slot.api.run(transfer({
                    protocol: TASK_PROTOCOL, job: job.id, method: job.method, data: job.data, arrays, shapes: job.shapes, lent: job.lent.map(({ name }) => name)
                }, transfers), transfer(port2, [port2]))]);
        }
        catch (error) {
            this.end(slot);
            this.settle(job, error instanceof TaskError ? error : new TaskError('TASK_FAILED', messageOf(error)));
            this.pump();
            return;
        }
        slot.proven = true;
        slot.job = undefined;
        slot.fail = undefined;
        // A task that failed may have left its module half changed.
        if (!response.ok)
            this.end(slot);
        else
            slot.idle = setTimeout(() => this.end(slot), this.idleMs);
        this.settle(job, response);
        this.pump();
    }
    /** Lets a running task end by itself first, so that it can give back what it was lent. */
    stop(job, error) {
        if (job.stopped || (job.state !== 'queued' && job.state !== 'running'))
            return;
        job.stopped = error;
        clearTimeout(job.timer);
        const { slot } = job;
        if (!slot) {
            this.queue.splice(this.queue.indexOf(job), 1);
            this.settle(job, error);
            return;
        }
        void Promise.resolve(slot.api.cancel(job.id)).catch(() => undefined);
        job.timer = setTimeout(() => this.end(slot, error), this.graceMs);
    }
    stopNow(matches, reason) {
        const error = new TaskError('CANCELLED', reason);
        // The queue first, so that ending a task does not start another that is about to end as well.
        for (const job of this.queue.filter(matches))
            this.stop(job, error);
        for (const slot of [...this.slots]) {
            const { job } = slot;
            if (!job || !matches(job))
                continue;
            job.stopped ?? (job.stopped = error);
            this.end(slot, job.stopped);
            // At once, so that arrays and hooks are settled when this returns.
            this.settle(job, job.stopped);
        }
    }
    end(slot, error) {
        if (!this.slots.delete(slot))
            return;
        clearTimeout(slot.idle);
        slot.worker.terminate();
        slot.api[releaseProxy]();
        slot.fail?.(error ?? new TaskError('WORKER_LOST', 'The Worker was ended.'));
    }
    settle(job, given) {
        if (job.state !== 'queued' && job.state !== 'running')
            return;
        clearTimeout(job.timer);
        job.port?.close();
        let result = given;
        const received = result instanceof TaskError ? {} : result.arrays;
        const shapes = !(result instanceof TaskError) && result.ok ? result.shapes ?? {} : {};
        for (const { name, loan, byteLength } of job.lent) {
            // Not sent at all, for example because the task was still waiting.
            const back = Object.hasOwn(received, name) ? received[name] : loan.array.byteLength === byteLength ? loan.array : undefined;
            if (!back)
                loan.lose();
            else
                try {
                    loan.restore(back, shapeOf(shapes, name));
                }
                catch (error) {
                    loan.restore(back);
                    result = asTaskError(error);
                }
        }
        const now = performance.now();
        const stats = { totalMs: now - job.submitted, runMs: job.started === undefined ? 0 : now - job.started };
        const outcome = this.outcomeOf(job, result, shapes);
        job.state = outcome.state;
        job.arrays = {};
        job.finish({ ...outcome, stats });
    }
    outcomeOf(job, result, shapes) {
        const failed = (error) => ({ state: error.code === 'CANCELLED' ? 'cancelled' : 'failed', error });
        if (job.stopped)
            return failed(job.stopped);
        if (result instanceof TaskError)
            return failed(result);
        if (!result.ok)
            return failed(new TaskError('TASK_FAILED', result.message));
        const buffers = Object.fromEntries(job.lent.map(({ name, ref }) => [name, ref]));
        const adopted = [];
        try {
            for (const [name, array] of Object.entries(result.arrays)) {
                if (Object.hasOwn(buffers, name))
                    continue;
                adopted.push(buffers[name] = this.arrays.adopt(array, { owner: job.owner, shape: shapeOf(shapes, name) }));
            }
        }
        catch (error) {
            for (const ref of adopted)
                this.arrays.release(ref);
            return failed(asTaskError(error));
        }
        return { state: 'done', data: result.data, buffers };
    }
}
export const shapeOf = (shapes, name) => Object.hasOwn(shapes, name) ? shapes[name] : undefined;
const asTaskError = (error) => new TaskError((codeOf(error) ?? 'TASK_FAILED'), messageOf(error));
function hostFor(job) {
    const live = () => job.state === 'running' && !job.stopped;
    const check = () => { if (!live())
        throw new TaskError('CANCELLED', 'The task has ended.'); };
    // What a hook throws must not look like a mistake of the task, which does not wait for it.
    const notify = async (action) => {
        if (!live())
            return;
        try {
            await action();
        }
        catch (error) {
            console.error(error);
        }
    };
    return {
        progress: (done, total) => notify(() => job.hooks.onProgress?.(done, total)),
        post: (name, data, arrays, shapes = {}) => notify(() => job.hooks.onPost?.(name, data, arrays, shapes)),
        async emit(name, data, arrays, shapes = {}) {
            check();
            await job.hooks.onEmit?.(name, data, arrays, shapes);
        },
        async call(name, data, arrays, shapes = {}) {
            check();
            if (!job.hooks.onCall)
                throw new TaskError('UNAVAILABLE', `Nothing answers the call ${name}.`);
            return job.hooks.onCall(name, data, arrays, shapes);
        }
    };
}
