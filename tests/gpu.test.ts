import {afterEach, expect, it, vi} from 'vitest';
import {ParallelExtension} from '../src/extension.js';
import type {ScratchApi} from '../src/runtime-api.js';
import {renderGPU} from '../src/gpu.js';

const p = {width: 17, height: 19, iterations: 32};
const run = (signal = new AbortController().signal) => renderGPU(p, 3, 14, signal);
afterEach(() => {vi.unstubAllGlobals();});

it('rejects missing APIs and adapters instead of substituting CPU work', async () => {
  vi.stubGlobal('navigator', {});
  await expect(run()).rejects.toThrow('WebGPU unavailable');
  vi.stubGlobal('navigator', {gpu: {requestAdapter: async () => null}});
  await expect(run()).rejects.toThrow('adapter unavailable');
  await expect(renderGPU(p, 3, 20, new AbortController().signal)).rejects.toThrow(RangeError);
});

function mockGPU() {
  const destroyBuffer = vi.fn();
  const dispatch = vi.fn();
  const unmap = vi.fn();
  const mapAsync = vi.fn(async () => {});
  const read = vi.fn();
  let lose!: (value: {message: string}) => void;
  const lost = new Promise<{message: string}>(resolve => {lose = resolve;});
  const device = {
    limits: {maxStorageBufferBindingSize: 1 << 20, maxBufferSize: 1 << 20, maxComputeWorkgroupsPerDimension: 100},
    lost, destroy: vi.fn(() => lose({message: 'destroyed'})),
    createBuffer: ({size}: {size: number}) => ({
      destroy: destroyBuffer, unmap, mapAsync, getMappedRange: () => {
        read();
        return new ArrayBuffer(size);
      }
    }),
    pushErrorScope: vi.fn(), popErrorScope: vi.fn(async (): Promise<{message: string} | null> => null),
    createBindGroup: vi.fn(), createShaderModule: vi.fn(),
    createComputePipelineAsync: vi.fn(async () => ({getBindGroupLayout: vi.fn()})),
    queue: {writeBuffer: vi.fn(), onSubmittedWorkDone: vi.fn(async () => {}), submit: vi.fn()},
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: vi.fn(), setBindGroup: vi.fn(), dispatchWorkgroups: dispatch, end: vi.fn()
      }),
      finish: vi.fn(), copyBufferToBuffer: vi.fn()
    })
  };
  vi.stubGlobal('navigator', {gpu: {requestAdapter: async () => ({requestDevice: async () => device})}});
  return {device, destroyBuffer, dispatch, unmap, lose, mapAsync, read};
}

it('dispatches complete 8x8 groups for partial rows and releases every buffer', async () => {
  const {device, destroyBuffer, dispatch, unmap} = mockGPU();
  const result = await run();
  expect(result.rgba).toHaveLength(17 * 11 * 4);
  expect(dispatch).toHaveBeenCalledWith(3, 2);
  expect(device.queue.submit).toHaveBeenCalledTimes(2);
  expect(device.queue.onSubmittedWorkDone).toHaveBeenCalledTimes(2);
  expect(unmap).toHaveBeenCalledOnce();
  expect(destroyBuffer).toHaveBeenCalledTimes(3);
  expect(device.destroy).toHaveBeenCalledOnce();
});

it('rejects dispatches exceeding limits before creating GPU buffers', async () => {
  const {device, destroyBuffer} = mockGPU();
  device.limits.maxStorageBufferBindingSize = 4;
  await expect(run()).rejects.toThrow('limits');
  expect(destroyBuffer).not.toHaveBeenCalled();
  expect(device.destroy).toHaveBeenCalledOnce();
});

it.each(['loss', 'abort'])('rejects stale results after %s, then allows a new run', async cause => {
  const {device, lose, destroyBuffer} = mockGPU();
  const controller = new AbortController();
  device.queue.onSubmittedWorkDone.mockImplementationOnce(() => {
    if (cause === 'loss') lose({message: 'disconnected'});
    else controller.abort();
    return new Promise<void>(() => {});
  });
  await expect(run(controller.signal)).rejects.toThrow(cause === 'loss' ? /disconnected/ : /abort/i);
  expect(destroyBuffer).toHaveBeenCalledTimes(3);
  mockGPU();
  await expect(run()).resolves.toHaveProperty('rgba');
});

