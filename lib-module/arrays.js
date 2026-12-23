export function structuredArray(runtime, target, name, signal) {
    const key = Symbol.for('@kubohiroya/turbowarp-named-data/registry');
    const ref = { namespace: 'structured', kind: 'structured', scope: 'target', name };
    const matches = (r) => r.name === name && r.namespace === ref.namespace &&
        r.kind === ref.kind && r.scope === ref.scope;
    const context = { target, signal };
    return async () => {
        signal.throwIfAborted();
        const registry = Reflect.get(runtime, key);
        if (!registry?.openBody || !name.trim())
            throw Error('Missing named-data registry or name');
        const candidate = registry.listObservationCandidates?.('target', context).find(c => matches(c.reference));
        const opened = await registry.openBody(ref, 'json', context);
        let ok = false;
        try {
            if (!matches(opened.reference) || opened.representation !== 'json' ||
                !(opened.body instanceof Uint8Array) || opened.body.byteLength > 256 * 1024 ||
                typeof opened.revision !== 'string')
                throw Error('Invalid structured JSON binding');
            const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(opened.body));
            ok = true;
            return { name, value, revision: opened.revision, current: () => Reflect.get(runtime, key) === registry &&
                    (!candidate || !registry.isObservationCurrent || registry.isObservationCurrent(candidate, context)) };
        }
        finally {
            await opened.release(ok ? 'complete' : 'error');
        }
    };
}
// Keep this function closed over no runtime state: the same code also runs in a Blob Worker.
export function arrayKernel(values, operation, delta) {
    if (operation === 'sum')
        return values.reduce((a, b) => a + b, 0);
    return values.map(x => Math.min(255, Math.max(0, x + delta)));
}
async function split(values, operation, delta, parts, signal) {
    if (!parts)
        return [];
    const code = 'self.onmessage = e => self.postMessage((' + arrayKernel.toString() + ')(...e.data))';
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const pool = [];
    let timer;
    let abort = () => undefined;
    try {
        const stop = new Promise((_, reject) => {
            abort = () => reject(signal.reason);
            signal.addEventListener('abort', abort, { once: true });
            timer = setTimeout(() => reject(Error('Array worker timed out')), 30000);
        });
        const tasks = Array.from({ length: parts }, (_, i) => new Promise((resolve, reject) => {
            const worker = new Worker(url);
            pool.push(worker);
            worker.onmessage = e => resolve(e.data);
            worker.onerror = worker.onmessageerror = () => reject(Error('Array worker failed'));
            worker.postMessage([values.slice(Math.floor(i * values.length / parts), Math.floor((i + 1) * values.length / parts)), operation, delta]);
        }));
        // Promise.all retains input order even if the last band finishes first.
        return await Promise.race([Promise.all(tasks), stop]);
    }
    finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        for (const worker of pool)
            worker.terminate();
        URL.revokeObjectURL(url);
    }
}
export async function runArray(read, { operation, delta = 0, workers }, signal, commit) {
    signal.throwIfAborted();
    if (!Number.isInteger(workers) || workers < 1 || workers > 8 ||
        !['sum', 'brightness'].includes(operation) || !Number.isInteger(delta) || Math.abs(delta) > 255)
        throw RangeError('Invalid array options');
    const source = read();
    const { name, revision, value, current } = 'then' in source ? await source : source;
    signal.throwIfAborted();
    if (typeof name !== 'string' || !name.trim() ||
        !(typeof revision === 'string' ? revision.trim() : Number.isSafeInteger(revision) && revision >= 0) ||
        !Array.isArray(value) || value.length > 50000)
        throw Error('Invalid array binding');
    const values = Array.from(value);
    if (values.some(x => !Number.isFinite(x) ||
        (operation === 'brightness' && (!Number.isInteger(x) || x < 0 || x > 255))))
        throw TypeError('Expected finite numbers or grayscale bytes');
    const parts = Math.min(workers, values.length);
    const sequential = arrayKernel(values, operation, delta);
    const chunks = await split(values, operation, delta, parts, signal);
    const parallel = operation === 'sum' ? chunks.reduce((a, b) => a + b, 0) : chunks.flat();
    if (operation === 'sum' && (!Number.isFinite(sequential) || !Number.isFinite(parallel)))
        throw RangeError('Non-finite sum');
    signal.throwIfAborted();
    const check = read();
    const latest = 'then' in check ? await check : check;
    const next = latest.value;
    if (latest.name !== name || latest.revision !== revision || !Array.isArray(next) ||
        next.length !== values.length || !values.every((x, i) => Object.is(next[i], x)) ||
        current?.() === false || latest.current?.() === false)
        throw Error('Stale array snapshot');
    signal.throwIfAborted();
    const result = { sequential, parallel, parts };
    commit?.(result);
    return result;
}
