/*! Adapted from https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu/blob/1e2c298d597e73099a5b82afee1a232abe367606/src/mandelbrot.ts
benchmark-webworker-wasm-webgpu is published under the MIT License (MIT).

(c) 2025 Hiroya Kubo

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

/** Pixel coordinates always refer to the entire image, even for a single row. */
export interface Params {
  width: number;
  height: number;
  iterations: number;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
}

export const benchmark = {width: 800, height: 800, iterations: 4096};
export const classroom = {width: 240, height: 180, iterations: 128};

export function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer in [${min}, ${max}]`);
  }
}

export function validate(p: Params, start: number, end: number): void {
  integer(p.width, 1, 1024, 'width');
  integer(p.height, 1, 1024, 'height');
  integer(p.iterations, 1, 4096, 'iterations');
  integer(start, 0, p.height - 1, 'start');
  integer(end, start + 1, p.height, 'end');
  const {minX = -2, maxX = 1, minY = -1.2, maxY = 1.2} = p;
  if (![minX, maxX, minY, maxY, maxX - minX, maxY - minY].every(Number.isFinite)
    || maxX <= minX || maxY <= minY) throw new RangeError('Invalid complex plane bounds');
}

export function counts(p: Params, start = 0, end = p.height): Uint16Array {
  validate(p, start, end);
  const {width, height, iterations, minX = -2, maxX = 1, minY = -1.2, maxY = 1.2} = p;
  const result = new Uint16Array(width * (end - start));
  let index = 0;
  for (let row = start; row < end; row++) {
    const cy = minY + (maxY - minY) * row / height;
    for (let column = 0; column < width; column++) {
      const cx = minX + (maxX - minX) * column / width;
      let x = 0, y = 0, n = 0;
      while (n < iterations && x * x + y * y <= 4) {
        const next = x * x - y * y + cx;
        y = 2 * x * y + cy;
        x = next;
        n++;
      }
      result[index++] = n;
    }
  }
  return result;
}

export function colorize(values: Uint16Array, iterations: number): Uint8ClampedArray<ArrayBuffer> {
  const result = new Uint8ClampedArray(4 * values.length);
  let i = 0;
  for (const value of values) {
    const red = value === iterations ? 0 : (value * 12) % 256;
    result[i++] = red;
    result[i++] = red >> 1;
    result[i++] = red >> 2;
    result[i++] = 255;
  }
  return result;
}

export function render(p: Params, start = 0, end = p.height) {
  return colorize(counts(p, start, end), p.iterations);
}

/** For explicit task submissions, accept out-of-order bands but never silently fill gaps. */
export function assemble(p: Params, bands: Iterable<{start: number; rgba: Uint8ClampedArray}>) {
  validate(p, 0, p.height);
  const pixels = new Uint8ClampedArray(p.width * p.height * 4);
  const present = new Uint8Array(p.height);
  for (const {start, rgba} of bands) {
    const end = start + rgba.length / (p.width * 4);
    validate(p, start, end);
    if (present.subarray(start, end).includes(1)) throw new Error('Duplicate rows');
    pixels.set(rgba, start * p.width * 4);
    present.fill(1, start, end);
  }
  if (present.includes(0)) throw new Error('Missing rows');
  return pixels;
}
