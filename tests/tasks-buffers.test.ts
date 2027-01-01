import {describe, expect, it} from 'vitest';
import {buffersOf} from '../src/tasks/buffers.js';
import {pack} from '../src/tasks/protocol.js';
import {arraysOf} from './fixtures/arrays.js';

it('offers what 0.4.0 did, on the arrays that all extensions share', () => {
  const arrays = arraysOf();
  const buffers = buffersOf(arrays);
  const ref = buffers.adopt(new Uint8Array([1, 2]), 'cat');
  expect(buffers.read(ref)).toBe(arrays.read(ref).array);
  expect(buffers.info(ref)).toMatchObject({state: 'ready', length: 2});
  expect([buffers.release(ref), buffers.release(ref), arrays.count]).toEqual([true, false, 0]);
});

describe('pack', () => {
  it('never sends more of a buffer than the array needs', () => {
    const memory = new WebAssembly.Memory({initial: 4});
    const view = new Uint8ClampedArray(memory.buffer as ArrayBuffer, 65536, 100);
    const shared = new Float64Array(8);
    const {arrays, transfers, bytes} = pack({view, left: shared.subarray(0, 4), all: shared, again: shared});
    expect(Object.values(arrays).map(({buffer}) => buffer.byteLength)).toEqual([100, 32, 64, 64]);
    expect(arrays.all).toBe(shared);
    expect([transfers.length, bytes]).toEqual([4, 260]);
    expect(() => structuredClone(arrays, {transfer: transfers})).not.toThrow();
  });
});
