import type { PoolEvent } from './pool.js';
export interface TracePort {
    hasSubscribers(source: {
        targetId: string;
        name: string;
    }): boolean;
    emit(header: {
        targetId: string;
        threadId: string;
        name: string;
        op: 'mark';
    }, detail: () => {
        diff: unknown;
    }): void;
}
type Times = Record<string, number>;
export declare class Metrics {
    readonly job: number;
    readonly targetId: string;
    readonly threadId: string;
    readonly mode: string;
    readonly sink?: TracePort | undefined;
    tasks: Map<number, Times>;
    initMs?: number;
    copyMs?: number;
    bytes: number;
    sentBytes: number;
    receivedBytes: number;
    frame: number;
    ms: number;
    constructor(job: number, targetId: string, threadId: string, mode: string, sink?: TracePort | undefined);
    record(e: PoolEvent): void;
    duration(from: string, to: string): number | "";
}
export declare function median(times: number[]): number | "";
export declare function ratio(one: number, ms: number, p: number): number | "";
export {};
