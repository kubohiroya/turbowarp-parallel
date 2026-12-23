import type { ScratchApi } from './runtime-api.js';
import { type TracePort } from './metrics.js';
type Args = Record<string, unknown>;
interface Util {
    thread: object;
    target: {
        id: string;
    };
}
export declare class ParallelExtension {
    private scratch;
    private jobs;
    private ids;
    private events;
    private seq;
    private runtime?;
    private overlay?;
    private port?;
    private threads;
    constructor(scratch: ScratchApi);
    connectTrace(port?: TracePort): void;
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
    };
    available(a: Args): "yes" | "probe on run" | "Worker unavailable" | "unsupported";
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
    show(a: Args, u: Util): void;
}
export {};
