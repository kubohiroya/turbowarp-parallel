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
export declare const benchmark: {
    width: number;
    height: number;
    iterations: number;
};
export declare const classroom: {
    width: number;
    height: number;
    iterations: number;
};
export declare function integer(value: number, min: number, max: number, name: string): void;
export declare function validate(p: Params, start: number, end: number): void;
export declare function counts(p: Params, start?: number, end?: number): Uint16Array;
export declare function colorize(values: Uint16Array, iterations: number): Uint8ClampedArray<ArrayBuffer>;
export declare function render(p: Params, start?: number, end?: number): Uint8ClampedArray<ArrayBuffer>;
/** For explicit task submissions, accept out-of-order bands but never silently fill gaps. */
export declare function assemble(p: Params, bands: Iterable<{
    start: number;
    rgba: Uint8ClampedArray;
}>): Uint8ClampedArray<ArrayBuffer>;
