export const buffersOf = (arrays) => Object.freeze({
    adopt: (array, owner = '') => arrays.adopt(array, { owner }),
    read: (ref) => arrays.read(ref).array,
    info: (ref) => arrays.info(ref),
    release: (ref) => arrays.release(ref)
});
