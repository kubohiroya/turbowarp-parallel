import type {ArrayInfo, ArrayRef, ArraysPort} from '@kubohiroya/turbowarp-arrays/port';
import type {TaskArray} from './protocol.js';

/** What 0.4.0 offered. The arrays themselves are in the table that all extensions share, see `installArrays` of turbowarp-arrays. */
export interface TaskBuffers {
  /** Takes the array over: the caller must not use it any more. */
  adopt(array: TaskArray, owner?: string): ArrayRef;
  /** For reading at once. Do not change or keep it: a task may take it away later. */
  read(ref: ArrayRef): TaskArray;
  info(ref: ArrayRef): ArrayInfo | undefined;
  release(ref: ArrayRef): boolean;
}

export const buffersOf = (arrays: ArraysPort): TaskBuffers => Object.freeze({
  adopt: (array: TaskArray, owner = '') => arrays.adopt(array, {owner}),
  read: (ref: ArrayRef) => arrays.read(ref).array,
  info: (ref: ArrayRef) => arrays.info(ref),
  release: (ref: ArrayRef) => arrays.release(ref)
});
