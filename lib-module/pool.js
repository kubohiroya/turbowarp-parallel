import { releaseProxy, wrap } from 'comlink';
import { integer, render, validate } from './kernel.js';
import { makeWorker } from './make-worker.js';
import { WasmKernel } from './wasm.js';
function split(start, end, options) {
    const { mode, rows, workers } = options;
    integer(workers, 1, 8, 'workers');
    integer(rows, 1, 1024, 'rows');
    if (!['main', 'yield', 'static', 'dynamic'].includes(mode))
        throw new RangeError('Unknown execution mode');
    const size = end - start;
    const count = mode === 'static' ? Math.min(workers, size) :
        mode === 'main' ? 1 : mode === 'yield' ? size : Math.ceil(size / rows);
    const boundary = (i) => mode === 'dynamic' ?
        Math.min(end, start + i * rows) : start + Math.floor(i * size / count);
    return Array.from({ length: count }, (_, i) => ({
        task: i + 1, worker: 0, start: boundary(i), end: boundary(i + 1)
    }));
}
function check(signal) {
    if (signal.aborted)
        throw signal.reason;
}
// Termination alone leaves pending Comlink calls unresolved. Reject the wait
// explicitly, and remove all temporary listeners on every exit path.
async function request(worker, api, args, signal) {
    check(signal);
    const scope = new AbortController();
    const listeners = { signal: scope.signal };
    let timer;
    const failure = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Worker timeout')), 30000);
        signal.addEventListener('abort', () => reject(signal.reason), listeners);
        worker.addEventListener('error', e => reject(new Error(e.message || 'Worker failed to start')), listeners);
        worker.addEventListener('messageerror', () => reject(new Error('Unreadable Worker response')), listeners);
    });
    try {
        return await Promise.race([failure, api.calculate(...args)]);
    }
    finally {
        clearTimeout(timer);
        scope.abort();
    }
}
const encoder = new TextEncoder();
export class Pool {
    constructor(wasm = new WasmKernel()) {
        this.wasm = wasm;
    }
    cancel() {
        this.wasm.clear();
        this.active?.abort(new DOMException('Cancelled', 'AbortError'));
    }
    async run(params, options, onRow, emit, [start, end] = [0, params.height]) {
        const p = { ...params };
        validate(p, start, end);
        const { transfer, workers } = options;
        const useWasm = ['wasm-main', 'wasm-static', 'wasm-dynamic'].includes(options.mode);
        const mode = useWasm ? options.mode.slice(5) : options.mode;
        const bands = split(start, end, { ...options, mode });
        if (this.active)
            this.cancel();
        const run = this.active = new AbortController();
        const { signal } = run;
        const pending = new Set(bands);
        const record = (b, kind, time = performance.now(), detail = {}) => {
            try {
                emit({ ...b, ...detail, kind, time, bytes: (b.end - b.start) * p.width * 4,
                    ...(mode === 'dynamic' || mode === 'static' ? { transport: transfer ? 'transfer' : 'copy' } : {}) });
            }
            catch {
                // Observers are optional and cannot change the result.
            }
        };
        for (const b of bands)
            record(b, 'queued');
        const accept = (b, rgba) => {
            check(signal);
            if (!pending.has(b) || rgba.length !== (b.end - b.start) * p.width * 4) {
                throw new Error('Duplicate or incomplete result');
            }
            record(b, 'received', performance.now(), { receivedBytes: b.worker ? rgba.byteLength : 0 });
            check(signal);
            onRow(b.start, rgba);
            pending.delete(b);
            record(b, 'drawn');
        };
        let cursor = 0;
        const lane = async (id) => {
            check(signal);
            const worker = makeWorker();
            let api;
            try {
                api = wrap(worker);
                while (cursor < bands.length) {
                    check(signal);
                    // No await between claiming a band and advancing the shared cursor.
                    const b = bands[cursor++];
                    b.worker = id;
                    const args = [p, b.start, b.end, transfer, useWasm];
                    // Measure the logical arguments, not the browser-specific structured-clone framing.
                    const sentBytes = encoder.encode(JSON.stringify(args)).byteLength;
                    record(b, 'assigned', performance.now(), { sentBytes });
                    const result = await request(worker, api, args, signal);
                    check(signal);
                    const offset = result.origin - performance.timeOrigin;
                    record(b, 'started', offset + result.started);
                    record(b, 'finished', offset + result.finished, result.initMs !== undefined && result.copyMs !== undefined ? { initMs: result.initMs, copyMs: result.copyMs } : {});
                    accept(b, result.rgba);
                    if (mode === 'static')
                        break;
                }
            }
            finally {
                try {
                    api?.[releaseProxy]();
                }
                finally {
                    worker.terminate();
                }
            }
        };
        try {
            if (mode === 'main' || mode === 'yield') {
                for (const b of bands) {
                    check(signal);
                    record(b, 'assigned');
                    if (useWasm) {
                        const { started, finished, initMs, copyMs, rgba } = this.wasm.render(p, b.start, b.end);
                        record(b, 'started', started);
                        record(b, 'finished', finished, { initMs, copyMs });
                        accept(b, rgba);
                        continue;
                    }
                    record(b, 'started');
                    const rgba = render(p, b.start, b.end);
                    record(b, 'finished');
                    accept(b, rgba);
                    if (mode === 'yield' && b.end < end)
                        await new Promise(resolve => setTimeout(resolve, 0));
                }
            }
            else {
                await Promise.all(Array.from({ length: Math.min(workers, bands.length) }, (_, i) => lane(i + 1)));
            }
            check(signal);
            if (pending.size)
                throw new Error('Missing rows');
        }
        catch (error) {
            const kind = signal.aborted ? 'cancelled' : 'failed';
            run.abort(error);
            for (const b of pending)
                record(b, kind);
            throw error;
        }
        finally {
            if (this.active === run)
                this.active = undefined;
        }
    }
}
