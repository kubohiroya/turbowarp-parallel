import {afterEach, expect, it, vi} from 'vitest';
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
  let lose!: (value: {message: string}) => void;
  const lost = new Promise<{message: string}>(resolve => {lose = resolve;});
  const device = {
    limits: {maxStorageBufferBindingSize: 1 << 20, maxBufferSize: 1 << 20, maxComputeWorkgroupsPerDimension: 100},
    lost, destroy: vi.fn(() => lose({message: 'destroyed'})),
    createBuffer: ({size}: {size: number}) => ({
      destroy: destroyBuffer, unmap, mapAsync: async () => {}, getMappedRange: () => new ArrayBuffer(size)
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
  return {device, destroyBuffer, dispatch, unmap, lose};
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
