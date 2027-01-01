import type { WorkerModule } from './runner.js';
/** They share one script. As modules of their own, they could move to other extensions under the same names. */
export declare const builtinModules: readonly WorkerModule[];
