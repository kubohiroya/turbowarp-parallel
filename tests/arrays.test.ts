import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {arrayKernel, runArray, structuredArray} from '../src/arrays.js';

const sum = {operation:'sum', workers:2} as const;
const filter = {operation:'brightness', delta:20, workers:3} as const;
const signal = new AbortController().signal;
const binding = (value: unknown) => ({name:'pixels', revision:'v1', value});
const terminated = vi.fn();
beforeEach(() => {
  terminated.mockClear();
  vi.stubGlobal('Worker', class {
    terminate = terminated;
    onmessage!: (event: {data: number | number[]}) => void;
    postMessage(args: Parameters<typeof arrayKernel>) {
      setTimeout(() => this.onmessage({data: arrayKernel(...args)}), args[0][0] === 0 ? 10 : 0);
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps identities for empty inputs, order for uneven bands and saturates both ends', async () => {
  expect(await runArray(() => binding([]), sum, signal)).toEqual({parts:0, sequential:0, parallel:0});
  expect((await runArray(() => binding([]), filter, signal)).parallel).toEqual([]);
  const result = await runArray(() => binding([0,10,240,5,255]), filter, signal);
  expect(result.parallel).toEqual([20,30,255,25,255]);
  expect(result.parallel).toEqual(result.sequential);
  expect(terminated).toHaveBeenCalledTimes(3);
  expect((await runArray(() => binding([2]), {...filter,delta:-4},signal)).parallel).toEqual([0]);
});

it('checks associativity for small integers and exhibits floating-point regrouping error', async () => {
  for (const workers of [1,2,3,8]) {
    const result = await runArray(() => binding([1,2,3,4,5]), {...sum,workers},signal);
    expect(result.parallel).toBe(15);
    expect(result.sequential).toEqual(result.parallel);
  }
  const result = await runArray(() => binding([1e16,0,-1e16,1]),sum,signal);
  expect(result.sequential).toBe(1);
  expect(result.parallel).toBe(0);
});

it('rejects invalid names, revisions and element types before spawning', async () => {
  for (const invalid of [{name:' '},{revision:''},{value:'[]'},{value:[NaN]},{value:[256]},{value:[0.1]},
    {value:['1']},{value:new Array(2)}]) {
    await expect(runArray(() => ({...binding([1]), ...invalid}),filter,signal)).rejects.toThrow();
  }
  expect(terminated).not.toHaveBeenCalled();
});

it('discards replaced, revised and in-place mutations even when workers finish', async () => {
  for (const change of [{name:'other'},{revision:'v2'},{value:[2]}]) {
    const input = binding([1]);
    const commit = vi.fn();
    const task = runArray(() => input,sum,signal,commit);
    Object.assign(input, change);
    await expect(task).rejects.toThrow('Stale');
    expect(commit).not.toHaveBeenCalled();
  }
});

it('does not overwrite new output after cancellation', async () => {
  const controller = new AbortController();
  const commit = vi.fn();
  const task = runArray(() => binding([0,1]),sum,controller.signal,commit);
  controller.abort();
  await expect(task).rejects.toThrow();
  expect(terminated).toHaveBeenCalledTimes(2);
  await runArray(() => binding([9]),sum,signal,commit);
  await new Promise(resolve => setTimeout(resolve,15));
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledWith({sequential:9,parallel:9,parts:1});
});

it('reads target-scoped structured bytes twice and releases all handles on stale or invalid data', async () => {
  const target = {};
  const release = vi.fn();
  let revision = 0;
  let json = '[1,2]';
  const openBody = vi.fn(async (reference,representation) => ({
    reference,representation,revision:String(++revision),body:new TextEncoder().encode(json),release
  }));
  const runtime = {[Symbol.for('@kubohiroya/turbowarp-named-data/registry')]:{openBody}};
  const read = structuredArray(runtime,target,'pixels',signal);
  await expect(runArray(read,sum,signal)).rejects.toThrow('Stale');
  expect(openBody).toHaveBeenCalledWith({namespace:'structured',kind:'structured',scope:'target',
    name:'pixels'},'json',{target,signal});
  expect(release.mock.calls).toEqual([['complete'],['complete']]);
  json = '[';
  await expect(read()).rejects.toThrow();
  expect(release).toHaveBeenLastCalledWith('error');
});
