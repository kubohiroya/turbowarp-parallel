import {describe, expect, it} from 'vitest';
import {BufferTable} from '../src/tasks/buffers.js';
import {pack} from '../src/tasks/protocol.js';

const code = (action: () => unknown) => {
  try {
    action();
  } catch (error) {
    return (error as {code?: string}).code;
  }
  return undefined;
};

describe('BufferTable', () => {
  it('owns whole buffers and copies parts of one', () => {
    const table = new BufferTable();
    const whole = new Float64Array([1, 2, 3]);
    expect(table.read(table.adopt(whole))).toBe(whole);
    const part = table.adopt(whole.subarray(1));
    expect([...table.read(part)]).toEqual([2, 3]);
    expect(table.read(part).buffer.byteLength).toBe(16);
    expect(table.info(part)).toEqual({state: 'ready', type: 'Float64Array', length: 2, byteLength: 16, location: 'main'});
  });

  it('says what became of an array instead of giving an empty one', () => {
    const table = new BufferTable();
    const [moved, lent, lost] = [1, 2, 3].map((size) => table.adopt(new Uint8Array(size)));
    table.take(moved!);
    table.lend(lent!);
    table.lend(lost!);
    table.lose(lost!);
    expect([moved, lent, lost].map((ref) => code(() => table.read(ref!)))).toEqual(['MOVED', 'LENT', 'LOST']);
    expect(code(() => table.read({$buffer: 'none'}))).toBe('NOT_FOUND');
    expect(table.info(lent!)?.location).toBe('worker');
    table.restore(lent!, new Uint8Array(5));
    expect(table.read(lent!).length).toBe(5);
    expect(table.bytes).toBe(5);
  });

  it('limits all arrays together, and releasing makes room', () => {
    const table = new BufferTable(10);
    const first = table.adopt(new Uint8Array(6), 'a');
    expect(code(() => table.adopt(new Uint8Array(5)))).toBe('LIMIT');
    table.lend(first);
    expect(table.bytes).toBe(6);
    table.releaseOwner('a');
    expect(table.bytes).toBe(0);
    // The task ends later. Its array has nowhere to go.
    table.restore(first, new Uint8Array(6));
    expect([table.bytes, table.info(first)]).toEqual([0, undefined]);
  });

  it('forgets used-up buffers after a while', () => {
    const table = new BufferTable();
    const refs = Array.from({length: 300}, () => table.adopt(new Uint8Array(1)));
    for (const ref of refs) table.take(ref);
    expect([table.count, table.bytes]).toEqual([0, 0]);
    expect(code(() => table.read(refs[0]!))).toBe('NOT_FOUND');
    expect(code(() => table.read(refs[299]!))).toBe('MOVED');
  });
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
