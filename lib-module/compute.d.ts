export type ComputeBlock = {
    op: 'input';
} | {
    op: 'constant';
    value: number;
} | {
    op: 'add' | 'less';
    left: number;
    right: number;
} | {
    op: 'select';
    condition: number;
    yes: number;
    no: number;
} | {
    op: 'output';
    source: number;
};
type ValueType = 'i32' | 'bool' | 'u8';
type Instruction = ComputeBlock & {
    type: ValueType;
};
export type ComputeIR = {
    version: 1;
    instructions: Instruction[];
};
export declare function brightnessBlocks(delta?: number): ComputeBlock[];
export declare function compileBlocks(blocks: unknown): ComputeIR;
export declare function evaluateIR(ir: unknown, pixels: number[]): number[];
export declare function evaluateWorker(ir: unknown, pixels: number[], signal?: AbortSignal): Promise<number[]>;
export {};
