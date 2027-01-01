import {expect, it} from 'vitest';
import {imageTasks} from '../src/tasks/image-tasks.js';
import {builtinTasks} from '../src/tasks/builtin-tasks.js';
import {runTask, type TaskArrays, type Tasks} from '../src/worker-kit.js';

const host = {progress: () => undefined, emit: () => undefined, post: () => undefined, call: () => undefined};
type Color = readonly number[];
const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], WHITE = [255, 255, 255, 255], CLEAR = [0, 0, 0, 0];
/** One letter for each pixel. */
const picture = (rows: string[], colors: Record<string, Color>) => Uint8ClampedArray.from(rows.flatMap((row) => [...row].flatMap((letter) => [...colors[letter]!])));
async function run(method: string, data: unknown, size: [number, number], arrays: TaskArrays, tasks: Tasks = imageTasks) {
  const shapes = Object.fromEntries(Object.keys(arrays).map((name) => [name, [...size, 4]]));
  const response = await runTask(tasks, {method, data, arrays, shapes, lent: []}, host, new AbortController().signal);
  if (!response.ok) throw new Error(response.message);
  return response;
}

it.each([
  [{}, [10, 100, 200, 9]], [{brightness: 100}, [110, 200, 255, 9]], [{contrast: 2}, [0, 72, 255, 9]], [{invert: true}, [245, 155, 55, 9]],
  [{gray: true}, [84, 84, 84, 9]], [{gray: true, invert: true}, [171, 171, 171, 9]],
  [{threshold: 84}, [255, 255, 255, 9]], [{threshold: 85}, [0, 0, 0, 9]], [{threshold: 85, invert: true}, [255, 255, 255, 9]]
])('adjusts with %j and leaves the opacity', async (data, expected) => {
  const {arrays, shapes} = await run('adjust', data, [1, 1], {pixels: new Uint8ClampedArray([10, 100, 200, 9])});
  expect([...arrays.pixels!]).toEqual(expected);
  expect(shapes).toEqual({pixels: [1, 1, 4]});
});

it('draws lines only where the brightness changes', async () => {
  const rows = Array.from({length: 5}, () => 'rrrwww');
  const {arrays} = await run('edges', {}, [5, 6], {pixels: picture(rows, {r: RED, w: WHITE})});
  const line = (from: number) => [0, 1, 2, 3, 4, 5].map((x) => arrays.pixels![(from * 6 + x) * 4]);
  // The brightness goes from 76 to 255, which is four times the difference divided by four.
  expect([line(0), line(2), line(4)]).toEqual(Array(3).fill([255, 255, 76, 76, 255, 255]));
  const inverted = await run('edges', {invert: true, strength: 100}, [5, 6], {pixels: picture(rows, {r: RED, w: WHITE})});
  expect([0, 2].map((x) => inverted.arrays.pixels![x * 4])).toEqual([0, 255]);
  const hidden = await run('edges', {}, [1, 2], {pixels: picture(['cw'], {c: CLEAR, w: WHITE})});
  expect([...hidden.arrays.pixels!]).toEqual([255, 255, 255, 0, 255, 255, 255, 255]);
});

it('marks what differs between two pictures', async () => {
  const colors = {r: RED, b: BLUE, w: WHITE, c: CLEAR, n: [235, 255, 255, 255], h: [9, 99, 9, 0]};
  const pixels = picture(['wwwc', 'wrww', 'wwww'], colors), other = picture(['nwwh', 'wwwb', 'wwww'], colors);
  const {data, arrays} = await run('difference', {}, [3, 4], {pixels, other});
  expect(data).toEqual({count: 2, percent: 100 / 6, left: 1, top: 1, width: 3, height: 1});
  const marked = [...arrays.marks!].flatMap((value, at) => at % 4 === 3 && value ? [(at - 3) / 4] : []);
  expect([marked, [...arrays.marks!.slice(20, 24)]]).toEqual([[5, 7], RED]);
  expect((await run('difference', {threshold: 10}, [3, 4], {pixels, other})).data).toMatchObject({count: 3, left: 0, top: 0});
  expect((await run('difference', {}, [3, 4], {pixels, other: pixels.slice()})).data).toEqual({count: 0, percent: 0});
});

it('finds regions of a color, the largest first', async () => {
  const colors = {r: RED, o: [220, 40, 40, 255], b: BLUE, w: WHITE, t: [255, 0, 0, 100]};
  const pixels = picture(['rrwwwb', 'rowwrb', 'wwwrwb', 'wtwwwb'], colors);
  const find = async (data: object) => {
    const {data: about, arrays, shapes} = await run('regions', data, [4, 6], {pixels});
    const {length} = arrays.regions!;
    return [about, shapes!.regions, Array.from({length: length / 7}, (_, row) => [...arrays.regions!.slice(row * 7, row * 7 + 7)])];
  };
  expect(await find({smallest: 1})).toEqual([{count: 2}, [2, 7], [[0.5, 0.5, 0, 0, 2, 2, 4], [3.5, 1.5, 3, 1, 2, 2, 2]]]);
  expect(await find({smallest: 3, color: [0, 0, 255]})).toEqual([{count: 1}, [1, 7], [[5, 1.5, 5, 0, 1, 4, 4]]]);
  expect(await find({color: '#00FF00'})).toEqual([{count: 0}, [0, 7], []]);
  expect(await find({smallest: 1, tolerance: 0})).toMatchObject([{count: 2}, [2, 7], [[expect.any(Number), expect.any(Number), 0, 0, 2, 2, 3], {}]]);
});

it('refuses what it cannot use, and says why', async () => {
  const pixels = new Uint8ClampedArray(16);
  for (const [method, data, message] of [
    ['adjust', {bright: 3}, 'There is no setting bright. Use brightness,'], ['adjust', {brightness: '3'}, 'brightness must be a number from -255 to 255'],
    ['adjust', {gray: 1}, 'gray must be true or false'], ['adjust', [], 'must be an object'], ['regions', {color: 'red'}, 'color must be like #ff0000'],
    ['difference', {}, 'other must be a picture']
  ] as const) await expect(run(method, data, [2, 2], {pixels: pixels.slice()})).rejects.toThrow(message);
  await expect(run('edges', {}, [2, 3], {pixels})).rejects.toThrow('pixels must be a picture');
  await expect(run('edges', {}, [2, 2], {pixels: new Float32Array(16)})).rejects.toThrow('pixels must have the type color or u8');
  const {arrays} = await run('adjust', {invert: true}, [2, 2], {pixels: new Uint8Array(16)});
  expect(arrays.pixels).toEqual(new Uint8ClampedArray(16).map((_, at) => at % 4 === 3 ? 0 : 255));
});

it('blurs a picture without being told its size', async () => {
  const pixels = Uint8ClampedArray.from({length: 5 * 7 * 4}, (_, at) => at * 73 % 256);
  const [known, told] = await Promise.all([{times: 2}, {times: 2, width: 7, height: 5}].map((data) => run('average', data, [5, 7], {pixels: pixels.slice()}, builtinTasks)));
  expect(known!.arrays).toEqual(told!.arrays);
  expect(known!.shapes).toEqual({pixels: [5, 7, 4]});
});
