import { TaskError } from './protocol.js';
const port = (key) => (runtime) => runtime && Reflect.get(runtime, Symbol.for(key));
export const eventsOf = port('@kubohiroya/turbowarp-events/events/v1');
export const symbolsOf = port('@kubohiroya/turbowarp-named-values/symbols/v1');
export const scopesOf = port('@kubohiroya/turbowarp-named-values/scopes/v1');
export const functionsOf = port('@kubohiroya/turbowarp-named-functions/function-calls/v1');
/** Calls a function in the way that the loaded version offers, and rejects if it gives no answer. */
export async function callFunction(calls, callee, args, targetId) {
    if (calls.callResult) {
        const result = await calls.callResult(callee, args, targetId);
        if (!result.ok)
            throw new Error(result.message);
        return result.value;
    }
    if (!calls.call)
        throw new TaskError('UNAVAILABLE', 'This version of TurboWarp Named Functions offers no way to call a function.');
    return calls.call(callee, args, targetId);
}
