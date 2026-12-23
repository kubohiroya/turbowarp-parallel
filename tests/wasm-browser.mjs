// Optional integration test, requiring Playwright and a Chromium executable.
import process from 'node:process';
import console from 'node:console';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const source = await build({
  stdin: {contents: "export * from './src/pool.ts'; export * from './src/kernel.ts';", resolveDir: process.cwd()},
  bundle: true, write: false, format: 'iife', globalName: 'lab'
});
const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
try {
  const page = await browser.newPage();
  await page.addScriptTag({content: source.outputFiles[0].text});
  const results = await page.evaluate(async () => {
    const {Pool, render, benchmark, assemble} = globalThis.lab;
    const pool = new Pool();
    const expected = render(benchmark);
    const reports = [];
    for (const mode of ['wasm-main', 'wasm-static', 'wasm-dynamic']) {
      for (const transfer of mode === 'wasm-main' ? [false] : [true, false]) {
        const bands = [];
        const timings = [];
        await pool.run(benchmark, {workers: 4, mode, transfer, rows: 10},
          (start, rgba) => bands.push({start, rgba}),
          event => {if (event.kind === 'finished') timings.push(event);});
        const output = assemble(benchmark, bands);
        reports.push({mode, transfer, bands: bands.length, firstDifference: expected.findIndex((v,i) => v !== output[i]),
          timed: timings.length === bands.length && timings.every(e => e.initMs >= 0 && e.copyMs >= 0)});
      }
    }
    const options = {workers: 4, mode: 'wasm-dynamic', transfer: true, rows: 10};
    let stale = 0;
    const job = pool.run(benchmark, options, () => stale++, () => {});
    pool.cancel();
    const cancelled = await job.catch(e => e.name);
    const parts = [];
    await pool.run(benchmark, options, (start, rgba) => parts.push({start, rgba}), () => {}, [799,800]);
    return {reports, stale, cancelled, retry: parts.length};
  });
  console.log(browser.version(), results);
  for (const report of results.reports) {
    assert.equal(report.firstDifference, -1);
    assert.equal(report.timed, true);
    assert.equal(report.bands, {'wasm-main': 1, 'wasm-static': 4, 'wasm-dynamic': 80}[report.mode]);
  }
  assert.equal(results.stale, 0);
  assert.equal(results.cancelled, 'AbortError');
  assert.equal(results.retry, 1);
  // A policy can allow scripts and blob workers while prohibiting Wasm compilation.
  const restricted = await browser.newPage();
  await restricted.setContent(`<meta http-equiv="Content-Security-Policy" content="script-src 'unsafe-inline'; worker-src blob:">`);
  await restricted.addScriptTag({content: source.outputFiles[0].text});
  const fallback = await restricted.evaluate(async () => {
    const {Pool} = globalThis.lab;
    const pool = new Pool();
    const run = mode => pool.run({width: 8, height: 8, iterations: 8},
      {workers: 1, mode, transfer: true, rows: 2}, () => {}, () => {});
    const blocked = [];
    for (const mode of ['wasm-main', 'wasm-dynamic']) {
      try {await run(mode);} catch (error) {
        if (error.message.includes('WebAssembly unavailable')) blocked.push(mode);
      }
    }
    await run('main');
    await run('dynamic');
    return blocked;
  });
  assert.deepEqual(fallback, ['wasm-main', 'wasm-dynamic']);
} finally {
  await browser.close();
}
