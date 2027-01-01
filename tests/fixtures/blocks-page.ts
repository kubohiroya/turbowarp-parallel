// The blocks in the real VM, with the real extensions around them. Bundled for the page by the test.
/* eslint-disable @typescript-eslint/no-explicit-any */
import {createExtension as createArrays, ARRAYS_PORT} from '@kubohiroya/turbowarp-arrays/bundle-module';
import {createExtension as createEvents} from '@kubohiroya/turbowarp-events/bundle-module';
import {createExtension as createFunctions} from '@kubohiroya/turbowarp-named-functions/bundle-module';
import {createExtension as createValues} from '@kubohiroya/turbowarp-named-values/bundle-module';
import {createExtension} from '../../src/bundle-module.js';
import {render} from '../../src/kernel.js';
import {average} from '../../src/tasks/average.js';
import {WORKER_TASKS_PORT} from '../../src/tasks/port.js';

declare const EditorRuntime: any;
declare const DEMO_TASKS: string;
const IDS = ['kubohiroyanamedvalues', 'kubohiroyanamedfunctions', 'kubohiroyaevents', 'kubohiroyaarrays', 'kubohiroyaparallel'];
const OWN = 'kubohiroyaparallel';
const COSTUME = {name: 'blank', assetId: '00000000000000000000000000000000', md5ext: '00000000000000000000000000000000.svg',
  dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0};

(globalThis as any).setup = async (language: string) => {
  const mount = document.getElementById('workspace')!;
  mount.style.cssText = 'position:absolute;left:0;top:0;width:1000px;height:700px';
  const host = await EditorRuntime.start(mount, {locale: language});
  const {vm} = host;
  const scratch = {
    ...EditorRuntime.vmModules.ScratchCommon, vm, renderer: vm.renderer,
    translate: Object.assign((message: any) => message.default ?? message, {language, setup: () => undefined}),
    extensions: {unsandboxed: true, register: () => undefined}
  };
  const errors: string[] = [];
  for (const create of [createValues, createFunctions, createEvents, createArrays, createExtension] as ((scratch: any) => any)[]) {
    const extension = create(scratch);
    host.registerExtension(extension);
    if (extension.startTask) for (const name of ['startTask', 'promiseTask']) {
      const run = extension[name].bind(extension);
      extension[name] = (args: any, util: any) => {
        const result = run(args, util);
        const error = extension.lastTaskError({}, util);
        if (error) errors.push(`${name}: ${error}`);
        return result;
      };
    }
  }
  const tasks = vm.runtime[WORKER_TASKS_PORT];
  tasks.register({id: 'demo', source: DEMO_TASKS, methods: ['paint', 'forever', 'steps'], uses: {paint: {buffers: ['pixels'], functions: ['pick']}}});
  const stage = () => vm.runtime.getTargetForStage();
  const snapshot = () => new Promise<string>((resolve) => {
    vm.renderer.requestSnapshot(resolve);
    vm.renderer.draw();
  });
  const pixels = async () => {
    const image = new Image();
    image.src = await snapshot();
    await image.decode();
    const context = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height}).getContext('2d')!;
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  };
  return Object.assign(globalThis as any, {lab: {
    snapshot,
    async load(project: any) {
      const copy = structuredClone(project);
      copy.targets[0].costumes = [COSTUME];
      copy.extensions = IDS;
      await host.loadProject(copy);
    },
    /** A built sample, with its own pictures. */
    open: (bytes: number[]) => vm.loadProject(new Uint8Array(bytes).buffer),
    async reload() {
      const saved = vm.toJSON();
      await host.loadProject(saved);
    },
    run(compiled: boolean) {
      // A saved project comes back with the values of the last run.
      for (const found of Object.values(stage().variables) as any[]) if (found.type === '') found.value = '';
      vm.setCompilerOptions({enabled: compiled});
      vm.greenFlag();
    },
    stop: () => vm.stopAll(),
    variable: (name: string) => (Object.values(stage().variables) as any[]).find((found) => found.name === name).value,
    /** For the message of a failed test. */
    state: () => ({
      variables: (Object.values(stage().variables) as any[]).map(({name, value}) => [name, value]), threads: vm.runtime.threads.length,
      events: vm.runtime[Symbol.for('@kubohiroya/turbowarp-events/events/v1')]?.capabilities(), errors
    }),
    threads: () => vm.runtime.threads.length,
    memory: () => ({count: vm.runtime[ARRAYS_PORT].count, bytes: vm.runtime[ARRAYS_PORT].bytes}),
    places: (name: string) => vm.runtime.targets.filter((target: any) => !target.isOriginal && target.getName() === name).map(({x, y}: any) => [x, y]),
    tasks: () => tasks.list(),
    async colors(...points: [number, number][]) {
      const {width, height, data} = await pixels();
      return points.map(([x, y]) => {
        const at = (Math.floor((180.5 - y) * height / 360) * width + Math.floor((x + 240.5) * width / 480)) * 4;
        return [...data.slice(at, at + 3)];
      });
    },
    menu: (name: string) => vm.runtime._primitives && (vm.runtime._blockInfo.find((info: any) => info.id === OWN).menus
      .find((found: any) => found.json.type.endsWith(`_menu_${name}`)).json.args0[0].options as any),
    texts: () => vm.runtime._blockInfo.find((info: any) => info.id === OWN).blocks.map((found: any) => found.info?.text),
    /** How far the stage is from the picture, as the mean difference of a color at a grid of places. */
    async difference(times: number) {
      const sharp = render({width: 320, height: 240, iterations: 256});
      const expected = times ? average(sharp, 320, 240, times, () => undefined) : sharp;
      const image = await pixels(), {data} = image;
      let sum = 0, count = 0;
      for (let y = 4; y < 240; y += 8) for (let x = 4; x < 320; x += 8) for (let color = 0; color < 3; color++) {
        const at = (Math.floor((y + 0.5) * image.height / 240) * image.width + Math.floor((x + 0.5) * image.width / 320)) * 4;
        sum += Math.abs(data[at + color]! - expected[(y * 320 + x) * 4 + color]!);
        count++;
      }
      return sum / count;
    }
  }}) && undefined;
};
