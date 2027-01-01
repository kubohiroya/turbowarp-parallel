const port = (key) => (runtime) => runtime && Reflect.get(runtime, Symbol.for(key));
export const eventsOf = port('@kubohiroya/turbowarp-events/events/v1');
export const symbolsOf = port('@kubohiroya/turbowarp-named-values/symbols/v1');
export const scopesOf = port('@kubohiroya/turbowarp-named-values/scopes/v1');
export const functionsOf = port('@kubohiroya/turbowarp-named-functions/function-calls/v1');
