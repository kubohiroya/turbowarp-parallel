// src/extension-config.json
var extension_config_default = {
  id: "kubohiroyaparallel",
  slug: "parallel",
  name: "TurboWarp-Parallel",
  description: "Explore task scheduling and Worker communication with Mandelbrot images in TurboWarp.",
  author: "Hiroya Kubo",
  license: "MPL-2.0",
  unsandboxed: true,
  docsURI: "https://kubohiroya.github.io/turbowarp-parallel/",
  blockIconURI: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+PHJlY3Qgd2lkdGg9IjQ4IiBoZWlnaHQ9IjQ4IiByeD0iMTAiIGZpbGw9IiMxMDM3NTUiLz48cGF0aCBzdHJva2U9IiM3ZGY2ZDUiIGZpbGw9Im5vbmUiIHN0cm9rZS13aWR0aD0iNCIgZD0iTTQgMjRoNDBNMTAgMjRsOC0xM2gxMmw4IDEzLTggMTNIMThaIi8+PGNpcmNsZSBjeD0iMjQiIGN5PSIyNCIgcj0iNSIgZmlsbD0iI2ZmY2I1OCIvPjwvc3ZnPgo="
};

// src/config.ts
var extensionConfig = Object.freeze(extension_config_default);

// src/block-definitions.json
var block_definitions_default = {
  extensionName: "TurboWarp-Parallel",
  blocks: [
    {
      opcode: "available",
      blockType: "REPORTER",
      text: "support for [NAME]",
      description: "JS main/yield, Worker static/dynamic. Worker availability is provisional until launch.",
      arguments: {
        NAME: {
          type: "STRING",
          defaultValue: "dynamic"
        }
      }
    },
    {
      opcode: "cores",
      blockType: "REPORTER",
      text: "logical processors",
      description: "A browser hint. The pool is limited to eight Workers.",
      arguments: {}
    },
    {
      opcode: "submit",
      blockType: "COMMAND",
      text: "Mandelbrot [SIZE] iterations [ITER] rows [FROM] to [TO] mode [MODE] workers [COUNT] band [ROWS] send [SEND]",
      description: "Submit a job. Use main, yield, static or dynamic. Row indices start at zero, end exclusive, -1 for full height. Use copy or transfer.",
      arguments: {
        SIZE: {
          type: "NUMBER",
          defaultValue: 320
        },
        ITER: {
          type: "NUMBER",
          defaultValue: 512
        },
        FROM: {
          type: "NUMBER",
          defaultValue: 0
        },
        TO: {
          type: "NUMBER",
          defaultValue: -1
        },
        MODE: {
          type: "STRING",
          defaultValue: "dynamic"
        },
        COUNT: {
          type: "NUMBER",
          defaultValue: 4
        },
        ROWS: {
          type: "NUMBER",
          defaultValue: 10
        },
        SEND: {
          type: "STRING",
          defaultValue: "transfer"
        }
      }
    },
    {
      opcode: "last",
      blockType: "REPORTER",
      text: "last job ID",
      description: "Most recent job in this script.",
      arguments: {}
    },
    {
      opcode: "waitJob",
      blockType: "COMMAND",
      text: "wait for job [ID]",
      description: "Use last for the current script.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "waitAll",
      blockType: "COMMAND",
      text: "wait for all jobs",
      description: "Wait for the current target\u2019s pending jobs.",
      arguments: {}
    },
    {
      opcode: "abort",
      blockType: "COMMAND",
      text: "cancel job [ID]",
      description: "Stop work and settle waiters.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "metric",
      blockType: "REPORTER",
      text: "job [ID] field [FIELD]",
      description: "state, error, requested, actual, ms, compute, wait, roundtrip, draw, bytes, frame, progress, tasks, workers, speedup, efficiency, median or match.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        },
        FIELD: {
          type: "STRING",
          defaultValue: "ms"
        }
      }
    },
    {
      opcode: "task",
      blockType: "REPORTER",
      text: "job [ID] task [TASK] field [FIELD]",
      description: "One-based task. Inspect start, end, worker, bytes and lifecycle timestamps.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        },
        TASK: {
          type: "NUMBER",
          defaultValue: 1
        },
        FIELD: {
          type: "STRING",
          defaultValue: "worker"
        }
      }
    },
    {
      opcode: "pixel",
      blockType: "REPORTER",
      text: "job [ID] pixel x [X] y [Y]",
      description: "RGB as a packed integer. Empty for unavailable pixels.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        },
        X: {
          type: "NUMBER",
          defaultValue: 0
        },
        Y: {
          type: "NUMBER",
          defaultValue: 0
        }
      }
    },
    {
      opcode: "show",
      blockType: "COMMAND",
      text: "show job [ID] on stage",
      description: "Show the result with a stage overlay. Stop to remove.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "completed",
      blockType: "HAT",
      text: "when parallel completed",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "failed",
      blockType: "HAT",
      text: "when parallel failed",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "idle",
      blockType: "HAT",
      text: "when parallel idle",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "allDone",
      blockType: "HAT",
      text: "when parallel allDone",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "eventJob",
      blockType: "REPORTER",
      text: "event job ID",
      description: "Job for this event thread.",
      arguments: {}
    }
  ]
};

