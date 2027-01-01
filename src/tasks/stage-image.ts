import {integer} from '../kernel.js';
import {TaskError, type TaskArray} from './protocol.js';

/** The part of scratch-render that is used. */
export interface StageRenderer {
  createBitmapSkin(image: HTMLCanvasElement, resolution: number): number;
  updateBitmapSkin(skin: number, image: HTMLCanvasElement, resolution: number): void;
  destroySkin(skin: number): void;
  createDrawable(group: string): number;
  updateDrawableSkinId(drawable: number, skin: number): void;
  updateDrawableScale(drawable: number, scale: [number, number]): void;
  destroyDrawable(drawable: number, group: string): void;
}
interface Stage {
  renderer?: StageRenderer | undefined;
  stageWidth?: number;
  stageHeight?: number;
  requestRedraw?(): void;
}

/** Above the backdrop, and below the pen and the sprites. */
const LAYER = 'video';

/** One picture as wide as the stage. Parts of it can arrive in any order. */
export class StageImage {
  private shown: {canvas: HTMLCanvasElement; skin: number; drawable: number; renderer: StageRenderer} | undefined;

  /** Draws whole rows from row `top`. Rows below the stage are left out. */
  public draw(stage: Stage, pixels: TaskArray, width: number, top: number): void {
    integer(width, 1, 4096, 'width');
    integer(top, 0, 1_000_000, 'row');
    if (!(pixels instanceof Uint8ClampedArray || pixels instanceof Uint8Array) || !pixels.length || pixels.length % (width * 4)) {
      throw new RangeError('The array must have whole rows, with four numbers from 0 to 255 for each pixel');
    }
    const {renderer, stageWidth = 480, stageHeight = 360} = stage;
    if (!renderer) throw new TaskError('UNAVAILABLE', 'There is no stage to draw on.');
    const height = Math.ceil(width * stageHeight / stageWidth);
    if (this.shown?.canvas.width !== width || this.shown.canvas.height !== height) this.clear();
    const canvas = this.shown?.canvas ?? Object.assign(document.createElement('canvas'), {width, height});
    const rows = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length);
    canvas.getContext('2d', {willReadFrequently: true})!.putImageData(new ImageData(rows, width), 0, top);
    if (this.shown) renderer.updateBitmapSkin(this.shown.skin, canvas, 1);
    else {
      const skin = renderer.createBitmapSkin(canvas, 1);
      const drawable = renderer.createDrawable(LAYER);
      renderer.updateDrawableSkinId(drawable, skin);
      renderer.updateDrawableScale(drawable, [100 * stageWidth / width, 100 * stageWidth / width]);
      this.shown = {canvas, skin, drawable, renderer};
    }
    stage.requestRedraw?.();
  }

  public clear(): void {
    if (!this.shown) return;
    const {renderer, drawable, skin} = this.shown;
    this.shown = undefined;
    renderer.destroyDrawable(drawable, LAYER);
    renderer.destroySkin(skin);
  }
}
