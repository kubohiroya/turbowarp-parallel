import {afterEach, expect, it, vi} from 'vitest';
import {render} from '../src/kernel.js';
import {WasmKernel} from '../src/wasm.js';
import {Pool, type PoolEvent} from '../src/pool.js';

const p = {width: 257, height: 193, iterations: 127, minX: -1.61, maxX: 0.03, minY: -0.31, maxY: 0.47};
const options = {workers: 1, rows: 10, transfer: false, mode: 'wasm-main'} as const;

afterEach(() => vi.unstubAllGlobals());

it('reacquires views after growing and never transfers the Wasm memory', () => {
  const kernel = new WasmKernel();
  const small = kernel.render(p, 11, 12).rgba;
  const large = kernel.render(p, 1, 192).rgba;
  expect(small).toEqual(render(p, 11, 12));
  const moved = structuredClone(large, {transfer: [large.buffer]});
  expect(large.byteLength).toBe(0);
  expect(Buffer.from(moved)).toEqual(Buffer.from(render(p, 1, 192)));
  expect(kernel.render(p, 192).rgba).toEqual(render(p, 192));
  expect(() => kernel.render(p, 0, 194)).toThrow(RangeError);
});

it('reports compute and separate setup and copy timings', async () => {
  const events: PoolEvent[] = [];
  const pool = new Pool();
  const result = vi.fn();
  await pool.run(p, options, result, e => events.push(e), [178, 193]);
  expect(result).toHaveBeenCalledWith(178, render(p, 178));
  const finished = events.find(e => e.kind === 'finished')!;
  expect(finished.initMs).toBeGreaterThanOrEqual(0);
  expect(finished.copyMs).toBeGreaterThanOrEqual(0);
  expect(finished.time).toBeGreaterThanOrEqual(events.find(e => e.kind === 'started')!.time);
});

it('reuses the instance until cancellation, fails explicitly when disabled and leaves JS usable', async () => {
  const pool = new Pool();
  const result = vi.fn();
  const run = () => pool.run(p, options, result, vi.fn(), [0, 1]);
  await run();
  vi.stubGlobal('WebAssembly', undefined);
  await run();
  pool.cancel();
  await expect(run()).rejects.toThrow('WebAssembly unavailable');
  await pool.run(p, {...options, mode: 'main'}, result, vi.fn(), [0, 1]);
  expect(result).toHaveBeenCalledTimes(3);
});
