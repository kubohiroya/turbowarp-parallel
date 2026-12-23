"use strict";
var gpuLab = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // tests/gpu-cases.mjs
  var gpu_cases_exports = {};
  __export(gpu_cases_exports, {
    classify: () => classify,
    measure: () => measure
  });

  // src/kernel.ts
  var classroom = { width: 240, height: 180, iterations: 128 };
  function integer(value, min, max, name) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new RangeError(`${name} must be an integer in [${min}, ${max}]`);
    }
  }
  function validate(p, start, end) {
    integer(p.width, 1, 1024, "width");
    integer(p.height, 1, 1024, "height");
    integer(p.iterations, 1, 4096, "iterations");
    integer(start, 0, p.height - 1, "start");
    integer(end, start + 1, p.height, "end");
    const { minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
    if (![minX, maxX, minY, maxY, maxX - minX, maxY - minY].every(Number.isFinite) || maxX <= minX || maxY <= minY) throw new RangeError("Invalid complex plane bounds");
  }
  function counts(p, start = 0, end = p.height) {
    validate(p, start, end);
    const { width, height, iterations, minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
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
  function colorize(values, iterations) {
    const result = new Uint8ClampedArray(4 * values.length);
    let i = 0;
    for (const value of values) {
      const red = value === iterations ? 0 : value * 12 % 256;
      result[i++] = red;
      result[i++] = red >> 1;
      result[i++] = red >> 2;
      result[i++] = 255;
    }
    return result;
  }
  function render(p, start = 0, end = p.height) {
    return colorize(counts(p, start, end), p.iterations);
  }

  // src/gpu.ts
  var MAP_READ = 1;
  var COPY_SRC = 4;
  var COPY_DST = 8;
  var UNIFORM = 64;
  var STORAGE = 128;
  var shader = `
struct Region {
  width: u32, height: u32, first: u32, rows: u32,
  iterations: u32, minX: f32, minY: f32, spanX: f32, spanY: f32,
}
@group(0) @binding(0) var<uniform> p: Region;
@group(0) @binding(1) var<storage, read_write> pixels: array<u32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= p.width || id.y >= p.rows) { return; }
  let cx = p.minX + p.spanX * f32(id.x) / f32(p.width);
  let cy = p.minY + p.spanY * f32(p.first + id.y) / f32(p.height);
  var x = 0.0f;
  var y = 0.0f;
  var n = 0u;
  while (n < p.iterations && x*x + y*y <= 4.0) {
    let next = x*x - y*y + cx;
    y = 2.0*x*y + cy;
    x = next;
    n++;
  }
  let red = select((n * 12u) & 255u, 0u, n == p.iterations);
  pixels[id.y * p.width + id.x] =
    red | ((red >> 1u) << 8u) | ((red >> 2u) << 16u) | 0xff000000u;
}`;
  function acquire(request, signal, discard) {
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      request.then((resource) => {
        signal.removeEventListener("abort", abort);
        if (signal.aborted) discard?.(resource);
        else resolve(resource);
      }, (error) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      });
    });
  }
  async function renderGPU(p, start, end, signal, inspectAdapter) {
    const t0 = performance.now();
    validate(p, start, end);
    signal.throwIfAborted();
    const gpu = globalThis.navigator?.gpu;
    if (!gpu) throw new Error("WebGPU unavailable");
    const { width, height, iterations, minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
    const rows = end - start;
    const size = width * rows * 4;
    const nx = Math.ceil(width / 8), ny = Math.ceil(rows / 8);
    const data = new ArrayBuffer(48);
    new Uint32Array(data).set([width, height, start, rows, iterations]);
    const bounds = new Float32Array(data, 20, 4);
    bounds.set([minX, minY, maxX - minX, maxY - minY]);
    if (!bounds.every(Number.isFinite) || !bounds[2] || !bounds[3] || !Number.isFinite(Math.fround(bounds[2] * width)) || !Number.isFinite(Math.fround(bounds[3] * height))) {
      throw new RangeError("Plane outside WebGPU f32 range");
    }
    const adapter = await acquire(gpu.requestAdapter(), signal);
    signal.throwIfAborted();
    if (!adapter) throw new Error("WebGPU adapter unavailable");
    inspectAdapter?.(adapter);
    const device = await acquire(adapter.requestDevice(), signal, (d) => d.destroy());
    const buffers = [];
    let stop;
    const cancelled = new Promise((_, reject) => {
      stop = () => reject(signal.reason);
    });
    signal.addEventListener("abort", stop, { once: true });
    try {
      signal.throwIfAborted();
      const limits = device.limits;
      if (size > Math.min(limits.maxBufferSize, limits.maxStorageBufferBindingSize) || Math.max(nx, ny) > limits.maxComputeWorkgroupsPerDimension) {
        throw new RangeError("WebGPU dispatch exceeds device limits");
      }
      const lost = device.lost.then((info) => {
        throw new Error("WebGPU device lost: " + info.message);
      });
      void lost.catch(() => {
      });
      const wait = async (pending) => {
        const value = await Promise.race([pending, lost, cancelled]);
        signal.throwIfAborted();
        return value;
      };
      const allocate = (size2, usage) => {
        const buffer = device.createBuffer({ size: size2, usage });
        buffers.push(buffer);
        return buffer;
      };
      for (const filter of ["validation", "out-of-memory", "internal"]) device.pushErrorScope(filter);
      const uniform = allocate(data.byteLength, UNIFORM | COPY_DST);
      const pixels = allocate(size, STORAGE | COPY_SRC);
      const staging = allocate(size, MAP_READ | COPY_DST);
      const pipeline = await wait(device.createComputePipelineAsync({
        layout: "auto",
        compute: { module: device.createShaderModule({ code: shader }), entryPoint: "main" }
      }));
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [uniform, pixels].map((buffer, binding) => ({ binding, resource: { buffer } }))
      });
      const t1 = performance.now();
      device.queue.writeBuffer(uniform, 0, data);
      await wait(device.queue.onSubmittedWorkDone());
      const t2 = performance.now();
      const compute = device.createCommandEncoder();
      const pass = compute.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(nx, ny);
      pass.end();
      device.queue.submit([compute.finish()]);
      await wait(device.queue.onSubmittedWorkDone());
      const t3 = performance.now();
      const copy = device.createCommandEncoder();
      copy.copyBufferToBuffer(pixels, 0, staging, 0, size);
      device.queue.submit([copy.finish()]);
      await wait(staging.mapAsync(MAP_READ));
      let rgba;
      try {
        rgba = new Uint8ClampedArray(staging.getMappedRange().slice(0));
      } finally {
        staging.unmap();
      }
      const t4 = performance.now();
      for (let i = 0; i < 3; i++) {
        const error = await wait(device.popErrorScope());
        if (error) throw new Error("WebGPU: " + error.message);
      }
      return { rgba, gpuInit: t1 - t0, gpuUpload: t2 - t1, gpuCompute: t3 - t2, gpuReadback: t4 - t3 };
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    } finally {
      signal.removeEventListener("abort", stop);
      for (const buffer of buffers) buffer.destroy();
      device.destroy();
    }
  }

  // tests/gpu-cases.mjs
  async function measure() {
    const canvas = document.createElement("canvas");
    document.body.append(canvas);
    const ctx = canvas.getContext("2d");
    const results = [];
    const cases = [
      [{ width: 3, height: 2, iterations: 32 }, 0, 2],
      [{ width: 17, height: 19, iterations: 32 }, 3, 14],
      [classroom, 0, classroom.height],
      [classroom, 0, classroom.height],
      [classroom, 0, classroom.height]
    ];
    for (const [p, start, end] of cases) {
      canvas.width = p.width;
      canvas.height = end - start;
      let adapter;
      const t0 = performance.now();
      const cpu = render(p, start, end);
      const t1 = performance.now();
      const { rgba, ...timings } = await renderGPU(p, start, end, new AbortController().signal, (a) => {
        const { vendor, architecture, description, isFallbackAdapter } = a.info ?? {};
        adapter = { vendor, architecture, description, fallback: isFallbackAdapter ?? a.isFallbackAdapter ?? null };
      });
      const t2 = performance.now();
      if (rgba.length !== cpu.length) throw Error("Wrong band size");
      const frame = ctx.createImageData(p.width, end - start);
      frame.data.set(rgba);
      ctx.putImageData(frame, 0, 0);
      const t3 = performance.now();
      const f = Math.fround;
      const differences = [];
      const double = [];
      for (let i = 0; i < cpu.length; i += 4) {
        const col = i / 4 % p.width;
        const row = start + Math.floor(i / 4 / p.width);
        const cx = f(-2 + f(f(3 * col) / p.width));
        const cy = f(f(-1.2) + f(f(f(2.4) * row) / p.height));
        let x = 0, y = 0, n = 0;
        while (n < p.iterations && f(f(x * x) + f(y * y)) <= 4) {
          const next = f(f(f(x * x) - f(y * y)) + cx);
          y = f(f(f(2 * x) * y) + cy);
          x = next;
          n++;
        }
        const red = n === p.iterations ? 0 : n * 12 % 256;
        if (rgba[i + 3] !== 255) throw Error("Wrong alpha");
        if (rgba[i] !== red || rgba[i + 1] !== red >> 1 || rgba[i + 2] !== red >> 2) differences.push([col, row]);
        if (rgba[i] !== cpu[i] || rgba[i + 1] !== cpu[i + 1] || rgba[i + 2] !== cpu[i + 2] || rgba[i + 3] !== cpu[i + 3]) double.push([col, row]);
      }
      results.push({
        p,
        start,
        end,
        adapter,
        ...timings,
        cpu: t1 - t0,
        gpu: t2 - t1,
        draw: t3 - t2,
        withDraw: t3 - t1,
        f32: differences.length,
        f64: double.length,
        first32: differences[0],
        first64: double[0]
      });
    }
    return results;
  }
  function classify(results, software = false) {
    return results.map(({ adapter }) => {
      const descriptor = [adapter.vendor, adapter.architecture, adapter.description].filter(Boolean).join(" ");
      if (software || adapter.fallback === true || /swiftshader|llvmpipe|software|warp renderer|basic render|lavapipe/i.test(descriptor)) return "software";
      return adapter.fallback === false && descriptor ? "non-fallback" : "unknown";
    });
  }
  return __toCommonJS(gpu_cases_exports);
})();
/*! Adapted from https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu/blob/1e2c298d597e73099a5b82afee1a232abe367606/src/mandelbrot.ts
benchmark-webworker-wasm-webgpu is published under the MIT License (MIT).

(c) 2025 Hiroya Kubo

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
