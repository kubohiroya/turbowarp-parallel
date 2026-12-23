import {expose, transfer} from 'comlink';
import {render, type Params} from './kernel.js';

import {WasmKernel} from './wasm.js';

type Result = {
  origin: number;
  started: number;
  finished: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
  initMs?: number;
  copyMs?: number;
};

const wasm = new WasmKernel();
const api = {
  calculate(p: Params, start: number, end: number, move: boolean, useWasm = false): Result {
    if (useWasm) {
      const result = {origin: performance.timeOrigin, ...wasm.render(p, start, end)};
      return move ? transfer(result, [result.rgba.buffer]) : result;
    }
    const started = performance.now();
    const rgba = render(p, start, end);
    const result = {origin: performance.timeOrigin, started, finished: performance.now(), rgba};
    // Each result owns a fresh buffer; nothing in the worker reuses it after sending.
    return move ? transfer(result, [rgba.buffer]) : result;
  }
};

export type WorkerApi = typeof api;
expose(api);
