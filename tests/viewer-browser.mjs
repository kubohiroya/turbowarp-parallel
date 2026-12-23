/* global document, performance, Event */
import { createRequire } from 'node:module';
import process from 'node:process';
import assert from 'node:assert/strict';
import console from 'node:console';
import { createServer } from 'node:http';
import { once } from 'node:events';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const server = createServer((_, res) =>
  res.writeHead(200, { 'Content-Type': 'text/html' }).end('<main><canvas></canvas></main>'),
);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.evaluate(() => {
    globalThis.Scratch = {
      renderer: { canvas: document.querySelector('canvas') },
      extensions: {
        unsandboxed: true,
        register(api) {
          globalThis.api = api;
        },
      },
    };
  });
  await page.addScriptTag({ path: 'dist/parallel.js' });
  const report = await page.evaluate(async () => {
    const a = globalThis.api,
      u = { thread: {}, target: { id: 'Stage' } },
      results = [];
    const metric = (FIELD) => a.metric({ FIELD, ID: 'last' }, u);
    for (const [MODE, view] of [
      ['main', ''],
      ['static', 'inspect'],
      ['dynamic', 'panel'],
      ['dynamic', ''],
    ]) {
      a.submit({ SIZE: 800, ITER: 128, FROM: 0, TO: -1, COUNT: 4, ROWS: 10, SEND: 'transfer', MODE }, u);
      if (view) a[view]({ ID: 'last' }, u);
      await a.waitAll({}, u);
      const before = metric('ms');
      if (view) {
        const root = document.querySelector('section');
        if ((root.parentElement.tagName === 'MAIN') !== (view === 'inspect')) throw Error('wrong host');
        const buttons = [...root.querySelectorAll('button')];
        buttons.find((b) => b.textContent === '最新').click();
        const slider = root.querySelector('input');
        if (+slider.value !== metric('tasks')) throw Error('missing tasks');
        buttons.find((b) => b.textContent === '前へ').click();
        if (+slider.value !== metric('tasks') - 1) throw Error('cursor');
        buttons.find((b) => b.textContent === '次へ').click();
        // Profile the actual Canvas and DOM cursor update, excluding worker and GPU time.
        const costs = [];
        for (let i = 0; i < 110; i++) {
          slider.value = String(i % (metric('tasks') + 1));
          const start = performance.now();
          slider.dispatchEvent(new Event('input'));
          root.getBoundingClientRect();
          if (i >= 10) costs.push(performance.now() - start);
        }
        costs.sort((a, b) => a - b);
        results.push([MODE, view, metric('tasks'), before, { median: costs[49], p95: costs[94] }]);
        buttons.find((b) => b.textContent === '閉じる').click();
      }
      if (document.querySelector('section') || before !== metric('ms') || metric('match') !== 'yes')
        throw Error('observer changed job');
      if (!view) results.push([MODE, view, metric('tasks'), before]);
    }
    a.reset();
    return results;
  });
  assert.deepEqual(
    report.map((r) => r[2]),
    [1, 4, 80, 80],
  );
  console.log(report);
} finally {
  await browser.close();
  server.close();
}
