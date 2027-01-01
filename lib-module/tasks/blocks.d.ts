import type { ScratchApi } from '../runtime-api.js';
import type { BufferRef } from './buffers.js';
type Args = Record<string, unknown>;
interface Util {
    thread: object & {
        peekStack?(): string | null;
    };
    target: {
        id: string;
    };
}
/** What a receiver gets as the data of the event, and what `await` gives for a task that is done. */
export interface TaskNotice {
    /** `progress`, `done`, `failed`, `cancelled`, or a name that the task chose. */
    readonly kind: string;
    readonly task: string;
    readonly progress: number;
    readonly data?: unknown;
    readonly arrays: Readonly<Record<string, BufferRef>>;
    readonly error: string;
}
/** The blocks that run registered tasks. Every public method but `resetTasks` and the menus is a block. */
export declare class TaskBlocks {
    private readonly api;
    private readonly taskRecords;
    private readonly startedBy;
    private readonly taskErrors;
    private readonly notices;
    private readonly image;
    private readonly vm;
    private taskCount;
    constructor(api: ScratchApi);
    protected resetTasks(): void;
    protected registerEventMenu(): void;
    taskMenu(): {
        text: string;
        value: string;
    }[];
    taskEventMenu(): {
        text: string;
        value: string;
    }[];
    startTask(args: Args, util: Util): void;
    promiseTask(args: Args, util: Util): string;
    passArray({ ARRAY, MODE }: Args, util: Util): string;
    lastTask(_: unknown, { thread }: Util): string;
    taskInfo({ INFO, TASK }: Args, util: Util): unknown;
    taskArray({ TASK, NAME }: Args, util: Util): string;
    waitTask({ TASK }: Args, util: Util): Promise<void> | undefined;
    cancelTask({ TASK }: Args, util: Util): void;
    lastTaskError(_: unknown, { thread }: Util): string;
    notice({ INFO }: Args, util: Util): unknown;
    noticeData({ NAME }: Args, util: Util): unknown;
    noticeArray({ NAME }: Args, util: Util): string;
    makeArray({ NUMBERS, TYPE }: Args, util: Util): string;
    arrayItem({ ARRAY, INDEX }: Args, util: Util): unknown;
    arrayLength({ ARRAY }: Args, util: Util): number | '';
    copyArray({ ARRAY }: Args, util: Util): string;
    deleteArray({ ARRAY }: Args, util: Util): void;
    showArray({ ARRAY, WIDTH, TOP }: Args, util: Util): void;
    private begin;
    /** The values now, from the scopes around the block. A task never gets a variable that it did not declare. */
    private fromScopes;
    private senderFor;
    private remember;
    private progressed;
    /** The arrays last until all receivers are through. */
    private pass;
    private callFor;
    /** Rejects only if the notice could not be made. */
    private send;
    private adoptAll;
    private releaseAll;
    private get runtimeOfTasks();
    private tasksPort;
    private needTasks;
    private recordOf;
    private noticeOf;
    private needNotice;
    private read;
    private refOf;
    private text;
    private attempt;
}
export {};
