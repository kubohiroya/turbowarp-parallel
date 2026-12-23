import {resolveObjectURL} from 'node:buffer';
import {Worker as Thread} from 'node:worker_threads';
import {afterEach, expect, it, vi} from 'vitest';
import {brightnessBlocks, compileBlocks, evaluateIR, evaluateWorker} from '../src/compute.js';

afterEach(() => {vi.unstubAllGlobals();});

// Run the actual Blob in another JS realm without requiring a browser on CI.
class Bridge {
  thread?: Thread;
  onmessage!: (e: {data: number[]}) => void;
  onerror!: (e: Error) => void;
  constructor(public url: string) {}
  async postMessage(job: unknown) {
    const code = await resolveObjectURL(this.url)!.text();
    const entry = `import {parentPort} from 'node:worker_threads';
      const self = {postMessage: x => parentPort.postMessage(x)};
      ${code}
      parentPort.on('message', data => self.onmessage({data}));`;
    const thread = this.thread = new Thread(new URL('data:text/javascript,' + encodeURIComponent(entry)));
    thread.on('message', data => this.onmessage({data}));
    thread.on('error', this.onerror);
    thread.postMessage(job);
  }
  terminate() { void this.thread?.terminate(); }
}

it.each([-255, -20, 0, 20, 255])('runs the same u8 fixture in JS and Worker for delta %i', async delta => {
  vi.stubGlobal('Worker', Bridge);
  const ir = compileBlocks(brightnessBlocks(delta));
  const pixels = Array.from({length: 256}, (_, i) => i);
  const expected = pixels.map(x => Math.max(0, Math.min(255, x + delta)));
  expect(evaluateIR(ir, pixels)).toEqual(expected);
  expect(await evaluateWorker(ir, pixels)).toEqual(expected);
  expect(pixels[0]).toBe(0);
  expect(evaluateIR(ir, [])).toEqual([]);
});

it('rejects unsupported blocks, extra effects and invalid dependencies at their source', () => {
  for (const op of ['forever', 'DOM', 'setVariable', 'callFunction']) {
    expect(() => compileBlocks([{op:'input'}, {op}])).toThrow('Block 1: unsupported opcode');
  }
  expect(() => compileBlocks([{op:'input', script:'x'}, {op:'output', source:0}])).toThrow('unexpected fields');
  expect(() => compileBlocks([{op:'input'}, {op:'output', source:1}])).toThrow('Block 1: source');
  expect(() => compileBlocks(brightnessBlocks(2.5))).toThrow('Block 1: constant');
  expect(() => compileBlocks(brightnessBlocks(-256))).toThrow('Block 1: constant');
  const blocks = brightnessBlocks();
  blocks[5] = {op:'select', condition:2, yes:3, no:2};
  expect(() => compileBlocks(blocks)).toThrow('Block 5: condition requires bool');
});

it('revalidates serialized types, version, ranges and bounded cost', async () => {
  const ir = compileBlocks(brightnessBlocks());
  expect(() => evaluateIR({...ir, version:2}, [])).toThrow('version');
  expect(() => evaluateIR(ir, [0,256])).toThrow('Pixel 1');
  expect(() => evaluateIR(ir, new Array(1048577))).toThrow('at most');
  expect(() => compileBlocks(new Array(65))).toThrow('64');
  const doubles = Array.from({length:24}, (_, i) => ({op:'add',left:i,right:i}));
  expect(() => compileBlocks([{op:'input'}, ...doubles, {op:'output', source:24}])).toThrow('overflow');
  ir.instructions[1]!.type = 'bool';
  expect(() => evaluateIR(ir, [10])).toThrow('Block 1: expected type i32');
  await expect(evaluateWorker(ir, [10])).rejects.toThrow('Block 1: expected type i32');
});

it('terminates on abort and propagates launch failure without a silent fallback', async () => {
  const terminate = vi.fn();
  vi.stubGlobal('Worker', class {terminate = terminate; postMessage() {}});
  const stop = new AbortController();
  const ir = compileBlocks(brightnessBlocks());
  const task = evaluateWorker(ir, [3], stop.signal);
  stop.abort();
  await expect(task).rejects.toMatchObject({name:'AbortError'});
  expect(terminate).toHaveBeenCalledOnce();
  vi.stubGlobal('Worker', class {constructor() {throw Error('blocked');}});
  await expect(evaluateWorker(ir, [3])).rejects.toThrow('blocked');
});
