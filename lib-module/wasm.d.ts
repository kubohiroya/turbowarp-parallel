import { type Params } from './kernel.js';
/** One instance per execution realm. Compilation is lazy so CSP can forbid Wasm without breaking JS. */
export declare class WasmKernel {
    private instance;
    clear(): void;
    render(p: Params, start?: number, end?: number): {
        rgba: Uint8ClampedArray<ArrayBuffer>;
        started: number;
        finished: number;
        initMs: number;
        copyMs: number;
    };
}
