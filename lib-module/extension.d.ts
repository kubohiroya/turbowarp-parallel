import type { ScratchApi } from './runtime-api.js';
import { type TracePort } from './metrics.js';
import { TaskBlocks } from './tasks/blocks.js';
type Args = Record<string, unknown>;
interface Util {
    thread: object;
    target: {
        id: string;
    };
}
export declare class ParallelExtension extends TaskBlocks {
    private scratch;
    private jobs;
    private ids;
    private events;
    private seq;
    private readonly wasm;
    private closeView;
    private runtime?;
    private overlay?;
    private port?;
    private threads;
    constructor(scratch: ScratchApi);
    connectTrace(port?: TracePort): void;
    private experiment?;
    private compare;
    arrayCompare(a: Args, util: Util): Promise<string>;
    computeCompare(a: Args): Promise<string>;
    reset(): void;
    getInfo(): {
        id: string;
        name: string;
        docsURI: string;
        blockIconURI: string;
        blocks: {
            opcode: string;
            blockType: string;
            text: string;
            isEdgeActivated: boolean;
            shouldRestartExistingThreads: boolean;
            arguments: {
                [k: string]: {
                    type: string;
                    defaultValue: string;
                } | {
                    type: string;
                    defaultValue: number;
                } | {
                    type: string;
                    defaultValue: number;
                };
            };
        }[];
        menus: {
            [k: string]: {
                acceptReporters: boolean;
                items: string | {
                    value: string;
                    text: string;
                }[];
            };
        };
    };
    available(a: Args): "yes" | "WebGPU unavailable" | "probe on run" | "WebAssembly unavailable" | "Worker unavailable" | "unsupported";
    cores(): number;
    last(_: Args, u: Util): number;
    eventJob(_: Args, u: Util): number;
    private find;
    private notify;
    submit(a: Args, u: Util): void;
    waitJob(a: Args, u: Util): Promise<void> | undefined;
    waitAll(_: Args, u: Util): Promise<void>;
    abort(a: Args, u: Util): void;
    task(a: Args, u: Util): number | "" | undefined;
    metric(a: Args, u: Util): string | number;
    pixel(a: Args, u: Util): number | "";
    inspect(a: Args, u: Util): void;
    panel(a: Args, u: Util): void;
    private openView;
    show(a: Args, u: Util): void;
}
export {};
