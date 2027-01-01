import {describe, expect, it, vi} from 'vitest';
import {assemble, render} from '../src/kernel.js';
import {builtinModules} from '../src/tasks/builtin.js';
import {builtinTasks} from '../src/tasks/builtin-tasks.js';
import {imageTasks} from '../src/tasks/image-tasks.js';
import {numberTasks} from '../src/tasks/number-tasks.js';
import {installWorkerTasks, WORKER_TASKS_PORT} from '../src/tasks/port.js';
import type {TaskRunner} from '../src/tasks/runner.js';
import {runTask, type TaskArrays, type TaskHost} from '../src/worker-kit.js';

const params = {width: 24, height: 16, iterations: 64};
const host = (emit: TaskHost['emit'] = () => undefined, progress: TaskHost['progress'] = () => undefined): TaskHost =>
  ({progress, emit, post: () => undefined, call: () => undefined});
const run = (method: string, data: unknown, arrays: TaskArrays = {}, to = host()) =>
  runTask(builtinTasks, {method, data, arrays, lent: []}, to, new AbortController().signal);

describe('built-in tasks on the main thread', () => {
  it('lists every task', () => {
    expect(builtinModules.map(({id, methods}) => [id, methods])).toEqual([
      ['parallel', Object.keys(builtinTasks)], ['image', Object.keys(imageTasks)], ['numbers', Object.keys(numberTasks)]
    ]);
  });

  it.each(['js', 'wasm'])('computes the same picture in bands with %s', async (engine) => {
    const bands: {start: number; rgba: Uint8ClampedArray}[] = [];
    const response = await run('mandelbrot', {params, rows: 5, engine}, {}, host((_, data, arrays) => {
      bands.push({start: (data as {start: number}).start, rgba: arrays.rgba as Uint8ClampedArray});
    }));
    expect(response.ok).toBe(true);
    expect(bands.map(({start}) => start)).toEqual([0, 5, 10, 15]);
    expect(assemble(params, bands)).toEqual(render(params));
  });

  it('blurs the same way in JavaScript and WebAssembly, and keeps the edge', async () => {
    const [width, height] = [7, 5];
    const pixels = Uint8ClampedArray.from({length: width * height * 4}, (_, at) => (at * 73) % 256);
    for (const times of [0, 1, 4]) {
      const [js, wasm] = await Promise.all(['js', 'wasm'].map(async (engine) => {
        const progress = vi.fn();
        const response = await run('average', {width, height, times, engine}, {pixels: pixels.slice()}, host(undefined, progress));
        if (!response.ok) throw new Error(response.message);
        if (times) expect(progress).toHaveBeenLastCalledWith(times, times);
        return response.arrays.pixels!;
      }));
      expect(wasm).toEqual(js);
      expect(js!.buffer.byteLength).toBe(pixels.length);
      expect(js!.slice(0, width * 4)).toEqual(pixels.slice(0, width * 4));
    }
    const once = await run('average', {width, height, times: 1, engine: 'js'}, {pixels});
    let sum = 0;
    for (const y of [0, 1, 2]) for (const x of [0, 1, 2]) sum += pixels[(y * width + x) * 4]!;
    expect(once.arrays.pixels![(width + 1) * 4]).toBe(Math.floor(sum / 9));
  });

  it('refuses a picture of another size', async () => {
    expect((await run('average', {width: 2, height: 2, times: 1}, {pixels: new Uint8ClampedArray(4)})).ok).toBe(false);
  });
});

describe('the port on the runtime', () => {
  it('is installed once and follows the project', () => {
    const listeners = new Map<string, ((target?: {id: string}) => void)[]>();
    const runtime = {on: (event: string, listener: (target?: {id: string}) => void) => listeners.set(event, [...listeners.get(event) ?? [], listener])};
    const say = (event: string, target?: {id: string}) => listeners.get(event)!.forEach((listener) => listener(target));
    const runner = {register: vi.fn(), has: vi.fn(), submit: vi.fn(), reset: vi.fn(), releaseOwner: vi.fn()};
    const port = installWorkerTasks(runtime, runner as unknown as TaskRunner);
    expect(installWorkerTasks(runtime)).toBe(port);
    expect(runner.register.mock.calls).toEqual(builtinModules.map((module) => [module]));
    say('targetWasRemoved', {id: 'clone'});
    expect(runner.releaseOwner).toHaveBeenCalledWith('clone');
    say('PROJECT_STOP_ALL');
    expect(runner.reset).toHaveBeenCalledOnce();
    say('RUNTIME_DISPOSED');
    expect(runner.reset).toHaveBeenCalledTimes(2);
    // The VM goes on with another project and the same extensions.
    expect(Reflect.get(runtime, WORKER_TASKS_PORT)).toBe(port);
  });
});
