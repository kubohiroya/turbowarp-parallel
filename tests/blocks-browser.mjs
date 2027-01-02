// The task blocks in the VM of TurboWarp Plus Editor, with Arrays, Events, Named Values and Named Functions, in headless Chromium.
// PROVIDERS_DIR can name a directory with local builds of those extensions.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import process from 'node:process';
import {after, before, describe, test} from 'node:test';
import {fileURLToPath, URL} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';
import {
  arrayItem, arrives, block, copyArray, eventValue, extensionIds, flag, lastArrayError, lastError, lastTask, log, makeArray, notice, noticeArray, noticeData,
  pass, project, promise, scope, scopeVariable, scripts, set, start, taskInfo, variable, wait, waitTask, when
} from './fixtures/project.mjs';

const root = new URL('../', import.meta.url);
const sample = JSON.parse(await readFile(new URL('samples/draw-and-blur/project.json', root), 'utf8'));
const built = Object.fromEntries(await Promise.all(['line-drawing', 'count-by-color']
  .map(async (name) => [name, [...await readFile(new URL(`samples/${name}.sb3`, root))]])));
const balls = await readFile(new URL('samples/count-by-color/balls.svg', root), 'utf8');
let server, browser, dir;

/** A page of its own for each test, so that they can run at the same time. */
async function open(run) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const lab = (name, ...args) => page.evaluate(([key, rest]) => globalThis.lab[key](...rest), [name, args]);
  /** Waits for the page to come to a state, and says what it was instead. */
  const until = async (name, accept, ...args) => {
    let seen;
    for (const end = Date.now() + 8000; Date.now() < end;) {
      seen = await lab(name, ...args);
      if (accept(seen)) return;
      await page.waitForTimeout(20);
    }
    assert.fail(`${name} ${args} is still ${JSON.stringify(seen)}: ${JSON.stringify(await lab('state'))}`);
  };
  try {
    await page.goto(server.url);
    await page.evaluate(() => globalThis.setup('ja'));
    await run({page, lab, until, finished: () => until('variable', (value) => value === 'yes', 'end')});
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

const end = set('end', 'yes');

before(async () => {
  const local = process.env.PROVIDERS_DIR;
  const alias = Object.fromEntries(['turbowarp-arrays', 'turbowarp-events', 'turbowarp-named-values', 'turbowarp-named-functions']
    .map((name) => [name, local && join(local, name, 'lib-module')]).filter(([, path]) => path && existsSync(path))
    .map(([name, path]) => [`@kubohiroya/${name}/bundle-module`, join(path, 'bundle-module.js')]));
  const common = {bundle: true, write: false, format: 'iife', absWorkingDir: fileURLToPath(root)};
  const demo = await build({...common, stdin: {resolveDir: fileURLToPath(root), contents: `
    import {exposeTasks} from './src/worker-kit.ts';
    exposeTasks({
      async paint({data, arrays: {pixels}}, context) {
        const answer = await context.call('pick', {n: data.n}, {seen: pixels.slice(0, 1)});
        pixels[0] = Number(answer);
        await context.emit('part', {at: 7}, {part: pixels.slice(0, 2)});
        return {data: {answer}};
      },
      async steps({data}, context) {
        for (let n = 1; n <= data.count; n++) context.post('step', {n}, {one: new Uint8Array([n])});
      },
      forever() { for (;;); }
    });`}});
  const made = await build({
    ...common, entryPoints: [fileURLToPath(new URL('fixtures/blocks-page.ts', import.meta.url))], alias,
    define: {DEMO_TASKS: JSON.stringify(demo.outputFiles[0].text)}
  });
  dir = await mkdtemp(join(tmpdir(), 'parallel-blocks-'));
  await writeFile(join(dir, 'page.js'), made.outputFiles[0].text);
  server = await serveEditorRuntime({script: join(dir, 'page.js')});
  browser = await chromium.launch({executablePath: process.env.CHROMIUM});
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (dir) await rm(dir, {recursive: true, force: true});
});

describe('task blocks', {concurrency: 4}, () => {
for (const compiled of [false, true]) {
  const how = compiled ? 'compiled' : 'interpreted';

  test(`the sample draws while it computes, then blurs, also after saving (${how})`, () => open(async ({lab, until}) => {
    await lab('load', sample);
    for (const again of [false, true]) {
      if (again) await lab('reload');
      await lab('run', compiled);
      await until('variable', (status) => status === 'done', 'status');
      assert.equal(await lab('variable', 'progress %'), 100);
      assert.ok(await lab('difference', 30) < 2, 'the blurred picture is on the stage');
      assert.ok(await lab('difference', 0) > 2, 'and it is not the sharp one');
      assert.deepEqual(await lab('memory'), {count: 0, bytes: 0});
    }
  }));

  test(`the sample draws the lines of a picture (${how})`, () => open(async ({lab, until}) => {
    await lab('open', built['line-drawing']);
    await lab('run', compiled);
    await until('variable', (status) => status === 'done', 'status');
    // In the sky, in the grass, and where the sky meets the grass.
    const places = [[-90, 60], [60, -60], [90, -25]];
    const at = (x) => lab('colors', ...places.map(([left, y]) => [x + left, y]));
    const [photo, lines] = [await at(-118), await at(118)];
    assert.deepEqual(photo.slice(0, 2), [[143, 211, 255], [95, 174, 87]]);
    assert.deepEqual(lines.slice(0, 2), [[255, 255, 255], [255, 255, 255]]);
    assert.ok(lines[2][0] < 220 && lines[2][0] === lines[2][1], `${lines[2]} is a gray line`);
  }));

  test(`the sample counts the red balls and marks each (${how})`, () => open(async ({lab, until}) => {
    await lab('open', built['count-by-color']);
    for (let again = 0; again < 2; again++) {
      await lab('run', compiled);
      await until('variable', (status) => status === 'done', 'status');
      assert.equal(await lab('variable', 'red balls'), 5);
      const circles = [...balls.matchAll(/<circle cx="(\d+)" cy="(\d+)" r="(\d+)" fill="#e53935"/g)]
        .map(([, x, y, r]) => [x - 120, 90 - y, Number(r)]).sort((a, b) => b[2] - a[2]);
      const marks = await lab('places', 'Mark');
      assert.equal(marks.length, circles.length);
      for (const [x, y] of circles) assert.ok(marks.some((mark) => Math.hypot(mark[0] - x, mark[1] - y) < 1), `${x}, ${y} in ${JSON.stringify(marks)}`);
    }
  }));

  test(`a task gets the function and the array that the scope around it has (${how})`, () => open(async ({lab, finished}) => {
    const pick = block(`${extensionIds.functions}_anonymousFunction`, {PARAMETERS: 'n', SUBSTACK: [
      block(`${extensionIds.functions}_returnValue`, {VALUE: block('operator_add', {
        NUM1: block(`${extensionIds.functions}_functionArgument`, {PATH: 'n'}), NUM2: scopeVariable('base')
      })})
    ]});
    const paint = start('demo/paint', {n: 5}, eventValue('news'));
    await lab('load', project({
      variables: ['mine', 'kept', 'end'], lists: ['log'], events: ['news'],
      blocks: scripts(
        [flag, set('end', ''), paint, log(lastError), log(lastTask), set('mine', makeArray([1, 2, 3], 'f64')),
          scope({base: '100'}, [scope({pixels: pass(variable('mine'), 'lend'), pick, other: 'x'}, [
            paint, log(arrayItem(variable('mine'), 1)), log(lastArrayError)
          ])])],
        [arrives(eventValue('news')),
          when('part', [log(noticeData('')), log(arrayItem(noticeArray('part'), 0)), waitTask(notice('task')), log(lastError),
            wait(0.05), set('kept', noticeArray('part')), set('mine', copyArray(variable('kept')))]),
          when('done', [log(noticeData('answer')), log(arrayItem(noticeArray('pixels'), 0)), log(arrayItem(variable('mine'), 1)),
            log(arrayItem(variable('kept'), 0)), log(lastArrayError), end]),
          when('failed', [log(notice('error')), end])]
      )
    }));
    await lab('run', compiled);
    await finished();
    const seen = await lab('variable', 'log');
    const of = (pattern) => seen.findIndex((value) => pattern.test(String(value)));
    assert.match(seen[0], /^NOT_FOUND: Put the block into a scope with pixels, pick\./);
    assert.equal(seen[1], '');
    assert.equal(seen[2], '');
    assert.match(seen[3], /^LENT:/);
    assert.equal(seen[4], '{"at":7}');
    assert.equal(seen[5], 105);
    assert.match(seen[6], /^INVALID_INPUT: Task t\d+ waits for this script/);
    assert.deepEqual(seen.slice(7, 11), [105, 105, 2, '']);
    assert.equal(of(/^NOT_FOUND: There is no array/), 11, 'the array of a partial result ends with its receivers');
    assert.equal(seen.length, 12);
  }));

  test(`the last error after a scope is that of the task in it (${how})`, () => open(async ({lab, finished}) => {
    const sort = (array) => scope({numbers: pass(array, 'move')}, [start('numbers/sort', {}, '')]);
    await lab('load', project({
      variables: ['mine', 'end'], lists: ['log'],
      blocks: scripts([flag, set('end', ''), set('mine', makeArray([3, 1, 2], 'f64')),
        sort(variable('mine')), log(lastError), sort(variable('mine')), log(lastError), sort('[1]'), log(lastError), end])
    }));
    await lab('run', compiled);
    await finished();
    const [first, second, third, ...rest] = await lab('variable', 'log');
    assert.deepEqual([first, third, rest], ['', 'INVALID_INPUT: numbers is not an array.', []]);
    assert.match(second, /^MOVED: /);
  }));

  test(`a script can await a task without any event (${how})`, () => open(async ({lab, finished}) => {
    const awaiting = (task) => block(`${extensionIds.functions}_awaitResult`, {PROMISE: task});
    await lab('load', project({
      variables: ['end'], lists: ['log'],
      blocks: scripts([flag, set('end', ''),
        log(awaiting(promise('parallel/mandelbrot', {params: {width: 8, height: 8, iterations: 8}}))),
        promiseless('demo/steps', {count: 3}), waitTask(lastTask), log(taskInfo(lastTask, 'state')), log(taskInfo(lastTask, 'progress')),
        promiseless('parallel/mandelbrot', {params: {width: 0}}), waitTask(lastTask), log(taskInfo(lastTask, 'error')),
        promiseless('no/task', {}), waitTask(lastTask), log(lastError), end])
    }));
    await lab('run', compiled);
    await finished();
    const [value, state, progress, error, missing] = await lab('variable', 'log');
    const {task, data, arrays} = typeof value === 'string' ? JSON.parse(value) : value;
    assert.match(task, /^t\d+$/);
    assert.deepEqual(data, {start: 0, end: 8});
    assert.match(arrays.rgba.$array, /^a\d+-/);
    assert.deepEqual([state, progress], ['done', 100]);
    assert.match(error, /^TASK_FAILED:/);
    assert.match(missing, /^NOT_FOUND:/);
  }));

  test(`posts arrive one by one, and nothing arrives after a stop (${how})`, () => open(async ({page, lab, until, finished}) => {
    await lab('load', project({
      variables: ['end'], lists: ['log'], events: ['news'],
      blocks: scripts(
        [flag, set('end', ''), start('demo/steps', {count: 5}, eventValue('news'))],
        [arrives(eventValue('news')), when('step', [wait(0.01), log(noticeData('n')), log(arrayItem(noticeArray('one'), 0))]), when('done', [end]),
          when('cancelled', [log('cancelled')])]
      )
    }));
    await lab('run', compiled);
    await finished();
    assert.deepEqual(await lab('variable', 'log'), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    await lab('load', project({
      variables: ['end'], lists: ['log'], events: ['news'],
      blocks: scripts(
        [flag, start('demo/forever', {}, eventValue('news')), end, waitTask(lastTask), log('went on')],
        [arrives(eventValue('news')), log(notice('kind'))]
      )
    }));
    await lab('run', compiled);
    await finished();
    await lab('stop');
    await until('threads', (count) => count === 0);
    await page.waitForTimeout(200);
    assert.deepEqual(await lab('variable', 'log'), []);
  }));
}

test('menus offer the registered tasks and the events, and the labels are Japanese', () => open(async ({lab}) => {
  await lab('load', sample);
  const texts = await lab('texts');
  assert.ok(texts.includes('処理を開始 [TASK] 設定 [DATA] 通知先 [EVENT]'), texts.join('\n'));
  assert.ok(texts.includes('support for [NAME]'));
  assert.deepEqual((await lab('tasks')).filter((name) => !name.startsWith('demo/')), ['parallel/mandelbrot', 'parallel/average', 'image/adjust', 'image/edges',
    'image/difference', 'image/regions', 'numbers/statistics', 'numbers/sort', 'numbers/shuffle', 'numbers/swap', 'numbers/spectrum']);
}));
});

function promiseless(task, data) {
  return start(task, data, '');
}
