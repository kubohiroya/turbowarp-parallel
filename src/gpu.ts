import {validate, type Params} from './kernel.js';

// A small structural subset keeps the extension build independent of ambient WebGPU types.
interface BufferHandle {
  destroy(): void;
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
}

interface Device {
  limits: {
    maxBufferSize: number;
    maxStorageBufferBindingSize: number;
    maxComputeWorkgroupsPerDimension: number;
  };
  lost: Promise<{message: string}>;
  destroy(): void;
  pushErrorScope(filter: string): void;
  popErrorScope(): Promise<{message: string} | null>;
  createBuffer(description: {size: number; usage: number}): BufferHandle;
  createShaderModule(description: {code: string}): unknown;
  createComputePipelineAsync(description: unknown): Promise<{getBindGroupLayout(i: number): unknown}>;
  createBindGroup(description: unknown): unknown;
  createCommandEncoder(): {
    beginComputePass(): {
      setPipeline(pipeline: unknown): void;
      setBindGroup(index: number, group: unknown): void;
      dispatchWorkgroups(x: number, y: number): void;
      end(): void;
    };
    copyBufferToBuffer(from: BufferHandle, a: number, to: BufferHandle, b: number, length: number): void;
    finish(): unknown;
  };
  queue: {
    writeBuffer(target: BufferHandle, offset: number, data: ArrayBuffer): void;
    submit(commands: unknown[]): void;
    onSubmittedWorkDone(): Promise<void>;
  };
}
interface Adapter {
  info?: {vendor?: string; architecture?: string; description?: string; isFallbackAdapter?: boolean};
  isFallbackAdapter?: boolean;
  requestDevice(): Promise<Device>;
}
interface GPU {
  requestAdapter(): Promise<Adapter | null>;
}

// WebGPU GPUBufferUsage and GPUMapMode bit masks.
const MAP_READ = 1, COPY_SRC = 4, COPY_DST = 8, UNIFORM = 64, STORAGE = 128;
const shader = `
struct Region {
  width: u32, height: u32, first: u32, rows: u32,
  iterations: u32, minX: f32, minY: f32, spanX: f32, spanY: f32,
}
@group(0) @binding(0) var<uniform> p: Region;
@group(0) @binding(1) var<storage, read_write> pixels: array<u32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= p.width || id.y >= p.rows) { return; }
  let cx = p.minX + p.spanX * f32(id.x) / f32(p.width);
  let cy = p.minY + p.spanY * f32(p.first + id.y) / f32(p.height);
  var x = 0.0f;
  var y = 0.0f;
  var n = 0u;
  while (n < p.iterations && x*x + y*y <= 4.0) {
    let next = x*x - y*y + cx;
    y = 2.0*x*y + cy;
    x = next;
    n++;
  }
  let red = select((n * 12u) & 255u, 0u, n == p.iterations);
  pixels[id.y * p.width + id.x] =
    red | ((red >> 1u) << 8u) | ((red >> 2u) << 16u) | 0xff000000u;
}`;

// WebGPU requests have no abort parameter. Do not hold the job open until the driver responds.
// A device granted after cancellation belongs to the abandoned job and must be released.
function acquire<T>(request: Promise<T>, signal: AbortSignal, discard?: (resource: T) => void) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});
    if (signal.aborted) abort();
    request.then(resource => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) discard?.(resource);
      else resolve(resource);
    }, error => {
      signal.removeEventListener('abort', abort);
      reject(error);
    });
  });
}

