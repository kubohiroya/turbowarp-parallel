import {validate, type Params} from './kernel.js';
import bytes from './wasm-bytes.js';

interface KernelExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  render(width: number, height: number, limit: number, start: number, end: number,
    minX: number, maxX: number, minY: number, maxY: number): void;
}

const page = 65536;

/** One instance per execution realm. Compilation is lazy so CSP can forbid Wasm without breaking JS. */
export class WasmKernel {
  private instance: KernelExports | undefined;

  clear() {
    this.instance = undefined;
  }

  render(p: Params, start = 0, end = p.height) {
    validate(p, start, end);
    const length = 4 * p.width * (end - start);
    const before = performance.now();
    try {
      this.instance ??= new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as KernelExports;
      const memory = this.instance.memory;
      const extra = Math.ceil((page + length - memory.buffer.byteLength) / page);
      if (extra > 0) memory.grow(extra);
    } catch (error) {
      throw new Error(`WebAssembly unavailable: ${String(error)}`);
    }
    const started = performance.now();
    this.instance.render(p.width, p.height, p.iterations, start, end,
      p.minX ?? -2, p.maxX ?? 1, p.minY ?? -1.2, p.maxY ?? 1.2);
    const finished = performance.now();
    // Reacquire after growth and copy once. The Wasm buffer must never be transferred.
    const rgba = new Uint8ClampedArray(this.instance.memory.buffer, page, length).slice();
    return {rgba, started, finished, initMs: started - before, copyMs: performance.now() - finished};
  }
}
