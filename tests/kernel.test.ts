import {createHash} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {assemble, benchmark, classroom, colorize, counts, render} from '../src/kernel.js';

describe('Mandelbrot reference', () => {
  // Captured using calculateRow on each y in the MIT reference cited by kernel.ts.
  it.each([
    [classroom, '93585435ff3dfb0dea899cedc83f222785ed5205f3128a169196bc03677a0b3f'],
    [benchmark, 'f2b8bc66c0e1fa0575121082593bb67f003eac1669fb5537e1d05ba141327ea6']
  ] as const)('matches reference RGBA for %j', (p, hash) => {
    expect(createHash('sha256').update(render(p)).digest('hex')).toBe(hash);
  }, 30000);

  it('separates escape count and palette', () => {
    const values = counts({width: 3, height: 2, iterations: 32});
    expect([...values]).toEqual([1, 3, 3, 32, 32, 32]);
    expect([...colorize(new Uint16Array([1, 32]), 32)]).toEqual([12, 6, 3, 255, 0, 0, 0, 255]);
  });

  it('composes non-square images in reverse order and detects missing, overlapping or invalid rows', () => {
    const p = {width: 9, height: 7, iterations: 20};
    const first = {start: 0, rgba: render(p, 0, 6)};
    const last = {start: 6, rgba: render(p, 6)};
    expect(assemble(p, [last, first])).toEqual(render(p));
    expect(() => assemble(p, [last])).toThrow('Missing');
    expect(() => assemble(p, [first, last, first])).toThrow('Duplicate');
    expect(() => render(p, -1)).toThrow(RangeError);
    expect(() => render(p, 7)).toThrow(RangeError);
    expect(() => render(p, 1, 1)).toThrow(RangeError);
    expect(() => render({...p, iterations: 4097})).toThrow(RangeError);
    expect(() => render({...p, minX: 2})).toThrow(RangeError);
    expect(() => render({...p, width: Infinity})).toThrow(RangeError);
  });
});
