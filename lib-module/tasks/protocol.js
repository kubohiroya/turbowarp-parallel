/** Both sides check this number, since a Worker module is bundled by the extension that registers it. */
export const TASK_PROTOCOL = 1;
export class TaskError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'TaskError';
    }
}
/**
 * Makes every array the only owner of its buffer and lists the buffers to transfer. Cloning or transferring
 * a part of a buffer would take all of it along, for example the entire memory of a WebAssembly module.
 */
export function pack(arrays = {}) {
    const buffers = new Set();
    let bytes = 0;
    const entries = Object.entries(arrays).map(([name, array]) => {
        if (!isTaskArray(array))
            throw new TaskError('INVALID_INPUT', `${name} is not a typed array.`);
        const own = isWhole(array) && !buffers.has(array.buffer) ? array : array.slice();
        buffers.add(own.buffer);
        bytes += own.byteLength;
        return [name, own];
    });
    return { arrays: Object.fromEntries(entries), transfers: [...buffers], bytes };
}
export function isTaskArray(value) {
    return ArrayBuffer.isView(value) && !(value instanceof DataView);
}
export function isWhole({ buffer, byteLength }) {
    return buffer instanceof ArrayBuffer && buffer.byteLength === byteLength;
}
/** The code of an error of a task or an array. By its form, since each extension carries a class of its own. */
export function codeOf(error) {
    const code = error instanceof Error ? Reflect.get(error, 'code') : undefined;
    return typeof code === 'string' ? code : undefined;
}
export const messageOf = (error) => error instanceof Error ? error.message : String(error);
