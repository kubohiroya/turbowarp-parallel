/**
 * Whole numbers from 0 up to but not including a limit, always the same for a seed and on every computer.
 * The generator is sfc32 by Chris Doty-Humphrey, from PractRand, which is in the public domain.
 */
export function randomIntegers(seed: number): (limit: number) => number {
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, counter = seed | 0;
  const next = () => {
    const made = (a + b + counter) | 0;
    counter = (counter + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + made) | 0;
    return made >>> 0;
  };
  // Seeds that are close to each other give similar numbers at first.
  for (let round = 0; round < 15; round++) next();
  return (limit) => Math.floor(next() / 2 ** 32 * limit);
}