// node_modules/.pnpm/comlink@4.4.2/node_modules/comlink/dist/esm/comlink.mjs
var proxyMarker = Symbol("Comlink.proxy");
var createEndpoint = Symbol("Comlink.endpoint");
var releaseProxy = Symbol("Comlink.releaseProxy");
var finalizer = Symbol("Comlink.finalizer");
var throwMarker = Symbol("Comlink.thrown");
var isObject = (val) => typeof val === "object" && val !== null || typeof val === "function";
var proxyTransferHandler = {
  canHandle: (val) => isObject(val) && val[proxyMarker],
  serialize(obj) {
    const { port1, port2 } = new MessageChannel();
    expose(obj, port1);
    return [port2, [port2]];
  },
  deserialize(port) {
    port.start();
    return wrap(port);
  }
};
var throwTransferHandler = {
  canHandle: (value) => isObject(value) && throwMarker in value,
  serialize({ value }) {
    let serialized;
    if (value instanceof Error) {
      serialized = {
        isError: true,
        value: {
          message: value.message,
          name: value.name,
          stack: value.stack
        }
      };
    } else {
      serialized = { isError: false, value };
    }
    return [serialized, []];
  },
  deserialize(serialized) {
    if (serialized.isError) {
      throw Object.assign(new Error(serialized.value.message), serialized.value);
    }
    throw serialized.value;
  }
};
var transferHandlers = /* @__PURE__ */ new Map([
  ["proxy", proxyTransferHandler],
  ["throw", throwTransferHandler]
]);
function isAllowedOrigin(allowedOrigins, origin) {
  for (const allowedOrigin of allowedOrigins) {
    if (origin === allowedOrigin || allowedOrigin === "*") {
      return true;
    }
    if (allowedOrigin instanceof RegExp && allowedOrigin.test(origin)) {
      return true;
    }
  }
  return false;
}
function expose(obj, ep = globalThis, allowedOrigins = ["*"]) {
  ep.addEventListener("message", function callback(ev) {
    if (!ev || !ev.data) {
      return;
    }
    if (!isAllowedOrigin(allowedOrigins, ev.origin)) {
      console.warn(`Invalid origin '${ev.origin}' for comlink proxy`);
      return;
    }
    const { id, type, path } = Object.assign({ path: [] }, ev.data);
    const argumentList = (ev.data.argumentList || []).map(fromWireValue);
    let returnValue;
    try {
      const parent = path.slice(0, -1).reduce((obj2, prop) => obj2[prop], obj);
      const rawValue = path.reduce((obj2, prop) => obj2[prop], obj);
      switch (type) {
        case "GET":
          {
            returnValue = rawValue;
          }
          break;
        case "SET":
          {
            parent[path.slice(-1)[0]] = fromWireValue(ev.data.value);
            returnValue = true;
          }
          break;
        case "APPLY":
          {
            returnValue = rawValue.apply(parent, argumentList);
          }
          break;
        case "CONSTRUCT":
          {
            const value = new rawValue(...argumentList);
            returnValue = proxy(value);
          }
          break;
        case "ENDPOINT":
          {
            const { port1, port2 } = new MessageChannel();
            expose(obj, port2);
            returnValue = transfer(port1, [port1]);
          }
          break;
        case "RELEASE":
          {
            returnValue = void 0;
          }
          break;
        default:
          return;
      }
    } catch (value) {
      returnValue = { value, [throwMarker]: 0 };
    }
    Promise.resolve(returnValue).catch((value) => {
      return { value, [throwMarker]: 0 };
    }).then((returnValue2) => {
      const [wireValue, transferables] = toWireValue(returnValue2);
      ep.postMessage(Object.assign(Object.assign({}, wireValue), { id }), transferables);
      if (type === "RELEASE") {
        ep.removeEventListener("message", callback);
        closeEndPoint(ep);
        if (finalizer in obj && typeof obj[finalizer] === "function") {
          obj[finalizer]();
        }
      }
    }).catch((error) => {
      const [wireValue, transferables] = toWireValue({
        value: new TypeError("Unserializable return value"),
        [throwMarker]: 0
      });
      ep.postMessage(Object.assign(Object.assign({}, wireValue), { id }), transferables);
    });
  });
  if (ep.start) {
    ep.start();
  }
}
function isMessagePort(endpoint) {
  return endpoint.constructor.name === "MessagePort";
}
function closeEndPoint(endpoint) {
  if (isMessagePort(endpoint))
    endpoint.close();
}
function wrap(ep, target) {
  const pendingListeners = /* @__PURE__ */ new Map();
  ep.addEventListener("message", function handleMessage(ev) {
    const { data } = ev;
    if (!data || !data.id) {
      return;
    }
    const resolver = pendingListeners.get(data.id);
    if (!resolver) {
      return;
    }
    try {
      resolver(data);
    } finally {
      pendingListeners.delete(data.id);
    }
  });
  return createProxy(ep, pendingListeners, [], target);
}
function throwIfProxyReleased(isReleased) {
  if (isReleased) {
    throw new Error("Proxy has been released and is not useable");
  }
}
function releaseEndpoint(ep) {
  return requestResponseMessage(ep, /* @__PURE__ */ new Map(), {
    type: "RELEASE"
  }).then(() => {
    closeEndPoint(ep);
  });
}
var proxyCounter = /* @__PURE__ */ new WeakMap();
var proxyFinalizers = "FinalizationRegistry" in globalThis && new FinalizationRegistry((ep) => {
  const newCount = (proxyCounter.get(ep) || 0) - 1;
  proxyCounter.set(ep, newCount);
  if (newCount === 0) {
    releaseEndpoint(ep);
  }
});
function registerProxy(proxy2, ep) {
  const newCount = (proxyCounter.get(ep) || 0) + 1;
  proxyCounter.set(ep, newCount);
  if (proxyFinalizers) {
    proxyFinalizers.register(proxy2, ep, proxy2);
  }
}
function unregisterProxy(proxy2) {
  if (proxyFinalizers) {
    proxyFinalizers.unregister(proxy2);
  }
}
function createProxy(ep, pendingListeners, path = [], target = function() {
}) {
  let isProxyReleased = false;
  const proxy2 = new Proxy(target, {
    get(_target, prop) {
      throwIfProxyReleased(isProxyReleased);
      if (prop === releaseProxy) {
        return () => {
          unregisterProxy(proxy2);
          releaseEndpoint(ep);
          pendingListeners.clear();
          isProxyReleased = true;
        };
      }
      if (prop === "then") {
        if (path.length === 0) {
          return { then: () => proxy2 };
        }
        const r = requestResponseMessage(ep, pendingListeners, {
          type: "GET",
          path: path.map((p) => p.toString())
        }).then(fromWireValue);
        return r.then.bind(r);
      }
      return createProxy(ep, pendingListeners, [...path, prop]);
    },
    set(_target, prop, rawValue) {
      throwIfProxyReleased(isProxyReleased);
      const [value, transferables] = toWireValue(rawValue);
      return requestResponseMessage(ep, pendingListeners, {
        type: "SET",
        path: [...path, prop].map((p) => p.toString()),
        value
      }, transferables).then(fromWireValue);
    },
    apply(_target, _thisArg, rawArgumentList) {
      throwIfProxyReleased(isProxyReleased);
      const last = path[path.length - 1];
      if (last === createEndpoint) {
        return requestResponseMessage(ep, pendingListeners, {
          type: "ENDPOINT"
        }).then(fromWireValue);
      }
      if (last === "bind") {
        return createProxy(ep, pendingListeners, path.slice(0, -1));
      }
      const [argumentList, transferables] = processArguments(rawArgumentList);
      return requestResponseMessage(ep, pendingListeners, {
        type: "APPLY",
        path: path.map((p) => p.toString()),
        argumentList
      }, transferables).then(fromWireValue);
    },
    construct(_target, rawArgumentList) {
      throwIfProxyReleased(isProxyReleased);
      const [argumentList, transferables] = processArguments(rawArgumentList);
      return requestResponseMessage(ep, pendingListeners, {
        type: "CONSTRUCT",
        path: path.map((p) => p.toString()),
        argumentList
      }, transferables).then(fromWireValue);
    }
  });
  registerProxy(proxy2, ep);
  return proxy2;
}
function myFlat(arr) {
  return Array.prototype.concat.apply([], arr);
}
function processArguments(argumentList) {
  const processed = argumentList.map(toWireValue);
  return [processed.map((v) => v[0]), myFlat(processed.map((v) => v[1]))];
}
var transferCache = /* @__PURE__ */ new WeakMap();
function transfer(obj, transfers) {
  transferCache.set(obj, transfers);
  return obj;
}
function proxy(obj) {
  return Object.assign(obj, { [proxyMarker]: true });
}
function toWireValue(value) {
  for (const [name, handler] of transferHandlers) {
    if (handler.canHandle(value)) {
      const [serializedValue, transferables] = handler.serialize(value);
      return [
        {
          type: "HANDLER",
          name,
          value: serializedValue
        },
        transferables
      ];
    }
  }
  return [
    {
      type: "RAW",
      value
    },
    transferCache.get(value) || []
  ];
}
function fromWireValue(value) {
  switch (value.type) {
    case "HANDLER":
      return transferHandlers.get(value.name).deserialize(value.value);
    case "RAW":
      return value.value;
  }
}
function requestResponseMessage(ep, pendingListeners, msg, transfers) {
  return new Promise((resolve) => {
    const id = generateUUID();
    pendingListeners.set(id, resolve);
    if (ep.start) {
      ep.start();
    }
    ep.postMessage(Object.assign({ id }, msg), transfers);
  });
}
function generateUUID() {
  return new Array(4).fill(0).map(() => Math.floor(Math.random() * Number.MAX_SAFE_INTEGER).toString(16)).join("-");
}

