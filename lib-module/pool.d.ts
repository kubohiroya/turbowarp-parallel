import { type Params } from './kernel.js';
import { WasmKernel } from './wasm.js';
export interface Options {
    workers: number;
    rows: number;
    mode: 'main' | 'yield' | 'static' | 'dynamic' | 'wasm-main' | 'wasm-static' | 'wasm-dynamic';
    transfer: boolean;
}
interface Band {
    task: number;
    worker: number;
    start: number;
    end: number;
}
export interface PoolEvent extends Band {
    kind: 'queued' | 'assigned' | 'started' | 'finished' | 'received' | 'drawn' | 'cancelled' | 'failed';
    /** Milliseconds relative to the host's performance.timeOrigin. */
    time: number;
    /** Size of this task's output, not a cumulative counter. */
    bytes: number;
    /** Directional payload deltas, counted only on assignment / successful receipt. */
    sentBytes?: number;
    receivedBytes?: number;
    transport?: 'copy' | 'transfer';
    /** Per-band Wasm setup and output copy, excluded from the compute interval. */
    initMs?: number;
    copyMs?: number;
}
export declare class Pool {
    private readonly wasm;
    constructor(wasm?: WasmKernel);
    private active;
    cancel(): void;
    run(params: Params, options: Options, onRow: (start: number, rgba: Uint8ClampedArray<ArrayBuffer>) => void, emit: (event: PoolEvent) => void, [start, end]?: [number, number]): Promise<void>;
}
export {};
