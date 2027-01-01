import {integer, render, validate, type Params} from '../kernel.js';
import {WasmKernel} from '../wasm.js';
import {copyFromMemory, defineTasks, reserveMemory} from '../worker-kit.js';
import averageBytes from './average-bytes.js';
import {average} from './average.js';
import {pictureOf} from './input.js';

interface AverageExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  average(width: number, height: number, times: number): number;
}
const INPUT = 65536;

let mandelbrotWasm: WasmKernel | undefined;
let averageWasm: WebAssembly.Module | undefined;

/** The same functions run in the Worker and, through `runTask`, on the main thread. */
export const builtinTasks = defineTasks({
  /** Emits `band` for every few rows, so the picture can be drawn while it is computed. All rows are in the result, too. */
  async mandelbrot({data}, context) {
    const {params, start = 0, end = params.height, rows = 16, engine = 'js'} =
      data as {params: Params; start?: number; end?: number; rows?: number; engine?: 'js' | 'wasm'};
    validate(params, start, end);
    if (!Number.isInteger(rows) || rows < 1) throw new RangeError('rows must be a whole number from 1');
    const bytes = params.width * 4;
    const all = new Uint8ClampedArray((end - start) * bytes);
    for (let from = start; from < end; from += rows) {
      context.signal.throwIfAborted();
      const to = Math.min(end, from + rows);
      const rgba = engine === 'wasm' ? (mandelbrotWasm ??= new WasmKernel()).render(params, from, to).rgba : render(params, from, to);
      all.set(rgba, (from - start) * bytes);
      await context.emit('band', {start: from, end: to}, {rgba}, {rgba: [to - from, params.width, 4]});
      context.progress(to - start, end - start);
    }
    return {data: {start, end}, arrays: {rgba: all}, shapes: {rgba: [end - start, params.width, 4]}};
  },

  /** Blurs `pixels` in one synchronous loop. The result has the same name, so a lent buffer gets it back. */
  average(input, context) {
    const {times, engine = 'wasm', ...size} = input.data as {width?: number; height?: number; times: number; engine?: 'js' | 'wasm'};
    const {pixels, width, height, shape} = pictureOf(input, 'pixels', size);
    integer(times, 0, 10000, 'times');
    const shapes = {pixels: shape};
    const progress = (done: number) => context.progress(done, times);
    if (engine === 'js') return {arrays: {pixels: average(pixels, width, height, times, progress)}, shapes};
    averageWasm ??= new WebAssembly.Module(averageBytes);
    const {memory, average: run} = new WebAssembly.Instance(averageWasm, {env: {progress}}).exports as AverageExports;
    reserveMemory(memory, INPUT + 2 * pixels.length);
    new Uint8Array(memory.buffer).set(pixels, INPUT);
    const address = run(width, height, times);
    return {arrays: {pixels: copyFromMemory(memory, Uint8ClampedArray, address, pixels.length)}, shapes};
  }
});
