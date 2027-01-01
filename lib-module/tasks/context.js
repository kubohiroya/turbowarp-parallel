import { messageOf, pack, TaskError } from './protocol.js';
export const PROGRESS_INTERVAL_MS = 50;
/** Posts that the main thread has not confirmed. A synchronous loop sees no confirmation before it ends. */
export const MAX_POSTS = 1024;
export const MAX_POST_BYTES = 64 * 1024 * 1024;
/**
 * Runs one task against a host. A Worker reaches its host through Comlink; on the main thread the host can be
 * a plain object, so the same task can be compared and tested without a Worker.
 */
export async function runTask(tasks, { method, data, arrays, shapes = {}, lent }, host, signal, prepare = pack) {
    const borrowed = lent.map((name) => ({ name, array: arrays[name], bytes: arrays[name].byteLength }));
    // The task may have sent a borrowed array elsewhere. Then it cannot be given back.
    const returned = () => Object.fromEntries(borrowed.filter(({ array, bytes }) => array.byteLength === bytes).map(({ name, array }) => [name, array]));
    const sending = connect(host, signal, prepare);
    try {
        const task = Object.hasOwn(tasks, method) ? tasks[method] : undefined;
        if (!task)
            throw new Error(`There is no task ${method}.`);
        signal.throwIfAborted();
        const output = await task({ data, arrays, shapes }, sending.context) ?? {};
        await sending.finish();
        return { ok: true, data: output.data, arrays: { ...returned(), ...output.arrays }, shapes: output.shapes };
    }
    catch (error) {
        return { ok: false, message: messageOf(error), arrays: returned() };
    }
}
function connect(host, signal, prepare) {
    const pending = new Set();
    let broken;
    let posts = 0, postBytes = 0;
    let sentAt = -Infinity;
    let held;
    /** Starts at once. Every message is waited for before the result is sent: ports keep no order among each other. */
    function send(action) {
        const sent = new Promise((resolve) => resolve(action()));
        const settled = sent.then(() => undefined, () => undefined).then(() => { pending.delete(settled); });
        pending.add(settled);
        return sent;
    }
    /** The host never fails a message without an answer, so an error is about sending and must not get lost. */
    const oneWay = (action, done) => {
        void send(action).catch((error) => { broken ?? (broken = { error }); }).then(done);
    };
    const sendProgress = (done, total) => {
        held = undefined;
        sentAt = performance.now();
        oneWay(() => host.progress(done, total));
    };
    const context = {
        signal,
        progress(done, total) {
            if (performance.now() - sentAt >= PROGRESS_INTERVAL_MS)
                sendProgress(done, total);
            else
                held = [done, total];
        },
        post(name, data, arrays, shapes) {
            const packed = prepare(arrays);
            if (posts >= MAX_POSTS || (posts > 0 && postBytes + packed.bytes > MAX_POST_BYTES)) {
                throw new TaskError('LIMIT', 'Too much was posted at once. Use emit, which waits.');
            }
            posts++;
            postBytes += packed.bytes;
            oneWay(() => host.post(name, data, packed.arrays, shapes), () => {
                posts--;
                postBytes -= packed.bytes;
            });
        },
        async emit(name, data, arrays, shapes) {
            signal.throwIfAborted();
            await unlessAborted(send(() => host.emit(name, data, prepare(arrays).arrays, shapes)), signal);
        },
        async call(name, data, arrays, shapes) {
            signal.throwIfAborted();
            return unlessAborted(send(() => host.call(name, data, prepare(arrays).arrays, shapes)), signal);
        }
    };
    return {
        context,
        async finish() {
            if (held)
                sendProgress(...held);
            while (pending.size)
                await unlessAborted(Promise.all(pending), signal);
            if (broken)
                throw broken.error;
        }
    };
}
async function unlessAborted(promise, signal) {
    let stop;
    const aborted = new Promise((_, reject) => { stop = () => reject(signal.reason); });
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted)
        stop();
    try {
        return await Promise.race([promise, aborted]);
    }
    finally {
        signal.removeEventListener('abort', stop);
    }
}
