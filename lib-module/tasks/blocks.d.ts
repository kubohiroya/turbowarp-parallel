import { type ArrayRef } from '@kubohiroya/turbowarp-arrays/port';
import type { ScratchApi } from '../runtime-api.js';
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
    readonly arrays: Readonly<Record<string, ArrayRef>>;
    readonly error: string;
}
/** The blocks that run registered tasks. Every public method but `resetTasks` and the menus is a block. */
export declare class TaskBlocks {
    private readonly api;
    private readonly taskRecords;
    private readonly startedBy;
    private readonly taskErrors;
    private readonly notices;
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
    /**
     * Leaves errors to the block that starts the task. A scope works out its variables once more at its end, when
     * the array may be gone already, and that must neither look like an error nor hide one.
     */
    passArray({ ARRAY, MODE }: Args): unknown;
    lastTask(_: unknown, { thread }: Util): string;
    taskInfo({ INFO, TASK }: Args, util: Util): unknown;
    taskArray({ TASK, NAME }: Args, util: Util): string;
    waitTask({ TASK }: Args, util: Util): Promise<void> | undefined;
    cancelTask({ TASK }: Args, util: Util): void;
    lastTaskError(_: unknown, { thread }: Util): string;
    notice({ INFO }: Args, util: Util): unknown;
    noticeData({ NAME }: Args, util: Util): unknown;
    noticeArray({ NAME }: Args, util: Util): string;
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
    private needArrays;
    private recordOf;
    private noticeOf;
    private needNotice;
    private refOf;
    private text;
    private attempt;
}
export {};
