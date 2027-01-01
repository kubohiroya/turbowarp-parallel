/*! Adapted from https://github.com/kubohiroya/vite-react-comlink-worker-assemblyscript-webgpu-boilerplate/blob/1d24921/src/as/assembly/asApplyAverageFilter.ts
vite-react-comlink-worker-assemblyscript-webgpu-boilerplate is published under the MIT License (MIT).

(c) 2024 Hiroya Kubo

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

// @ts-expect-error: a decorator of AssemblyScript
@external("env", "progress")
declare function progress(done: i32): void;

// The input starts after the first page, and a second image of the same size follows it. Returns where the result is.
export function average(width: i32, height: i32, times: i32): usize {
  const row: usize = <usize>width * 4, size: usize = row * height;
  let from: usize = 65536, to: usize = from + size;
  memory.copy(to, from, size);
  for (let time = 1; time <= times; ++time) {
    for (let y = 1; y < height - 1; ++y) {
      const end: usize = (y + 1) * row - 4;
      for (let at: usize = y * row + 4; at < end; ++at) {
        const middle = from + at;
        let sum: u32 = 0;
        for (let line = middle - row; line <= middle + row; line += row) {
          sum += <u32>load<u8>(line - 4) + load<u8>(line) + load<u8>(line + 4);
        }
        store<u8>(to + at, <u8>(sum / 9));
      }
    }
    const other = from;
    from = to;
    to = other;
    progress(time);
  }
  return from;
}
