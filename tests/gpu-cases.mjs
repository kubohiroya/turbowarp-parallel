/* global performance, AbortController, document */
import * as kernel from '../src/kernel.ts';
import {renderGPU} from '../src/gpu.ts';

export async function measure() {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  const results = [];
  const cases = [
    [{width: 3, height: 2, iterations: 32}, 0, 2],
    [{width: 17, height: 19, iterations: 32}, 3, 14],
    [kernel.classroom, 0, kernel.classroom.height],
    [kernel.classroom, 0, kernel.classroom.height],
    [kernel.classroom, 0, kernel.classroom.height]
  ];
  for (const [p, start, end] of cases) {
    canvas.width = p.width;
    canvas.height = end - start;
    let adapter;
    const t0 = performance.now();
    const cpu = kernel.render(p, start, end);
    const t1 = performance.now();
    const {rgba, ...timings} = await renderGPU(p, start, end, new AbortController().signal, a => {
      const {vendor, architecture, description, isFallbackAdapter} = a.info ?? {};
      adapter = {vendor, architecture, description, fallback: isFallbackAdapter ?? a.isFallbackAdapter ?? null};
    });
    const t2 = performance.now();
    if (rgba.length !== cpu.length) throw Error('Wrong band size');
    const frame = ctx.createImageData(p.width, end - start);
    frame.data.set(rgba);
    ctx.putImageData(frame, 0, 0);
    const t3 = performance.now();
    const f = Math.fround;
    const differences = [];
    const double = [];
    for (let i = 0; i < cpu.length; i += 4) {
      const col = (i / 4) % p.width;
      const row = start + Math.floor(i / 4 / p.width);
      const cx = f(-2 + f(f(3 * col) / p.width));
      const cy = f(f(-1.2) + f(f(f(2.4) * row) / p.height));
      let x = 0, y = 0, n = 0;
      while (n < p.iterations && f(f(x*x) + f(y*y)) <= 4) {
        const next = f(f(f(x*x) - f(y*y)) + cx);
        y = f(f(f(2*x) * y) + cy);
        x = next;
        n++;
      }
      const red = n === p.iterations ? 0 : (n * 12) % 256;
      if (rgba[i+3] !== 255) throw Error('Wrong alpha');
      if (rgba[i] !== red || rgba[i+1] !== red >> 1 || rgba[i+2] !== red >> 2) differences.push([col,row]);
      if (rgba[i] !== cpu[i] || rgba[i+1] !== cpu[i+1] || rgba[i+2] !== cpu[i+2] ||
          rgba[i+3] !== cpu[i+3]) double.push([col,row]);
    }
    results.push({p, start, end, adapter, ...timings, cpu: t1-t0, gpu: t2-t1, draw: t3-t2, withDraw: t3-t1,
      f32: differences.length, f64: double.length, first32: differences[0], first64: double[0]});
  }
  return results;
}

export function classify(results, software = false) {
  return results.map(({adapter}) => {
    const descriptor = [adapter.vendor, adapter.architecture, adapter.description].filter(Boolean).join(' ');
    if (software || adapter.fallback === true ||
        /swiftshader|llvmpipe|software|warp renderer|basic render|lavapipe/i.test(descriptor)) return 'software';
    return adapter.fallback === false && descriptor ? 'non-fallback' : 'unknown';
  });
}
