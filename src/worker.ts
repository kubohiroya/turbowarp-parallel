import {expose, transfer} from 'comlink';
import {render, type Params} from './kernel.js';

const api = {
  calculate(p: Params, start: number, end: number, move: boolean) {
    const started = performance.now();
    const rgba = render(p, start, end);
    const result = {origin: performance.timeOrigin, started, finished: performance.now(), rgba};
    // Each result owns a fresh buffer; nothing in the worker reuses it after sending.
    return move ? transfer(result, [rgba.buffer]) : result;
  }
};

export type WorkerApi = typeof api;
expose(api);