it('surfaces a scoped validation failure after readback', async () => {
  const {device, destroyBuffer} = mockGPU();
  device.popErrorScope.mockResolvedValueOnce({message: 'invalid'});
  await expect(run()).rejects.toThrow('invalid');
  expect(destroyBuffer).toHaveBeenCalledTimes(3);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {promise, resolve};
}

it('releases a device granted after cancellation without waiting for it', async () => {
  const {device} = mockGPU();
  const pending = deferred<typeof device>();
  const requested = deferred<void>();
  const controller = new AbortController();
  vi.stubGlobal('navigator', {gpu: {requestAdapter: async () => ({
    requestDevice: () => {requested.resolve(); return pending.promise;}
  })}});
  const abandoned = run(controller.signal);
  await requested.promise;
  controller.abort();
  await expect(abandoned).rejects.toMatchObject({name: 'AbortError'});
  pending.resolve(device);
  await pending.promise;
  expect(device.destroy).toHaveBeenCalledOnce();
  expect(device.createComputePipelineAsync).not.toHaveBeenCalled();
});

it('cancels a pending adapter request and surfaces device acquisition errors', async () => {
  const controller = new AbortController();
  const requestDevice = vi.fn(async () => {throw Error('device refused');});
  const pending = deferred<{requestDevice: typeof requestDevice}>();
  vi.stubGlobal('navigator', {gpu: {requestAdapter: () => pending.promise}});
  const abandoned = run(controller.signal);
  controller.abort();
  await expect(abandoned).rejects.toMatchObject({name: 'AbortError'});
  pending.resolve({requestDevice});
  await pending.promise;
  expect(requestDevice).not.toHaveBeenCalled();
  await expect(run()).rejects.toThrow('device refused');
});

it.each(['loss','abort','reset'])('isolates a stale map completion after %s and a fresh GPU run', async cause => {
  const events: string[] = [];
  const api = new ParallelExtension({vm: {runtime: {
    startHats: (name: string) => {events.push(name); return [];}
  }}} as unknown as ScratchApi);
  const u = {thread: {}, target: {id: 'Stage'}};
  const args = {SIZE: 17, FROM: 3, TO: 14, MODE: 'gpu', ITER: 32, COUNT: 1, ROWS: 1, SEND: 'copy'};
  const old = mockGPU();
  const mapping = deferred<void>();
  const delayed = deferred<void>();
  old.mapAsync.mockImplementationOnce(() => {
    mapping.resolve();
    return delayed.promise;
  });
  api.submit(args, u);
  const first = api.last({}, u);
  const done = api.waitJob({ID:first}, u);
  await mapping.promise;
  if (cause === 'loss') old.lose({message:'injected loss'});
  else if (cause === 'reset') api.reset();
  else api.abort({ID:first}, u);
  await done;
  expect(old.destroyBuffer).toHaveBeenCalledTimes(3);
  expect(old.device.destroy).toHaveBeenCalledOnce();
  expect(api.metric({ID:first, FIELD:'state'},u)).toBe(
    cause === 'loss' ? 'failed' : cause === 'reset' ? 'unknown job' : 'cancelled');
  expect(events.filter(n => n.endsWith('_failed'))).toHaveLength(cause === 'loss' ? 1 : 0);
  if (cause === 'reset') expect(events).toHaveLength(0);
  const fresh = mockGPU();
  api.submit(args, u);
  const second = api.last({}, u);
  expect(second).not.toBe(first);
  await api.waitJob({ID:second}, u);
  const notifications = [...events];
  delayed.resolve();
  await delayed.promise;
  await Promise.resolve();
  expect(events).toEqual(notifications);
  expect(events.filter(n => n.endsWith('_completed'))).toHaveLength(1);
  expect(old.read).not.toHaveBeenCalled();
  expect(api.pixel({ID:first,X:0,Y:3},u)).toBe('');
  expect(api.metric({ID:second,FIELD:'state'},u)).toBe('done');
  expect(api.metric({ID:second,FIELD:'actual'},u)).toBe('gpu');
  expect(fresh.unmap).toHaveBeenCalledOnce();
  expect(fresh.destroyBuffer).toHaveBeenCalledTimes(3);
  expect(fresh.device.destroy).toHaveBeenCalledOnce();
});
