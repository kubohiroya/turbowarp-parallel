/*! Adapted from https://github.com/kubohiroya/vite-react-comlink-worker-assemblyscript-webgpu-boilerplate/blob/1d24921/src/benchmark/js/applyAverageFilterDoubleBuffered.ts
vite-react-comlink-worker-assemblyscript-webgpu-boilerplate is published under the MIT License (MIT).

(c) 2024 Hiroya Kubo

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
import {integer} from '../kernel.js';
import type {TaskArray} from './protocol.js';

export function checkImage(pixels: TaskArray | undefined, width: number, height: number, times: number): asserts pixels is Uint8ClampedArray<ArrayBuffer> {
  integer(width, 1, 4096, 'width');
  integer(height, 1, 4096, 'height');
  integer(times, 0, 10000, 'times');
  if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== width * height * 4) {
    throw new RangeError('pixels must be a Uint8ClampedArray with four numbers for each pixel');
  }
}

/** Replaces every pixel by the mean of its 3×3 neighbourhood, several times. The edge stays as it is. */
export function average(pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, times: number,
  progress: (done: number) => void): Uint8ClampedArray<ArrayBuffer> {
  let from = pixels, to = pixels.slice();
  const row = width * 4;
  for (let time = 1; time <= times; time++) {
    for (let y = 1; y < height - 1; y++) {
      for (let at = y * row + 4; at < (y + 1) * row - 4; at++) {
        let sum = 0;
        for (let line = at - row; line <= at + row; line += row) sum += from[line - 4]! + from[line]! + from[line + 4]!;
        to[at] = Math.floor(sum / 9);
      }
    }
    [from, to] = [to, from];
    progress(time);
  }
  return from;
}
