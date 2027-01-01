import {expose, transfer, wrap} from 'comlink';
import {runTask, type Tasks} from './tasks/context.js';
import {pack, TASK_PROTOCOL, type TaskArray, type TaskHost, type TaskWorkerApi} from './tasks/protocol.js';

export {runTask} from './tasks/context.js';
export type {Task, TaskContext, TaskInput, TaskOutput, Tasks} from './tasks/context.js';
export type {RunResponse, TaskArray, TaskArrays, TaskHost, TaskShapes} from './tasks/protocol.js';

/** Keeps the names of the tasks for the type checker. */
export const defineTasks = <T extends Tasks>(tasks: T): T => tasks;

/** Comlink looks for the mark on a whole argument only. Deeper in an object it would be ignored without notice. */
const packMarked: typeof pack = (arrays) => {
  const packed = pack(arrays);
  transfer(packed.arrays, packed.transfers);
  return packed;
};

/** Where requests come from. Comlink is bundled, so its own type is not available to users of this module. */
export interface TaskEndpoint {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: object): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: object): void;
  start?: () => void;
}

/** Call this once in the entry of a Worker module. */
export function exposeTasks(tasks: Tasks, endpoint?: TaskEndpoint): void {
  const running = new Map<number, AbortController>();
  const api: TaskWorkerApi = {
    async run(request, port) {
      if (request.protocol !== TASK_PROTOCOL) {
        throw new Error(`This Worker module speaks protocol ${TASK_PROTOCOL}, not ${request.protocol}.`);
      }
      const controller = new AbortController();
      running.set(request.job, controller);
      try {
        const response = await runTask(tasks, request, wrap<TaskHost>(port) as unknown as TaskHost, controller.signal, packMarked);
        const {arrays, transfers} = pack(response.arrays);
        return transfer({...response, arrays}, transfers);
      } finally {
        running.delete(request.job);
        port.close();
      }
    },
    cancel(job) {
      running.get(job)?.abort(new DOMException('The task was cancelled.', 'AbortError'));
    }
  };
  expose(api, endpoint);
}

const PAGE = 65536;

/** Grows a WebAssembly memory to at least this many bytes. Views that were made before can no longer be used. */
export function reserveMemory(memory: WebAssembly.Memory, bytes: number): void {
  const missing = Math.ceil((bytes - memory.buffer.byteLength) / PAGE);
  if (missing > 0) memory.grow(missing);
}

type ArrayKind<T extends TaskArray> = new (buffer: ArrayBuffer, offset: number, length: number) => T;

/** Copies an array out of a WebAssembly memory, which itself can never be transferred. */
export function copyFromMemory<T extends TaskArray>(memory: WebAssembly.Memory, Kind: ArrayKind<T>, address: number, length: number): T {
  return new Kind(memory.buffer as ArrayBuffer, address, length).slice() as T;
}
