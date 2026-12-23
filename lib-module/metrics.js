export class Metrics {
    constructor(job, targetId, threadId, mode, sink) {
        this.job = job;
        this.targetId = targetId;
        this.threadId = threadId;
        this.mode = mode;
        this.sink = sink;
        this.tasks = new Map();
        this.bytes = 0;
        this.frame = 0;
        this.ms = 0;
    }
    record(e) {
        const t = this.tasks.get(e.task) ?? {};
        Object.assign(t, { start: e.start, end: e.end, worker: e.worker, [e.kind]: e.time });
        if (e.kind === 'received') {
            t.bytes = e.bytes;
            this.bytes += e.bytes;
        }
        if (e.initMs !== undefined) {
            this.initMs = (this.initMs ?? 0) + e.initMs;
            t.initMs = e.initMs;
        }
        if (e.copyMs !== undefined) {
            this.copyMs = (this.copyMs ?? 0) + e.copyMs;
            t.copyMs = e.copyMs;
        }
        this.tasks.set(e.task, t);
        const key = { targetId: this.targetId, name: 'parallel' };
        try {
            if (this.sink?.hasSubscribers(key))
                this.sink.emit({ ...key, threadId: this.threadId, op: 'mark' }, () => ({
                    diff: { version: 1, job: this.job, mode: this.mode, ...e },
                }));
        }
        catch {
            /* A detached viewer cannot interrupt a job. */
        }
    }
    duration(from, to) {
        let sum = 0;
        for (const t of this.tasks.values()) {
            const a = t[from], b = t[to];
            if (a === undefined || b === undefined)
                return '';
            sum += Math.max(0, b - a);
        }
        return this.tasks.size ? sum : '';
    }
}
export function median(times) {
    if (!times.length)
        return '';
    const a = times.slice().sort((x, y) => x - y);
    return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
export function ratio(one, ms, p) {
    return one > 0 && ms > 0 && p > 0 ? one / ms / p : '';
}
