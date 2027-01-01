import {extensionConfig} from './config.js';
import {ParallelExtension} from './extension.js';
import type {ExtensionModuleMetadata, ScratchApi} from './runtime-api.js';

export type {
  ExtensionModuleMetadata,
  ScratchApi,
  ScratchTranslate,
  TurboWarpExtension
} from './runtime-api.js';

export {WORKER_TASKS_PORT} from './tasks/port.js';
export type {WorkerTasksPort} from './tasks/port.js';
export type {
  BufferInput, PassMode, TaskHandle, TaskHooks, TaskOutcome, TaskRequest, TaskState, TaskStats, TaskUses, WorkerModule
} from './tasks/runner.js';
export type {BufferInfo, BufferRef, BufferState, BufferTable} from './tasks/buffers.js';
export type {TaskArray, TaskArrays, TaskError, TaskErrorCode} from './tasks/protocol.js';

/** Readable before any host API is available. */
export const bundleModuleMetadata: ExtensionModuleMetadata = Object.freeze({
  formatVersion: 1,
  id: extensionConfig.id,
  unsandboxed: extensionConfig.unsandboxed ? 'required' : 'not-needed'
});

/** The caller owns initialization order and registration; this function does not register. */
export function createExtension(scratch: ScratchApi): ParallelExtension {
  return new ParallelExtension(scratch);
}
