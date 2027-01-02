// Runs the built-in tasks in real Workers of a headless Chromium.
import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const bundle = async (options) => (await build({bundle: true, write: false, format: 'iife', ...options})).outputFiles[0].text;
const page = await bundle({globalName: 'lab', stdin: {resolveDir: process.cwd(), contents: `
  export * from './src/tasks/runner.ts';
  export {installArrays} from '@kubohiroya/turbowarp-arrays/port';
  export {buffersOf} from './src/tasks/buffers.ts';
  export * from './src/tasks/builtin.ts';
  export * from './src/tasks/builtin-tasks.ts';
  export * from './src/kernel.ts';
  export {makeWorker} from './src/make-worker.ts';
  export {runTask} from './src/worker-kit.ts';
`}});
/** What another extension would register. */
const other = await bundle({stdin: {resolveDir: process.cwd(), contents: `
  import {exposeTasks} from './src/worker-kit.ts';
  const spin = ms => { const end = performance.now() + ms; while (performance.now() < end); };
  exposeTasks({
    loop({data: {steps, ms}}, context) {
      for (let step = 1; step <= steps; step++) { spin(ms); context.post('step', step); context.progress(step, steps); }
    },
    view() {
      const memory = new WebAssembly.Memory({initial: 256});
      return {arrays: {part: new Uint8Array(memory.buffer, 65536, 4000)}};
    }
  });
`}});

