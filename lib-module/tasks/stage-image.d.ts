import { type TaskArray } from './protocol.js';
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
/** One picture as wide as the stage. Parts of it can arrive in any order. */
export declare class StageImage {
    private shown;
    /** Draws whole rows from row `top`. Rows below the stage are left out. */
    draw(stage: Stage, pixels: TaskArray, width: number, top: number): void;
    clear(): void;
}
export {};
