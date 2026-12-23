import type { PoolEvent } from './pool.js';

// Structurally compatible with TraceSession at turbowarp-algorithm-trace 309f4f0.
export interface TracePort {
  hasSubscribers(source: { targetId: string; name: string }): boolean;
  emit(
    header: { targetId: string; threadId: string; name: string; op: 'mark' },
    detail: () => { diff: unknown },
  ): void;
}
type Times = Record<string, number>;
export class Metrics {
  tasks = new Map<number, Times>();
  initMs?: number;
  copyMs?: number;
  bytes = 0;
  sentBytes = 0;
  receivedBytes = 0;
  frame = 0;
  ms = 0;
  constructor(
    readonly job: number,
    readonly targetId: string,
    readonly threadId: string,
    readonly mode: string,
    readonly sink?: TracePort,
  ) {}
  record(e: PoolEvent) {
    const t: Times = this.tasks.get(e.task) ?? { sentBytes: 0, receivedBytes: 0 };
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
    } catch {
      /* A detached viewer cannot interrupt a job. */
    }
  }
  duration(from: string, to: string) {
    let sum = 0;
    for (const t of this.tasks.values()) {
      const a = t[from],
        b = t[to];
      if (a === undefined || b === undefined) return '';
      sum += Math.max(0, b - a);
    }
    return this.tasks.size ? sum : '';
  }
}
export function median(times: number[]) {
  if (!times.length) return '';
  const a = times.slice().sort((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)]! + a[Math.floor(a.length / 2)]!) / 2;
}
export function ratio(one: number, ms: number, p: number) {
  return one > 0 && ms > 0 && p > 0 ? one / ms / p : '';
}