const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
try {
  const tab = await browser.newPage();
  await tab.addScriptTag({content: page});
  const report = await tab.evaluate(async (source) => {
    const {TaskRunner, installArrays, buffersOf, builtinModules, builtinTasks, makeWorker, runTask, render, assemble} = globalThis.lab;
    const arrays = installArrays({});
    const runner = new TaskRunner({createWorker: makeWorker, workers: 2, arrays});
    for (const module of builtinModules) runner.register(module);
    runner.register({id: 'other', source, methods: ['loop', 'view']});
    const buffers = buffersOf(arrays);
    const same = (a, b) => a.length === b.length && a.every((value, at) => value === b[at]);
    const done = async (handle) => {
      const outcome = await handle.done;
      if (outcome.state !== 'done') throw outcome.error;
      return outcome;
    };
    const result = {};

    const params = {width: 320, height: 240, iterations: 256};
    const expected = render(params);
    for (const engine of ['js', 'wasm']) {
      const bands = [];
      await done(runner.submit({task: 'parallel/mandelbrot', data: {params, engine}},
        {onEmit: (_, {start}, {rgba}) => void bands.push({start, rgba})}));
      result['mandelbrot ' + engine] = same(assemble(params, bands), expected);
    }

    const image = {width: 320, height: 240, times: 20};
    const pixels = render(params);
    for (const engine of ['js', 'wasm']) {
      const host = {progress() {}, post() {}, emit() {}, call() {}};
      const main = await runTask(builtinTasks, {method: 'average', data: {...image, engine}, arrays: {pixels: pixels.slice()}, lent: []},
        host, new globalThis.AbortController().signal);
      for (const mode of ['copy', 'move', 'lend']) {
        const given = buffers.adopt(pixels.slice());
        const {buffers: {pixels: ref}} = await done(runner.submit(
          {task: 'parallel/average', data: {...image, engine}, buffers: {pixels: {buffer: given, mode}}}));
        const after = {copy: 'ready', move: 'moved', lend: 'ready'}[mode];
        result[`average ${engine} ${mode}`] = same(buffers.read(ref), main.arrays.pixels) && buffers.info(given).state === after &&
          (ref.$array === given.$array) === (mode === 'lend') && (mode !== 'copy' || same(buffers.read(given), pixels));
      }
    }

    const {buffers: {part}} = await done(runner.submit({task: 'other/view'}));
    result.viewBytes = buffers.read(part).buffer.byteLength;

    // A full screen and a million numbers, from here to the Worker and back.
    const size = [1080, 1920, 4];
    const scene = Uint8ClampedArray.from({length: 1080 * 1920 * 4}, (_, at) => at % 4 === 3 ? 255 : (at >> 9) * 40 % 256);
    const many = Float64Array.from({length: 2 ** 20}, (_, at) => Math.sin(at) * 1000);
    const places = Uint32Array.from({length: 2 ** 20}, (_, at) => at);
    result.times = {};
    for (const [task, inputs] of Object.entries({
      'image/adjust': {pixels: scene}, 'image/edges': {pixels: scene}, 'image/difference': {pixels: scene, other: scene}, 'image/regions': {pixels: scene},
      'numbers/statistics': {numbers: many}, 'numbers/sort': {numbers: many}, 'numbers/shuffle': {numbers: many},
      'numbers/swap': {numbers: many, first: places, second: places.toReversed()}, 'numbers/spectrum': {numbers: many}
    })) {
      const given = Object.entries(inputs).map(([name, array]) => [name, {mode: 'move',
        buffer: arrays.adopt(array.slice(), array.length === scene.length ? {shape: size} : {})}]);
      const {stats, buffers: made} = await done(runner.submit({task, buffers: Object.fromEntries(given)}));
      result.times[task] = Math.round(stats.totalMs);
      for (const ref of Object.values(made)) arrays.release(ref);
    }

    // The loop never awaits, yet its messages have to arrive while it runs.
    let steps = 0, progress = 0;
    const loop = runner.submit({task: 'other/loop', data: {steps: 6, ms: 60}}, {
      onPost: () => { if (loop.state === 'running') steps++; }, onProgress: () => { progress++; }
    });
    const times = [];
    const timer = globalThis.setInterval(() => times.push(steps), 20);
    await done(loop);
    globalThis.clearInterval(timer);
    result.loop = {steps, progress, seenBetween: new Set(times).size};

    // It cannot hear the request either, so its Worker is ended and the loan is lost.
    const buffer = buffers.adopt(pixels.slice());
    let late = 0, cancelled = false;
    const endless = runner.submit({task: 'other/loop', data: {steps: 1e6, ms: 5}, buffers: {it: {buffer, mode: 'lend'}}}, {
      onPost: () => {
        if (cancelled) late++;
        cancelled = true;
        endless.cancel();
      }
    });
    const before = globalThis.performance.now();
    result.endless = {state: (await endless.done).state, quick: globalThis.performance.now() - before < 2000, late, loan: buffers.info(buffer).state};
    result.afterwards = (await done(runner.submit({task: 'other/view'}))).state;

    const last = runner.submit({task: 'other/loop', data: {steps: 1e6, ms: 5}});
    runner.reset();
    result.reset = {state: last.state, workers: runner.liveWorkers};

    const broken = new TaskRunner({createWorker: makeWorker});
    broken.register({id: 'broken', source: 'syntax error', methods: ['run']});
    result.broken = (await broken.submit({task: 'broken/run'}).done).error.code;
    return result;
  }, other);
  console.log(browser.version(), report);
  // Playwright lists the Workers that are really alive. Chromium takes about two seconds to end one in a tight loop.
  for (const end = Date.now() + 10_000; tab.workers().length && Date.now() < end;) await tab.waitForTimeout(50);
  assert.equal(tab.workers().length, 0);
  const {viewBytes, times, loop, endless, afterwards, reset, broken, ...equal} = report;
  assert.equal(Object.keys(equal).length, 8);
  for (const [name, value] of Object.entries(equal)) assert.equal(value, true, name);
  assert.equal(viewBytes, 4000);
  assert.equal(Object.keys(times).length, 9);
  assert.equal(loop.steps, 6);
  assert.ok(loop.seenBetween >= 3, 'messages arrive while the loop runs');
  assert.deepEqual(endless, {state: 'cancelled', quick: true, late: 0, loan: 'lost'});
  assert.equal(afterwards, 'done');
  assert.deepEqual(reset, {state: 'cancelled', workers: 0});
  assert.equal(broken, 'UNAVAILABLE');

  // A page may allow scripts but no Workers.
  const strict = await browser.newPage();
  await strict.setContent(`<meta http-equiv="Content-Security-Policy" content="script-src 'unsafe-inline'; worker-src 'none'">`);
  await strict.addScriptTag({content: page});
  assert.equal(await strict.evaluate(async () => {
    const {TaskRunner, builtinModules, makeWorker} = globalThis.lab;
    const runner = new TaskRunner({createWorker: makeWorker});
    for (const module of builtinModules) runner.register(module);
    return (await runner.submit({task: 'parallel/mandelbrot', data: {params: {width: 8, height: 8, iterations: 8}}}).done).error.code;
  }), 'UNAVAILABLE');
} finally {
  await browser.close();
}
