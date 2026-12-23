/* global navigator, lab, performance, AbortController, console */
import process from "node:process";
// Optional integration check. Set PLAYWRIGHT_PATH to a local Playwright installation.
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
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
    args: process.env.SWIFTSHADER ? [
      '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--enable-features=Vulkan', '--use-vulkan=swiftshader'
    ] : []
  });
  const page = await browser.newPage();
  page.on('console', msg => console.error(msg.text()));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.addScriptTag({content: js.outputFiles[0].text});
  console.log(browser.version());
  const results = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('WebGPU adapter unavailable');
    console.log(adapter.info.vendor, adapter.info.architecture, adapter.info.description);
    const results = [];
    const cases = [
      [{width: 3, height: 2, iterations: 32}, 0, 2],
      [{width: 17, height: 19, iterations: 32}, 3, 14],
      [lab.classroom, 0, lab.classroom.height],
      [lab.classroom, 0, lab.classroom.height],
      [lab.classroom, 0, lab.classroom.height]
    ];
    for (const [p, start, end] of cases) {
      const t0 = performance.now();
      const cpu = lab.render(p, start, end);
      const t1 = performance.now();
      const {rgba, ...timings} = await lab.renderGPU(p, start, end, new AbortController().signal);
      const t2 = performance.now();
      if (rgba.length !== cpu.length) throw Error('Wrong band size');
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
        if (rgba[i] !== cpu[i]) double.push([col,row]);
      }
      results.push({p, start, end, ...timings, cpu: t1-t0, gpu: t2-t1,
        f32: differences.length, f64: double.length, first32: differences[0], first64: double[0]});
    }
    return results;
  });
  console.log(JSON.stringify(results, null, 2));
  assert.equal(results[0].f32, 0);
  assert.equal(results[0].f64, 0);
  for (const row of results) {
    assert.ok(row.f32 <= (row.end - row.start) * row.p.width * 0.01);
  }
} finally {
  await browser?.close();
  server.close();
}
