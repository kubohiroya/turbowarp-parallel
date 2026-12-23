export class Metrics {
    constructor(job, targetId, threadId, mode, sink) {
        this.job = job;
        this.targetId = targetId;
        this.threadId = threadId;
        this.mode = mode;
        this.sink = sink;
        this.tasks = new Map();
        this.bytes = 0;
        this.sentBytes = 0;
        this.receivedBytes = 0;
        this.frame = 0;
        this.ms = 0;
    }
    record(e) {
        const t = this.tasks.get(e.task) ?? { sentBytes: 0, receivedBytes: 0 };
        const sentBytes = e.sentBytes ?? 0;
        const receivedBytes = e.receivedBytes ?? 0;
        this.sentBytes += sentBytes;
        this.receivedBytes += receivedBytes;
        t.sentBytes = (t.sentBytes ?? 0) + sentBytes;
        t.receivedBytes = (t.receivedBytes ?? 0) + receivedBytes;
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
                    diff: { version: 2, job: this.job, mode: this.mode, ...e, sentBytes, receivedBytes },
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
