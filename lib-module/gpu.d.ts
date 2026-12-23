import { type Params } from './kernel.js';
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
    lost: Promise<{
        message: string;
    }>;
    destroy(): void;
    pushErrorScope(filter: string): void;
    popErrorScope(): Promise<{
        message: string;
    } | null>;
    createBuffer(description: {
        size: number;
        usage: number;
    }): BufferHandle;
    createShaderModule(description: {
        code: string;
    }): unknown;
    createComputePipelineAsync(description: unknown): Promise<{
        getBindGroupLayout(i: number): unknown;
    }>;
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
    info?: {
        vendor?: string;
        architecture?: string;
        description?: string;
        isFallbackAdapter?: boolean;
    };
    isFallbackAdapter?: boolean;
    requestDevice(): Promise<Device>;
}
/** Each render owns its device. Times are host wall-clock intervals including queue waits. */
export declare function renderGPU(p: Params, start: number, end: number, signal: AbortSignal, inspectAdapter?: (adapter: Adapter) => void): Promise<{
    rgba: Uint8ClampedArray<ArrayBuffer>;
    gpuInit: number;
    gpuUpload: number;
    gpuCompute: number;
    gpuReadback: number;
}>;
export {};