/** Each render owns its device. Times are host wall-clock intervals including queue waits. */
export async function renderGPU(p: Params, start: number, end: number, signal: AbortSignal,
  inspectAdapter?: (adapter: Adapter) => void) {
  const t0 = performance.now();
  validate(p, start, end);
  signal.throwIfAborted();
  const gpu = (globalThis.navigator as unknown as {gpu?: GPU} | undefined)?.gpu;
  if (!gpu) throw new Error('WebGPU unavailable');
  const {width, height, iterations, minX = -2, maxX = 1, minY = -1.2, maxY = 1.2} = p;
  const rows = end - start;
  const size = width * rows * 4;
  const nx = Math.ceil(width / 8), ny = Math.ceil(rows / 8);
  const data = new ArrayBuffer(48);
  new Uint32Array(data).set([width, height, start, rows, iterations]);
  const bounds = new Float32Array(data, 20, 4);
  bounds.set([minX, minY, maxX - minX, maxY - minY]);
  if (!bounds.every(Number.isFinite) || !bounds[2] || !bounds[3] ||
    !Number.isFinite(Math.fround(bounds[2] * width)) || !Number.isFinite(Math.fround(bounds[3] * height))) {
    throw new RangeError('Plane outside WebGPU f32 range');
  }

  const adapter = await acquire(gpu.requestAdapter(), signal);
  signal.throwIfAborted();
  if (!adapter) throw new Error('WebGPU adapter unavailable');
  inspectAdapter?.(adapter);
  const device = await acquire(adapter.requestDevice(), signal, d => d.destroy());
  const buffers: BufferHandle[] = [];
  // Destruction need not resolve device.lost immediately. Race cancellation directly.
  let stop!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
  });
  signal.addEventListener('abort', stop, {once: true});
  try {
    signal.throwIfAborted();
    const limits = device.limits;
    if (size > Math.min(limits.maxBufferSize, limits.maxStorageBufferBindingSize) ||
        Math.max(nx, ny) > limits.maxComputeWorkgroupsPerDimension) {
      throw new RangeError('WebGPU dispatch exceeds device limits');
    }
    const lost = device.lost.then(info => {
      throw new Error('WebGPU device lost: ' + info.message);
    });
    // Handle loss even if synchronous validation fails before the first race.
    void lost.catch(() => {});
    const wait = async <T>(pending: Promise<T>) => {
      const value = await Promise.race([pending, lost, cancelled]);
      signal.throwIfAborted();
      return value;
    };
    const allocate = (size: number, usage: number) => {
      const buffer = device.createBuffer({size, usage});
      buffers.push(buffer);
      return buffer;
    };
    for (const filter of ['validation', 'out-of-memory', 'internal']) device.pushErrorScope(filter);
    const uniform = allocate(data.byteLength, UNIFORM | COPY_DST);
    const pixels = allocate(size, STORAGE | COPY_SRC);
    const staging = allocate(size, MAP_READ | COPY_DST);
    const pipeline = await wait(device.createComputePipelineAsync({
      layout: 'auto', compute: {module: device.createShaderModule({code: shader}), entryPoint: 'main'}
    }));
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [uniform, pixels].map((buffer, binding) => ({binding, resource: {buffer}}))
    });
    const t1 = performance.now();
    device.queue.writeBuffer(uniform, 0, data);
    await wait(device.queue.onSubmittedWorkDone());
    const t2 = performance.now();
    const compute = device.createCommandEncoder();
    const pass = compute.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(nx, ny);
    pass.end();
    device.queue.submit([compute.finish()]);
    await wait(device.queue.onSubmittedWorkDone());
    const t3 = performance.now();
    const copy = device.createCommandEncoder();
    copy.copyBufferToBuffer(pixels, 0, staging, 0, size);
    device.queue.submit([copy.finish()]);
    await wait(staging.mapAsync(MAP_READ));
    let rgba: Uint8ClampedArray<ArrayBuffer>;
    try {
      rgba = new Uint8ClampedArray(staging.getMappedRange().slice(0));
    } finally {
      staging.unmap();
    }
    const t4 = performance.now();
    for (let i = 0; i < 3; i++) {
      const error = await wait(device.popErrorScope());
      if (error) throw new Error('WebGPU: ' + error.message);
    }
    return {rgba, gpuInit: t1 - t0, gpuUpload: t2 - t1, gpuCompute: t3 - t2, gpuReadback: t4 - t3};
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener('abort', stop);
    for (const buffer of buffers) buffer.destroy();
    device.destroy();
  }
}
