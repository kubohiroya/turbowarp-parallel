/** What the blocks of tasks need from other extensions. All of it is looked up at each use, as they can be loaded later. */
import type {TaskRuntime} from './port.js';
import type {StageRenderer} from './stage-image.js';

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
  call(callee: string, args: unknown, targetId: string): Promise<unknown>;
  adopt?(promise: Promise<unknown>): {$promise: string};
}

export interface TaskBlocksRuntime extends TaskRuntime {
  getEditingTarget?(): {id: string} | null | undefined;
  renderer?: StageRenderer | undefined;
  stageWidth?: number;
  stageHeight?: number;
  requestRedraw?(): void;
}

const port = <T>(key: string) => (runtime: object | undefined): T | undefined =>
  runtime && Reflect.get(runtime, Symbol.for(key)) as T | undefined;

export const eventsOf = port<EventsPort>('@kubohiroya/turbowarp-events/events/v1');
export const symbolsOf = port<SymbolsPort>('@kubohiroya/turbowarp-named-values/symbols/v1');
export const scopesOf = port<ScopesPort>('@kubohiroya/turbowarp-named-values/scopes/v1');
export const functionsOf = port<FunctionCallsPort>('@kubohiroya/turbowarp-named-functions/function-calls/v1');