// src/kernel.ts
function integer(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer in [${min}, ${max}]`);
  }
}
function validate(p, start, end) {
  integer(p.width, 1, 1024, "width");
  integer(p.height, 1, 1024, "height");
  integer(p.iterations, 1, 4096, "iterations");
  integer(start, 0, p.height - 1, "start");
  integer(end, start + 1, p.height, "end");
  const { minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
  if (![minX, maxX, minY, maxY, maxX - minX, maxY - minY].every(Number.isFinite) || maxX <= minX || maxY <= minY) throw new RangeError("Invalid complex plane bounds");
}
function counts(p, start = 0, end = p.height) {
  validate(p, start, end);
  const { width, height, iterations, minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
  const result = new Uint16Array(width * (end - start));
  let index = 0;
  for (let row = start; row < end; row++) {
    const cy = minY + (maxY - minY) * row / height;
    for (let column = 0; column < width; column++) {
      const cx = minX + (maxX - minX) * column / width;
      let x = 0, y = 0, n = 0;
      while (n < iterations && x * x + y * y <= 4) {
        const next = x * x - y * y + cx;
        y = 2 * x * y + cy;
        x = next;
        n++;
      }
      result[index++] = n;
    }
  }
  return result;
}
function colorize(values, iterations) {
  const result = new Uint8ClampedArray(4 * values.length);
  let i = 0;
  for (const value of values) {
    const red = value === iterations ? 0 : value * 12 % 256;
    result[i++] = red;
    result[i++] = red >> 1;
    result[i++] = red >> 2;
    result[i++] = 255;
  }
  return result;
}
function render(p, start = 0, end = p.height) {
  return colorize(counts(p, start, end), p.iterations);
}

// src/worker-source.ts
var worker_source_default = '"use strict";(()=>{var U=Symbol("Comlink.proxy"),W=Symbol("Comlink.endpoint"),X=Symbol("Comlink.releaseProxy"),R=Symbol("Comlink.finalizer"),E=Symbol("Comlink.thrown"),z=e=>typeof e=="object"&&e!==null||typeof e=="function",_={canHandle:e=>z(e)&&e[U],serialize(e){let{port1:r,port2:t}=new MessageChannel;return M(e,r),[t,[t]]},deserialize(e){return e.start(),$(e)}},D={canHandle:e=>z(e)&&E in e,serialize({value:e}){let r;return e instanceof Error?r={isError:!0,value:{message:e.message,name:e.name,stack:e.stack}}:r={isError:!1,value:e},[r,[]]},deserialize(e){throw e.isError?Object.assign(new Error(e.value.message),e.value):e.value}},L=new Map([["proxy",_],["throw",D]]);function F(e,r){for(let t of e)if(r===t||t==="*"||t instanceof RegExp&&t.test(r))return!0;return!1}function M(e,r=globalThis,t=["*"]){r.addEventListener("message",function a(n){if(!n||!n.data)return;if(!F(t,n.origin)){console.warn(`Invalid origin \'${n.origin}\' for comlink proxy`);return}let{id:s,type:o,path:l}=Object.assign({path:[]},n.data),f=(n.data.argumentList||[]).map(h),i;try{let c=l.slice(0,-1).reduce((u,g)=>u[g],e),m=l.reduce((u,g)=>u[g],e);switch(o){case"GET":i=m;break;case"SET":c[l.slice(-1)[0]]=h(n.data.value),i=!0;break;case"APPLY":i=m.apply(c,f);break;case"CONSTRUCT":{let u=new m(...f);i=J(u)}break;case"ENDPOINT":{let{port1:u,port2:g}=new MessageChannel;M(e,g),i=T(u,[u])}break;case"RELEASE":i=void 0;break;default:return}}catch(c){i={value:c,[E]:0}}Promise.resolve(i).catch(c=>({value:c,[E]:0})).then(c=>{let[m,u]=A(c);r.postMessage(Object.assign(Object.assign({},m),{id:s}),u),o==="RELEASE"&&(r.removeEventListener("message",a),N(r),R in e&&typeof e[R]=="function"&&e[R]())}).catch(c=>{let[m,u]=A({value:new TypeError("Unserializable return value"),[E]:0});r.postMessage(Object.assign(Object.assign({},m),{id:s}),u)})}),r.start&&r.start()}function j(e){return e.constructor.name==="MessagePort"}function N(e){j(e)&&e.close()}function $(e,r){let t=new Map;return e.addEventListener("message",function(n){let{data:s}=n;if(!s||!s.id)return;let o=t.get(s.id);if(o)try{o(s)}finally{t.delete(s.id)}}),S(e,t,[],r)}function p(e){if(e)throw new Error("Proxy has been released and is not useable")}function v(e){return w(e,new Map,{type:"RELEASE"}).then(()=>{N(e)})}var x=new WeakMap,P="FinalizationRegistry"in globalThis&&new FinalizationRegistry(e=>{let r=(x.get(e)||0)-1;x.set(e,r),r===0&&v(e)});function G(e,r){let t=(x.get(r)||0)+1;x.set(r,t),P&&P.register(e,r,e)}function q(e){P&&P.unregister(e)}function S(e,r,t=[],a=function(){}){let n=!1,s=new Proxy(a,{get(o,l){if(p(n),l===X)return()=>{q(s),v(e),r.clear(),n=!0};if(l==="then"){if(t.length===0)return{then:()=>s};let f=w(e,r,{type:"GET",path:t.map(i=>i.toString())}).then(h);return f.then.bind(f)}return S(e,r,[...t,l])},set(o,l,f){p(n);let[i,c]=A(f);return w(e,r,{type:"SET",path:[...t,l].map(m=>m.toString()),value:i},c).then(h)},apply(o,l,f){p(n);let i=t[t.length-1];if(i===W)return w(e,r,{type:"ENDPOINT"}).then(h);if(i==="bind")return S(e,r,t.slice(0,-1));let[c,m]=O(f);return w(e,r,{type:"APPLY",path:t.map(u=>u.toString()),argumentList:c},m).then(h)},construct(o,l){p(n);let[f,i]=O(l);return w(e,r,{type:"CONSTRUCT",path:t.map(c=>c.toString()),argumentList:f},i).then(h)}});return G(s,e),s}function B(e){return Array.prototype.concat.apply([],e)}function O(e){let r=e.map(A);return[r.map(t=>t[0]),B(r.map(t=>t[1]))]}var I=new WeakMap;function T(e,r){return I.set(e,r),e}function J(e){return Object.assign(e,{[U]:!0})}function A(e){for(let[r,t]of L)if(t.canHandle(e)){let[a,n]=t.serialize(e);return[{type:"HANDLER",name:r,value:a},n]}return[{type:"RAW",value:e},I.get(e)||[]]}function h(e){switch(e.type){case"HANDLER":return L.get(e.name).deserialize(e.value);case"RAW":return e.value}}function w(e,r,t,a){return new Promise(n=>{let s=K();r.set(s,n),e.start&&e.start(),e.postMessage(Object.assign({id:s},t),a)})}function K(){return new Array(4).fill(0).map(()=>Math.floor(Math.random()*Number.MAX_SAFE_INTEGER).toString(16)).join("-")}function b(e,r,t,a){if(!Number.isInteger(e)||e<r||e>t)throw new RangeError(`${a} must be an integer in [${r}, ${t}]`)}function Q(e,r,t){b(e.width,1,1024,"width"),b(e.height,1,1024,"height"),b(e.iterations,1,4096,"iterations"),b(r,0,e.height-1,"start"),b(t,r+1,e.height,"end");let{minX:a=-2,maxX:n=1,minY:s=-1.2,maxY:o=1.2}=e;if(![a,n,s,o,n-a,o-s].every(Number.isFinite)||n<=a||o<=s)throw new RangeError("Invalid complex plane bounds")}function Z(e,r=0,t=e.height){Q(e,r,t);let{width:a,height:n,iterations:s,minX:o=-2,maxX:l=1,minY:f=-1.2,maxY:i=1.2}=e,c=new Uint16Array(a*(t-r)),m=0;for(let u=r;u<t;u++){let g=f+(i-f)*u/n;for(let k=0;k<a;k++){let Y=o+(l-o)*k/a,d=0,y=0,C=0;for(;C<s&&d*d+y*y<=4;){let V=d*d-y*y+Y;y=2*d*y+g,d=V,C++}c[m++]=C}}return c}function ee(e,r){let t=new Uint8ClampedArray(4*e.length),a=0;for(let n of e){let s=n===r?0:n*12%256;t[a++]=s,t[a++]=s>>1,t[a++]=s>>2,t[a++]=255}return t}function H(e,r=0,t=e.height){return ee(Z(e,r,t),e.iterations)}var re={calculate(e,r,t,a){let n=performance.now(),s=H(e,r,t),o={origin:performance.timeOrigin,started:n,finished:performance.now(),rgba:s};return a?T(o,[s.buffer]):o}};M(re);})();\n/*! Adapted from https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu/blob/1e2c298d597e73099a5b82afee1a232abe367606/src/mandelbrot.ts\nbenchmark-webworker-wasm-webgpu is published under the MIT License (MIT).\n\n(c) 2025 Hiroya Kubo\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n*/\n/*! Bundled license information:\n\ncomlink/dist/esm/comlink.mjs:\n  (**\n   * @license\n   * Copyright 2019 Google LLC\n   * SPDX-License-Identifier: Apache-2.0\n   *)\n*/\n';

// src/make-worker.ts
function makeWorker() {
  const url = URL.createObjectURL(new Blob([worker_source_default], { type: "text/javascript" }));
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// src/pool.ts
function split(start, end, options) {
  const { mode, rows, workers } = options;
  integer(workers, 1, 8, "workers");
  integer(rows, 1, 1024, "rows");
  if (!["main", "yield", "static", "dynamic"].includes(mode)) throw new RangeError("Unknown execution mode");
  const size = end - start;
  const count = mode === "static" ? Math.min(workers, size) : mode === "main" ? 1 : mode === "yield" ? size : Math.ceil(size / rows);
  const boundary = (i) => mode === "dynamic" ? Math.min(end, start + i * rows) : start + Math.floor(i * size / count);
  return Array.from({ length: count }, (_, i) => ({
    task: i + 1,
    worker: 0,
    start: boundary(i),
    end: boundary(i + 1)
  }));
}
function check(signal) {
  if (signal.aborted) throw signal.reason;
}
async function request(worker, api, p, band, move, signal) {
  check(signal);
  const scope = new AbortController();
  const listeners = { signal: scope.signal };
  let timer;
  const failure = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Worker timeout")), 3e4);
    signal.addEventListener("abort", () => reject(signal.reason), listeners);
    worker.addEventListener("error", (e) => reject(new Error(e.message || "Worker failed to start")), listeners);
    worker.addEventListener("messageerror", () => reject(new Error("Unreadable Worker response")), listeners);
  });
  try {
    return await Promise.race([failure, api.calculate(p, band.start, band.end, move)]);
  } finally {
    clearTimeout(timer);
    scope.abort();
  }
}
var Pool = class {
  cancel() {
    this.active?.abort(new DOMException("Cancelled", "AbortError"));
  }
  async run(params, options, onRow, emit, [start, end] = [0, params.height]) {
    const p = { ...params };
    validate(p, start, end);
    const bands = split(start, end, options);
    const { mode, transfer: transfer2, workers } = options;
    this.cancel();
    const run = this.active = new AbortController();
    const { signal } = run;
    const pending = new Set(bands);
    const record = (b, kind, time = performance.now()) => {
      try {
        emit({ ...b, kind, time, bytes: (b.end - b.start) * p.width * 4 });
      } catch {
      }
    };
    for (const b of bands) record(b, "queued");
    const accept = (b, rgba) => {
      check(signal);
      if (!pending.has(b) || rgba.length !== (b.end - b.start) * p.width * 4) {
        throw new Error("Duplicate or incomplete result");
      }
      record(b, "received");
      check(signal);
      onRow(b.start, rgba);
      pending.delete(b);
      record(b, "drawn");
    };
    let cursor = 0;
    const lane = async (id) => {
      check(signal);
      const worker = makeWorker();
      let api;
      try {
        api = wrap(worker);
        while (cursor < bands.length) {
          check(signal);
          const b = bands[cursor++];
          b.worker = id;
          record(b, "assigned");
          const result = await request(worker, api, p, b, transfer2, signal);
          check(signal);
          const offset = result.origin - performance.timeOrigin;
          record(b, "started", offset + result.started);
          record(b, "finished", offset + result.finished);
          accept(b, result.rgba);
          if (mode === "static") break;
        }
      } finally {
        try {
          api?.[releaseProxy]();
        } finally {
          worker.terminate();
        }
      }
    };
    try {
      if (mode === "main" || mode === "yield") {
        for (const b of bands) {
          check(signal);
          record(b, "assigned");
          record(b, "started");
          const rgba = render(p, b.start, b.end);
          record(b, "finished");
          accept(b, rgba);
          if (mode === "yield" && b.end < end) await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } else {
        await Promise.all(Array.from({ length: Math.min(workers, bands.length) }, (_, i) => lane(i + 1)));
      }
      check(signal);
      if (pending.size) throw new Error("Missing rows");
    } catch (error) {
      const kind = signal.aborted ? "cancelled" : "failed";
      run.abort(error);
      for (const b of pending) record(b, kind);
      throw error;
    } finally {
      if (this.active === run) this.active = void 0;
    }
  }
};

// src/metrics.ts
var Metrics = class {
  constructor(job, targetId, threadId, mode, sink) {
    this.job = job;
    this.targetId = targetId;
    this.threadId = threadId;
    this.mode = mode;
    this.sink = sink;
    this.tasks = /* @__PURE__ */ new Map();
    this.bytes = 0;
    this.frame = 0;
    this.ms = 0;
  }
  record(e) {
    const t = this.tasks.get(e.task) ?? {};
    Object.assign(t, { start: e.start, end: e.end, worker: e.worker, [e.kind]: e.time });
    if (e.kind === "received") {
      t.bytes = e.bytes;
      this.bytes += e.bytes;
    }
    this.tasks.set(e.task, t);
    const key = { targetId: this.targetId, name: "parallel" };
    try {
      if (this.sink?.hasSubscribers(key))
        this.sink.emit({ ...key, threadId: this.threadId, op: "mark" }, () => ({
          diff: { version: 1, job: this.job, mode: this.mode, ...e }
        }));
    } catch {
    }
  }
  duration(from, to) {
    let sum = 0;
    for (const t of this.tasks.values()) {
      const a = t[from], b = t[to];
      if (a === void 0 || b === void 0) return "";
      sum += Math.max(0, b - a);
    }
    return this.tasks.size ? sum : "";
  }
};
function median(times) {
  if (!times.length) return "";
  const a = times.slice().sort((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
function ratio(one, ms, p) {
  return one > 0 && ms > 0 && p > 0 ? one / ms / p : "";
}

// src/extension.ts
var ParallelExtension = class {
  constructor(scratch) {
    this.scratch = scratch;
    this.jobs = /* @__PURE__ */ new Map();
    this.ids = /* @__PURE__ */ new WeakMap();
    this.events = /* @__PURE__ */ new WeakMap();
    this.seq = 0;
    this.threads = /* @__PURE__ */ new WeakMap();
    this.runtime = scratch.vm?.runtime;
    for (const name of ["PROJECT_STOP_ALL", "PROJECT_LOADED", "RUNTIME_DISPOSED"])
      this.runtime?.on?.(name, () => this.reset());
  }
  connectTrace(port) {
    this.port = port;
  }
  reset() {
    for (const j of this.jobs.values()) j.pool.cancel();
    this.jobs.clear();
    this.overlay?.remove();
    this.overlay = void 0;
    this.events = /* @__PURE__ */ new WeakMap();
    this.ids = /* @__PURE__ */ new WeakMap();
  }
  getInfo() {
    return {
      id: extensionConfig.id,
      name: this.scratch.translate(block_definitions_default.extensionName),
      docsURI: extensionConfig.docsURI,
      blockIconURI: extensionConfig.blockIconURI,
      blocks: block_definitions_default.blocks.map((b) => ({
        opcode: b.opcode,
        blockType: b.blockType === "HAT" ? "event" : this.scratch.BlockType[b.blockType],
        text: this.scratch.translate(b.text),
        isEdgeActivated: false,
        shouldRestartExistingThreads: false,
        arguments: Object.fromEntries(
          Object.entries(b.arguments).map(([key, a]) => [
            key,
            { ...a, type: this.scratch.ArgumentType[a.type] }
          ])
        )
      }))
    };
  }
  available(a) {
    switch (String(a.NAME)) {
      case "main":
      case "yield":
        return "yes";
      case "static":
      case "dynamic":
        return typeof Worker === "function" ? "probe on run" : "Worker unavailable";
      default:
        return "unsupported";
    }
  }
  cores() {
    return globalThis.navigator?.hardwareConcurrency ?? 1;
  }
  last(_, u) {
    return this.ids.get(u.thread) ?? 0;
  }
  eventJob(_, u) {
    return this.events.get(u.thread) ?? 0;
  }
  find(a, u) {
    const j = this.jobs.get(a.ID === "last" ? this.last(a, u) : Number(a.ID));
    return j?.owner === u.target.id ? j : void 0;
  }
  notify(name, j, target) {
    for (const thread of this.runtime?.startHats?.(extensionConfig.id + "_" + name, {}, target) ?? [])
      this.events.set(thread, j.id);
  }
  submit(a, u) {
    const { thread, target } = u;
    const owner = target.id, id = ++this.seq;
    this.ids.set(thread, id);
    if (!this.threads.has(thread)) this.threads.set(thread, "script-" + id);
    const mode = String(a.MODE), size = Number(a.SIZE), iterations = Number(a.ITER);
    const start = Number(a.FROM), end = Number(a.TO) === -1 ? size : Number(a.TO);
    const count = ["main", "yield"].includes(mode) ? 0 : Number(a.COUNT);
    const key = JSON.stringify([size, iterations, start, end]);
    const metrics = new Metrics(id, owner, this.threads.get(thread), mode, this.port);
    const pool = new Pool();
    const j = {
      id,
      owner,
      mode,
      size,
      count,
      key,
      start,
      end,
      pool,
      metrics,
      series: JSON.stringify([key, mode, a.ROWS, a.SEND]),
      state: "running",
      error: "",
      image: new Uint8ClampedArray(),
      rows: 0,
      done: Promise.resolve()
    };
    if (this.jobs.size >= 16) {
      const old = [...this.jobs.values()].find((x) => x.state !== "running");
      if (!old) {
        this.ids.set(thread, 0);
        return;
      }
      this.jobs.delete(old.id);
    }
    const others = [...this.jobs.values()].filter((x) => x.state === "running");
    this.jobs.set(id, j);
    const p = { width: size, height: size, iterations };
    const then = performance.now();
    let frame = 0, prev = then;
    const tick = () => {
      const t = performance.now();
      metrics.frame = Math.max(metrics.frame, t - prev);
      prev = t;
      frame = requestAnimationFrame(tick);
    };
    j.done = (async () => {
      try {
        validate(p, start, end);
        if (!["copy", "transfer"].includes(String(a.SEND))) throw Error("Use copy or transfer");
        if (others.reduce((s, x) => s + x.count, 0) + count > 8) throw Error("Maximum eight active Workers");
        if (mode === "main" && size * size * iterations > 27e8) throw Error("Reduce main workload");
        j.image = new Uint8ClampedArray(size * size * 4);
        if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(tick);
        await pool.run(
          p,
          {
            mode,
            workers: mode === "main" || mode === "yield" ? 1 : count,
            rows: Number(a.ROWS),
            transfer: a.SEND === "transfer"
          },
          (row, pixels) => {
            j.image.set(pixels, row * size * 4);
            j.rows += pixels.length / (size * 4);
          },
          (e) => metrics.record(e),
          [start, end]
        );
        j.state = "done";
      } catch (err) {
        j.error = String(err);
        j.state = err instanceof Error && err.name === "AbortError" ? "cancelled" : "failed";
      } finally {
        metrics.ms = performance.now() - then;
        if (frame) {
          cancelAnimationFrame(frame);
          metrics.frame = Math.max(metrics.frame, performance.now() - prev);
        }
      }
      await Promise.resolve();
      if (!this.jobs.has(id)) return;
      if (j.state !== "cancelled") this.notify(j.state === "done" ? "completed" : "failed", j, target);
      this.notify("idle", j, target);
      if (![...this.jobs.values()].some((x) => x.owner === owner && x.state === "running"))
        this.notify("allDone", j, target);
    })();
  }
  waitJob(a, u) {
    return this.find(a, u)?.done;
  }
  async waitAll(_, u) {
    await Promise.all([...this.jobs.values()].filter((j) => j.owner === u.target.id).map((j) => j.done));
  }
  abort(a, u) {
    this.find(a, u)?.pool.cancel();
  }
  task(a, u) {
    const t = this.find(a, u)?.metrics.tasks.get(Number(a.TASK));
    return t && Object.hasOwn(t, String(a.FIELD)) ? t[String(a.FIELD)] : "";
  }
  metric(a, u) {
    const j = this.find(a, u);
    if (!j) return "unknown job";
    const m = j.metrics;
    const same = [...this.jobs.values()].filter(
      (x) => x.owner === j.owner && x.key === j.key && x.state === "done"
    );
    switch (a.FIELD) {
      case "state":
        return j.state;
      case "error":
        return j.error;
      case "requested":
        return j.mode;
      case "actual":
        return j.rows ? j.mode : "";
      case "ms":
        return j.state === "done" ? Math.round(m.ms * 100) / 100 : "";
      case "bytes":
        return j.count ? m.bytes : 0;
      case "frame":
        return m.frame || "";
      case "workers":
        return new Set([...m.tasks.values()].map((t) => t.worker).filter(Boolean)).size;
      case "tasks":
        return m.tasks.size;
      case "progress":
        return Math.round(100 * j.rows / (j.end - j.start)) || 0;
      case "compute":
        return m.duration("started", "finished");
      case "wait":
        return m.duration("queued", "assigned");
      case "roundtrip":
        return m.duration("assigned", "received");
      case "draw":
        return m.duration("received", "drawn");
      case "median":
        return median(same.filter((x) => x.count === j.count && x.series === j.series).map((x) => x.metrics.ms));
      case "speedup":
      case "efficiency": {
        const base = same.filter((x) => x.count === 1 && x.mode === j.mode && x.series === j.series).at(-1);
        return base ? ratio(base.metrics.ms, m.ms, a.FIELD === "efficiency" ? j.count : 1) : "";
      }
      case "match": {
        const ref = same.find((x) => x.mode === "main");
        return ref && j.state === "done" ? ref.image.every((v, i) => v === j.image[i]) ? "yes" : "no" : "";
      }
      default:
        return "";
    }
  }
  pixel(a, u) {
    const j = this.find(a, u), x = Number(a.X), y = Number(a.Y);
    if (!j || j.state !== "done" || ![x, y].every(Number.isInteger) || x < 0 || x >= j.size || y < j.start || y >= j.end)
      return "";
    const i = (y * j.size + x) * 4;
    return j.image[i] * 65536 + j.image[i + 1] * 256 + j.image[i + 2];
  }
  show(a, u) {
    const j = this.find(a, u);
    if (!j || j.state !== "done") return;
    const canvas = this.overlay ?? document.createElement("canvas");
    canvas.width = canvas.height = j.size;
    canvas.getContext("2d")?.putImageData(new ImageData(j.image, j.size), 0, 0);
    const renderer = this.scratch.renderer;
    const host = renderer?.canvas.parentElement;
    if (host) {
      canvas.style.cssText = "position:absolute;right:3%;top:23%;width:49%;pointer-events:none";
      host.append(canvas);
      this.overlay = canvas;
    }
  }
};

// src/bundle-module.ts
var bundleModuleMetadata = Object.freeze({
  formatVersion: 1,
  id: extensionConfig.id,
  unsandboxed: extensionConfig.unsandboxed ? "required" : "not-needed"
});
function createExtension(scratch) {
  return new ParallelExtension(scratch);
}
export {
  bundleModuleMetadata,
  createExtension
};
/*! Adapted from https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu/blob/1e2c298d597e73099a5b82afee1a232abe367606/src/mandelbrot.ts
benchmark-webworker-wasm-webgpu is published under the MIT License (MIT).

(c) 2025 Hiroya Kubo

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
/*! Bundled license information:

comlink/dist/esm/comlink.mjs:
  (**
   * @license
   * Copyright 2019 Google LLC
   * SPDX-License-Identifier: Apache-2.0
   *)
*/
