import { type Params } from './kernel.js';
type Result = {
    origin: number;
    started: number;
    finished: number;
    rgba: Uint8ClampedArray<ArrayBuffer>;
    initMs?: number;
    copyMs?: number;
};
declare const api: {
    calculate(p: Params, start: number, end: number, move: boolean, useWasm?: boolean): Result;
};
export type WorkerApi = typeof api;
export {};
