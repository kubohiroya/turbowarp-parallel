import { expose, transfer } from 'comlink';
import { render } from './kernel.js';
const api = {
    calculate(p, start, end, move) {
        const started = performance.now();
        const rgba = render(p, start, end);
        const result = { origin: performance.timeOrigin, started, finished: performance.now(), rgba };
        // Each result owns a fresh buffer; nothing in the worker reuses it after sending.
        return move ? transfer(result, [rgba.buffer]) : result;
    }
};
expose(api);
