import { type Params } from './kernel.js';
/** Each render owns its device. Times are host wall-clock intervals including queue waits. */
export declare function renderGPU(p: Params, start: number, end: number, signal: AbortSignal): Promise<{
    rgba: Uint8ClampedArray<ArrayBuffer>;
    gpuInit: number;
    gpuUpload: number;
    gpuCompute: number;
    gpuReadback: number;
}>;
