import { type Params } from './kernel.js';
declare const api: {
    calculate(p: Params, start: number, end: number, move: boolean): {
        origin: number;
        started: number;
        finished: number;
        rgba: Uint8ClampedArray<ArrayBuffer>;
    };
};
export type WorkerApi = typeof api;
export {};
