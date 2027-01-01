/** What the blocks of tasks need from other extensions. All of it is looked up at each use, as they can be loaded later. */
import type {TaskRuntime} from './port.js';
import {TaskError} from './protocol.js';

export interface EventContext {readonly data: unknown}
type Result<T> = {ok: true; value: T} | {ok: false; code: string};
export interface EventSender {
  sendAndWait(event: string, data: unknown): Promise<Result<unknown>>;
  receivers(event: string): Result<unknown>;
}
interface EventsPort {
  forTarget(target: object): EventSender;
  contextFor(thread: object): EventContext | undefined;
}
interface SymbolsPort {
  registerMenu?(menu: {opcode: string; field: string; use: 'event'}): void;
  menuItems?(targetId: string, use: 'event'): {text: string; value: string}[];
}
interface ScopesPort {
  /** Since Named Values 0.10.0. */
  read?(names: readonly string[], blockId: string, thread: object): Record<string, unknown>;
}
interface FunctionCallsPort {
  resolve(callee: string, targetId: string): object | undefined;
  /** Since Named Functions 0.30.0. Does not reject. */
  callResult?(callee: string, args: unknown, targetId: string): Promise<{ok: true; value: unknown} | {ok: false; code: string; message: string}>;
  /** Until 0.29.1. */
  call?(callee: string, args: unknown, targetId: string): Promise<unknown>;
  adopt?(promise: Promise<unknown>): {$promise: string};
}

export interface TaskBlocksRuntime extends TaskRuntime {
  getEditingTarget?(): {id: string} | null | undefined;
}

const port = <T>(key: string) => (runtime: object | undefined): T | undefined =>
  runtime && Reflect.get(runtime, Symbol.for(key)) as T | undefined;

export const eventsOf = port<EventsPort>('@kubohiroya/turbowarp-events/events/v1');
export const symbolsOf = port<SymbolsPort>('@kubohiroya/turbowarp-named-values/symbols/v1');
export const scopesOf = port<ScopesPort>('@kubohiroya/turbowarp-named-values/scopes/v1');
export const functionsOf = port<FunctionCallsPort>('@kubohiroya/turbowarp-named-functions/function-calls/v1');

/** Calls a function in the way that the loaded version offers, and rejects if it gives no answer. */
export async function callFunction(calls: FunctionCallsPort, callee: string, args: unknown, targetId: string): Promise<unknown> {
  if (calls.callResult) {
    const result = await calls.callResult(callee, args, targetId);
    if (!result.ok) throw new Error(result.message);
    return result.value;
  }
  if (!calls.call) throw new TaskError('UNAVAILABLE', 'This version of TurboWarp Named Functions offers no way to call a function.');
  return calls.call(callee, args, targetId);
}
