/* global lab, console */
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
  stdin: {contents: "export * from './tests/gpu-cases.mjs';", resolveDir: process.cwd()},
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

  const results = await page.evaluate(() => lab.measure());
  const backend = await page.evaluate(({results, software}) => lab.classify(results, software), {results, software});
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
