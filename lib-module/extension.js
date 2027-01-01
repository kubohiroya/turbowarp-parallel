import { runArray, structuredArray } from './arrays.js';
import { brightnessBlocks, compileBlocks, evaluateIR, evaluateWorker } from './compute.js';
import { extensionConfig as config } from './config.js';
import definitions from './block-definitions.json' with { type: 'json' };
import { Pool } from './pool.js';
import { validate } from './kernel.js';
import { Metrics, median, ratio } from './metrics.js';
import { WasmKernel } from './wasm.js';
import { renderGPU } from './gpu.js';
import { observe } from './viewer.js';
import { installWorkerTasks } from './tasks/port.js';
import { TaskBlocks } from './tasks/blocks.js';
import { isJapanese, japaneseMenuTexts } from './japanese-labels.js';
export class ParallelExtension extends TaskBlocks {
    constructor(scratch) {
        super(scratch);
        this.scratch = scratch;
        this.jobs = new Map();
        this.ids = new WeakMap();
        this.events = new WeakMap();
        this.seq = 0;
        this.wasm = new WasmKernel();
        this.threads = new WeakMap();
        this.runtime = scratch.vm?.runtime;
        for (const name of ['PROJECT_STOP_ALL', 'PROJECT_LOADED', 'RUNTIME_DISPOSED'])
            this.runtime?.on?.(name, () => this.reset());
        if (this.runtime)
            installWorkerTasks(this.runtime);
    }
    connectTrace(port) {
        this.port = port;
    }
    // Only one advanced exercise can publish a result at a time.
    async compare(task) {
        this.experiment?.abort();
        const controller = new AbortController();
        this.experiment = controller;
        try {
            const result = await task(controller.signal);
            if (controller.signal.aborted)
                return '';
            return JSON.stringify(result);
        }
        catch (error) {
            return controller.signal.aborted ? '' : JSON.stringify({ error: String(error) });
        }
        finally {
            if (this.experiment === controller)
                this.experiment = undefined;
        }
    }
    arrayCompare(a, util) {
        return this.compare(async (signal) => {
            if (!this.runtime)
                throw Error('Runtime unavailable');
            const read = await structuredArray(this.runtime, util.target, String(a.NAME), signal);
            const workers = Number(a.COUNT);
            if (a.OP === 'sum')
                return runArray(read, { operation: 'sum', workers }, signal);
            if (a.OP !== 'brightness')
                throw Error('Expected sum or brightness');
            return runArray(read, { operation: 'brightness', delta: Number(a.DELTA), workers }, signal);
        });
    }
    computeCompare(a) {
        return this.compare(async (signal) => {
            const source = String(a.PIXELS);
            if (source.length > 1000000)
                throw Error('Input too large');
            const pixels = JSON.parse(source);
            const ir = compileBlocks(brightnessBlocks(Number(a.DELTA)));
            const sequential = evaluateIR(ir, pixels);
            const parallel = await evaluateWorker(ir, pixels, signal);
            return { sequential, parallel };
        });
    }
    reset() {
        this.resetTasks();
        this.experiment?.abort();
        for (const j of this.jobs.values()) {
            j.pool.cancel();
            j.abort.abort();
        }
        this.wasm.clear();
        this.closeView?.();
        this.closeView = undefined;
        this.jobs.clear();
        this.overlay?.remove();
        this.overlay = undefined;
        this.events = new WeakMap();
        this.ids = new WeakMap();
    }
    getInfo() {
        const japanese = isJapanese(this.scratch.translate);
        const label = (b) => (japanese ? b.ja : undefined) ?? this.scratch.translate(b.text);
        this.registerEventMenu();
        return {
            id: config.id,
            name: this.scratch.translate(definitions.extensionName),
            docsURI: config.docsURI,
            blockIconURI: config.blockIconURI,
            blocks: definitions.blocks.map((b) => ({
                opcode: b.opcode,
                blockType: b.blockType === 'HAT' ? 'event' : this.scratch.BlockType[b.blockType],
                text: label(b),
                isEdgeActivated: false,
                shouldRestartExistingThreads: false,
                arguments: Object.fromEntries(Object.entries(b.arguments).map(([key, a]) => [
                    key,
                    { ...a, type: this.scratch.ArgumentType[a.type] },
                ])),
            })),
            menus: Object.fromEntries(Object.entries(definitions.menus).map(([name, { acceptReporters, items }]) => [
                name,
                {
                    acceptReporters,
                    items: typeof items === 'string' ? items : items.map(({ text, value }) => ({
                        value, text: (japanese ? japaneseMenuTexts[text] : undefined) ?? this.scratch.translate(text),
                    })),
                },
            ])),
        };
    }
    available(a) {
        const name = String(a.NAME);
        if (name === 'gpu')
            return globalThis.navigator && 'gpu' in navigator ? 'probe on run' : 'WebGPU unavailable';
        if (['wasm-main', 'wasm-static', 'wasm-dynamic'].includes(name)) {
            if (typeof WebAssembly === 'undefined')
                return 'WebAssembly unavailable';
            if (name !== 'wasm-main' && typeof Worker === 'undefined')
                return 'Worker unavailable';
            return 'probe on run';
        }
        switch (name) {
            case 'main':
            case 'yield':
                return 'yes';
            case 'static':
            case 'dynamic':
                return typeof Worker === 'function' ? 'probe on run' : 'Worker unavailable';
            default:
                return 'unsupported';
        }
    }
    cores() {
        return globalThis.navigator?.hardwareConcurrency ?? 1;
    }
    last(_, u) {
        return this.ids.get(u.thread) ?? 0;
    }
    eventJob(_, u) {
        return this.events.get(u.thread) ?? 0;
    }
    find(a, u) {
        const j = this.jobs.get(a.ID === 'last' ? this.last(a, u) : Number(a.ID));
        return j?.owner === u.target.id ? j : undefined;
    }
    notify(name, j, target) {
        for (const thread of this.runtime?.startHats?.(config.id + '_' + name, {}, target) ?? [])
            this.events.set(thread, j.id);
    }
    submit(a, u) {
        const { thread, target } = u;
        const owner = target.id, id = ++this.seq;
        this.ids.set(thread, id);
        if (!this.threads.has(thread))
            this.threads.set(thread, 'script-' + id);
        const mode = String(a.MODE), size = Number(a.SIZE), iterations = Number(a.ITER);
        const start = Number(a.FROM), end = Number(a.TO) === -1 ? size : Number(a.TO);
        const count = ['main', 'yield', 'wasm-main', 'gpu'].includes(mode) ? 0 : Number(a.COUNT);
        const key = JSON.stringify([size, iterations, start, end]);
        const metrics = new Metrics(id, owner, this.threads.get(thread), mode, this.port);
        const pool = new Pool(this.wasm);
        const j = {
            id,
            owner,
            mode,
            size,
            count,
            key,
            start,
            end,
            pool,
            abort: new AbortController(),
            metrics,
            series: JSON.stringify([key, mode, a.ROWS, a.SEND]),
            state: 'running',
            error: '',
            image: new Uint8ClampedArray(),
            rows: 0,
            done: Promise.resolve(),
        };
        if (this.jobs.size >= 16) {
            const old = [...this.jobs.values()].find((x) => x.state !== 'running');
            if (!old) {
                this.ids.set(thread, 0);
                return;
            }
            this.jobs.delete(old.id);
        }
        const others = [...this.jobs.values()].filter((x) => x.state === 'running');
        this.jobs.set(id, j);
        const p = { width: size, height: size, iterations };
        const then = performance.now();
        let frame = 0, prev = then;
        const tick = () => {
            const t = performance.now();
            metrics.frame = Math.max(metrics.frame, t - prev);
            prev = t;
            frame = requestAnimationFrame(tick);
        };
        j.done = (async () => {
            try {
                validate(p, start, end);
                if (!['copy', 'transfer'].includes(String(a.SEND)))
                    throw Error('Use copy or transfer');
                if (others.reduce((s, x) => s + x.count, 0) + count > 8)
                    throw Error('Maximum eight active Workers');
                if ((mode === 'main' || mode === 'wasm-main') && size * size * iterations > 2700000000)
                    throw Error('Reduce main workload');
                j.image = new Uint8ClampedArray(size * size * 4);
                if (typeof requestAnimationFrame === 'function')
                    frame = requestAnimationFrame(tick);
                if (mode === 'gpu') {
                    const info = { worker: 0, task: 1, start, end, bytes: (end - start) * size * 4 };
                    const before = performance.now();
                    metrics.record({ ...info, kind: 'queued', time: before });
                    metrics.record({ ...info, kind: 'assigned', time: before });
                    try {
                        const { rgba, ...timing } = await renderGPU(p, start, end, j.abort.signal);
                        j.abort.signal.throwIfAborted();
                        j.gpu = timing;
                        const t = before + timing.gpuInit + timing.gpuUpload;
                        metrics.record({ ...info, kind: 'started', time: t });
                        metrics.record({ ...info, kind: 'finished', time: t + timing.gpuCompute });
                        metrics.record({ ...info, kind: 'received', time: performance.now() });
                        j.image.set(rgba, start * size * 4);
                        j.rows = end - start;
                        metrics.record({ ...info, kind: 'drawn', time: performance.now() });
                    }
                    catch (err) {
                        metrics.record({
                            ...info,
                            kind: j.abort.signal.aborted ? 'cancelled' : 'failed',
                            time: performance.now(),
                        });
                        throw err;
                    }
                }
                else
                    await pool.run(p, {
                        mode: mode,
                        workers: ['main', 'yield', 'wasm-main'].includes(mode) ? 1 : count,
                        rows: Number(a.ROWS),
                        transfer: a.SEND === 'transfer',
                    }, (row, pixels) => {
                        j.image.set(pixels, row * size * 4);
                        j.rows += pixels.length / (size * 4);
                    }, (e) => metrics.record(e), [start, end]);
                j.state = 'done';
            }
            catch (err) {
                j.error = String(err);
                j.state = err instanceof Error && err.name === 'AbortError' ? 'cancelled' : 'failed';
            }
            finally {
                metrics.ms = performance.now() - then;
                if (frame) {
                    cancelAnimationFrame(frame);
                    metrics.frame = Math.max(metrics.frame, performance.now() - prev);
                }
            }
            await Promise.resolve();
            if (!this.jobs.has(id))
                return;
            if (j.state !== 'cancelled')
                this.notify(j.state === 'done' ? 'completed' : 'failed', j, target);
            this.notify('idle', j, target);
            if (![...this.jobs.values()].some((x) => x.owner === owner && x.state === 'running'))
                this.notify('allDone', j, target);
        })();
    }
    waitJob(a, u) {
        return this.find(a, u)?.done;
    }
    async waitAll(_, u) {
        await Promise.all([...this.jobs.values()].filter((j) => j.owner === u.target.id).map((j) => j.done));
    }
    abort(a, u) {
        const job = this.find(a, u);
        if (job?.state === 'running') {
            job.abort.abort();
            job.pool.cancel();
        }
    }
    task(a, u) {
        const t = this.find(a, u)?.metrics.tasks.get(Number(a.TASK));
        return t && Object.hasOwn(t, String(a.FIELD)) ? t[String(a.FIELD)] : '';
    }
    metric(a, u) {
        const j = this.find(a, u);
        if (!j)
            return 'unknown job';
        const m = j.metrics;
        const same = [...this.jobs.values()].filter((x) => x.owner === j.owner && x.key === j.key && x.state === 'done');
        switch (a.FIELD) {
            case 'gpuInit':
            case 'gpuUpload':
            case 'gpuCompute':
            case 'gpuReadback':
                return j.gpu?.[a.FIELD] ?? '';
            case 'wasmInit':
                return m.initMs ?? '';
            case 'wasmCopy':
                return m.copyMs ?? '';
            case 'display':
                return j.display ?? '';
            case 'withDisplay':
                return j.display === undefined ? '' : m.ms + j.display;
            case 'mismatch':
            case 'firstMismatch': {
                const ref = same.find((x) => x.mode === 'main');
                if (!ref || j.state !== 'done')
                    return '';
                let count = 0;
                for (let i = j.start * j.size * 4; i < j.end * j.size * 4; i += 4) {
                    if (ref.image[i] !== j.image[i] ||
                        ref.image[i + 1] !== j.image[i + 1] ||
                        ref.image[i + 2] !== j.image[i + 2]) {
                        if (a.FIELD === 'firstMismatch')
                            return [(i / 4) % j.size, Math.floor(i / 4 / j.size)].join(',');
                        count++;
                    }
                }
                return a.FIELD === 'mismatch' ? count : '';
            }
            case 'state':
                return j.state;
            case 'error':
                return j.error;
            case 'requested':
                return j.mode;
            case 'actual':
                return j.rows ? j.mode : '';
            case 'ms':
                return j.state === 'done' ? Math.round(m.ms * 100) / 100 : '';
            case 'sentBytes':
                return m.sentBytes;
            case 'receivedBytes':
                return m.receivedBytes;
            case 'bytes':
                return j.count || j.mode === 'gpu' ? m.bytes : 0;
            case 'frame':
                return m.frame || '';
            case 'workers':
                return new Set([...m.tasks.values()].map((t) => t.worker).filter(Boolean)).size;
            case 'tasks':
                return m.tasks.size;
            case 'progress':
                return Math.round((100 * j.rows) / (j.end - j.start)) || 0;
            case 'compute':
                return m.duration('started', 'finished');
            case 'wait':
                return m.duration('queued', 'assigned');
            case 'roundtrip':
                return m.duration('assigned', 'received');
            case 'draw':
                return m.duration('received', 'drawn');
            case 'median':
                return median(same.filter((x) => x.count === j.count && x.series === j.series).map((x) => x.metrics.ms));
            case 'speedup':
            case 'efficiency': {
                const base = same.filter((x) => x.count === 1 && x.mode === j.mode && x.series === j.series).at(-1);
                return base ? ratio(base.metrics.ms, m.ms, a.FIELD === 'efficiency' ? j.count : 1) : '';
            }
            case 'match': {
                const ref = same.find((x) => x.mode === 'main');
                return ref && j.state === 'done' ? (ref.image.every((v, i) => v === j.image[i]) ? 'yes' : 'no') : '';
            }
            default:
                return '';
        }
    }
    pixel(a, u) {
        const j = this.find(a, u), x = Number(a.X), y = Number(a.Y);
        if (!j ||
            j.state !== 'done' ||
            ![x, y].every(Number.isInteger) ||
            x < 0 ||
            x >= j.size ||
            y < j.start ||
            y >= j.end)
            return '';
        const i = (y * j.size + x) * 4;
        return j.image[i] * 65536 + j.image[i + 1] * 256 + j.image[i + 2];
    }
    inspect(a, u) {
        this.openView(a, u, true);
    }
    panel(a, u) {
        this.openView(a, u, false);
    }
    openView(a, u, stage) {
        const j = this.find(a, u);
        if (!j || typeof document === 'undefined')
            return;
        const parent = this.scratch.renderer?.canvas
            .parentElement;
        const main = [...this.jobs.values()].find((x) => x.mode === 'main' && x.key === j.key && x.owner === j.owner && x.state === 'done');
        this.closeView?.();
        this.closeView = observe(stage && parent ? parent : document.body, j, main && j.metrics.ms ? '逐次比 ' + (main.metrics.ms / j.metrics.ms).toFixed(2) + '倍' : '逐次比 —', Boolean(stage && parent));
    }
    show(a, u) {
        const j = this.find(a, u);
        if (!j || j.state !== 'done')
            return;
        const before = performance.now();
        const canvas = this.overlay ?? document.createElement('canvas');
        canvas.width = canvas.height = j.size;
        canvas.getContext('2d')?.putImageData(new ImageData(j.image, j.size), 0, 0);
        const renderer = this.scratch.renderer;
        const host = renderer?.canvas.parentElement;
        if (host) {
            canvas.style.cssText = 'position:absolute;right:3%;top:23%;width:49%;pointer-events:none';
            host.append(canvas);
            this.overlay = canvas;
            j.display = performance.now() - before;
        }
    }
}
