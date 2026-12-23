export interface ArrayBinding {
    name: string;
    revision: string | number;
    value: unknown;
    current?: () => boolean;
}
export interface ArrayOptions {
    operation: 'brightness' | 'sum';
    delta?: number;
    workers: number;
}
export interface ArrayResult {
    sequential: number | number[];
    parallel: number | number[];
    parts: number;
}
export declare function structuredArray(runtime: object, target: object, name: string, signal: AbortSignal): () => Promise<ArrayBinding>;
export declare function arrayKernel(values: number[], operation: ArrayOptions['operation'], delta: number): number | number[];
export declare function runArray(read: () => ArrayBinding | Promise<ArrayBinding>, { operation, delta, workers }: ArrayOptions, signal: AbortSignal, commit?: (result: ArrayResult) => void): Promise<ArrayResult>;
