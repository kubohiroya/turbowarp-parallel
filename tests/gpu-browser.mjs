/* global lab, performance, AbortController, console, document */
import process from "node:process";
// Optional integration check. Set PLAYWRIGHT_PATH to a local Playwright installation.
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const software = process.env.SWIFTSHADER === '1';
const requireHardware = process.env.REQUIRE_HARDWARE === '1';
assert.ok(!software || !requireHardware, 'Cannot require hardware and request SwiftShader together');
const js = await build({
  stdin: {contents: "export * from './src/gpu.ts'; export * from './src/kernel.ts';", resolveDir: process.cwd()},
  bundle: true, write: false, format: 'iife', globalName: 'lab'
});
const server = createServer((_, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end('<title>WebGPU test</title>');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
    headless: process.env.HEADED !== '1',
    args: software ? [
      '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--enable-features=Vulkan', '--use-vulkan=swiftshader'
    ] : []
  });
  const page = await browser.newPage();
  page.on('console', msg => console.error(msg.text()));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.addScriptTag({content: js.outputFiles[0].text});

  const results = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    const results = [];
    const cases = [
      [{width: 3, height: 2, iterations: 32}, 0, 2],
      [{width: 17, height: 19, iterations: 32}, 3, 14],
      [lab.classroom, 0, lab.classroom.height],
      [lab.classroom, 0, lab.classroom.height],
      [lab.classroom, 0, lab.classroom.height]
    ];
    for (const [p, start, end] of cases) {
      canvas.width = p.width;
      canvas.height = end - start;
      let adapter;
      const t0 = performance.now();
      const cpu = lab.render(p, start, end);
      const t1 = performance.now();
      const {rgba, ...timings} = await lab.renderGPU(p, start, end, new AbortController().signal, a => {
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
  });
  const backend = results.map(({adapter}) => {
    const descriptor = [adapter.vendor, adapter.architecture, adapter.description].filter(Boolean).join(' ');
    if (software || adapter.fallback === true ||
        /swiftshader|llvmpipe|software|warp renderer|basic render|lavapipe/i.test(descriptor)) return 'software';
    return adapter.fallback === false && descriptor ? 'non-fallback' : 'unknown';
  });
  console.log(JSON.stringify({
    date: new Date().toISOString(), chromium: browser.version(), platform: process.platform, arch: process.arch,
    headed: process.env.HEADED === '1', units: 'ms', backend, results
  }, null, 2));
  if (requireHardware) {
    assert.ok(backend.every(kind => kind === 'non-fallback'), 'Unverified GPU, see adapter information');
  }
  assert.equal(results[0].f32, 0);
  assert.equal(results[0].f64, 0);
  for (const row of results) {
    assert.ok(row.f32 <= (row.end - row.start) * row.p.width * 0.01);
  }
} finally {
  await browser?.close();
  server.close();
}
