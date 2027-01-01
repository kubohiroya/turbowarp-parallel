import {installArrays, type ArraysPort} from '@kubohiroya/turbowarp-arrays/port';

/** The table of a VM. Its totals are not part of the port. */
export const arraysOf = (runtime: object = {}) => installArrays(runtime) as ArraysPort & {readonly count: number; readonly bytes: number};
