import { isTaskArray, isWhole, TaskError } from './protocol.js';
export const MAX_BUFFER_BYTES = 256 * 1024 * 1024;
export const MAX_BUFFERS = 4096;
/** Used-up buffers that still explain what became of them. */
const MAX_REMEMBERED = 256;
const PROBLEMS = {
    lent: ['LENT', 'is lent to a task'],
    moved: ['MOVED', 'was moved to a task'],
    lost: ['LOST', 'was lost together with the Worker it was lent to']
};
/** Arrays by reference. An array has exactly one owner at a time: this table or a task. */
export class BufferTable {
    constructor(maxBytes = MAX_BUFFER_BYTES) {
        this.maxBytes = maxBytes;
        this.all = new Map();
        this.gone = new Set();
        this.used = 0;
        this.nextId = 1;
    }
    /** Bytes of all arrays that are here or lent. */
    get bytes() {
        return this.used;
    }
    get count() {
        return this.all.size - this.gone.size;
    }
    /** Takes the array over: the caller must not use it any more. A view of a part of a buffer is copied. */
    adopt(given, owner = '') {
        if (!isTaskArray(given))
            throw new TaskError('INVALID_INPUT', 'Only typed arrays can be kept as buffers.');
        if (this.count >= MAX_BUFFERS)
            throw new TaskError('LIMIT', `There are ${MAX_BUFFERS} buffers already.`);
        if (this.used + given.byteLength > this.maxBytes) {
            throw new TaskError('LIMIT', `All buffers together can take ${this.maxBytes} bytes. Release some of them.`);
        }
        const array = isWhole(given) ? given : given.slice();
        const id = `b${this.nextId++}`;
        this.all.set(id, { owner, state: 'ready', array, ...shape(array) });
        this.used += array.byteLength;
        return Object.freeze({ $buffer: id });
    }
    /** The array itself, for reading at once. Do not change or keep it: a task may take it away later. */
    read(ref) {
        return this.ready(ref).array;
    }
    info(ref) {
        const entry = this.all.get(ref?.$buffer);
        if (!entry)
            return undefined;
        const { state, type, length, byteLength } = entry;
        return { state, type, length, byteLength, location: state === 'ready' ? 'main' : state === 'lent' ? 'worker' : 'nowhere' };
    }
    /** Gives the array away for good. */
    take(ref) {
        const entry = this.ready(ref);
        const array = entry.array;
        this.useUp(ref.$buffer, entry, 'moved');
        return array;
    }
    /** Gives the array away until `restore` or `lose`. */
    lend(ref) {
        const entry = this.ready(ref);
        const array = entry.array;
        entry.array = undefined;
        entry.state = 'lent';
        return array;
    }
    /** Does nothing if the buffer was released in the meantime. */
    restore(ref, given) {
        const entry = this.all.get(ref.$buffer);
        if (entry?.state !== 'lent')
            return;
        const array = isWhole(given) ? given : given.slice();
        this.used += array.byteLength - entry.byteLength;
        Object.assign(entry, { state: 'ready', array, ...shape(array) });
    }
    lose(ref) {
        const entry = this.all.get(ref.$buffer);
        if (entry?.state === 'lent')
            this.useUp(ref.$buffer, entry, 'lost');
    }
    release(ref) {
        return this.remove(ref.$buffer);
    }
    releaseOwner(owner) {
        for (const [id, entry] of this.all)
            if (entry.owner === owner)
                this.remove(id);
    }
    clear() {
        this.all.clear();
        this.gone.clear();
        this.used = 0;
    }
    ready(ref) {
        const entry = this.all.get(ref?.$buffer);
        if (!entry)
            throw new TaskError('NOT_FOUND', `There is no buffer ${String(ref?.$buffer)}.`);
        if (entry.state !== 'ready') {
            const [code, text] = PROBLEMS[entry.state];
            throw new TaskError(code, `The buffer ${ref.$buffer} ${text}.`);
        }
        return entry;
    }
    useUp(id, entry, state) {
        this.used -= entry.byteLength;
        entry.array = undefined;
        entry.state = state;
        this.gone.add(id);
        if (this.gone.size > MAX_REMEMBERED)
            this.remove(this.gone.values().next().value);
    }
    remove(id) {
        const entry = this.all.get(id);
        if (!entry)
            return false;
        if (!this.gone.delete(id))
            this.used -= entry.byteLength;
        return this.all.delete(id);
    }
}
const shape = (array) => ({ type: Object.prototype.toString.call(array).slice(8, -1), length: array.length, byteLength: array.byteLength });
