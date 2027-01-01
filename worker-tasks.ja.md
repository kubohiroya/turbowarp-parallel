# 任意の処理を Worker で動かす設計

**段階1を実装済み**（拡張から使う API まで）。作品のブロックとイベントへの接続は段階2。

## 作るもの

JS や Wasm で書いた処理を拡張が登録し、Worker で動かす。DOM やスプライトのように、メインスレッドにしかないものを使う処理は対象外。ブロックで書いた数値計算は、これまでどおり [turbowarp-compute](https://github.com/kubohiroya/turbowarp-compute) が受け持つ。

既存のマンデルブロのブロックと、その Worker は変えない。

```text
呼び出す側 ─ submit ─→ TaskRunner（メイン）       Worker
                       ├ 待ち行列・期限・取消 ─ Comlink ──→ task(input, context)
                       ├ BufferTable（配列の所有権）←─ transfer ─→ ArrayBuffer
                       └ ジョブ専用の MessagePort ←─ progress / post / emit / call
```

| ファイル | 役割 |
|---|---|
| `src/worker-kit.ts` | Worker 側の道具。npm の `@kubohiroya/turbowarp-parallel/worker-kit` |
| `src/tasks/context.ts` | 処理から見える `context`。Worker でもメインでも同じ |
| `src/tasks/runner.ts` | Worker の使い回し、待ち行列、期限、取消 |
| `src/tasks/buffers.ts` | 配列の参照と所有権 |
| `src/tasks/port.ts` | VM の runtime に置く口 |
| `src/tasks/builtin-tasks.ts` | 組み込みの `parallel/mandelbrot` と `parallel/average` |

## 使い方

Worker の入口を、import のない1つのスクリプトにまとめて、文字列として拡張に埋め込む（`scripts/worker.mjs` が例）。

```ts
import {defineTasks, exposeTasks} from '@kubohiroya/turbowarp-parallel/worker-kit';

exposeTasks(defineTasks({
  async tiles({data, arrays: {pixels}}, context) {
    for (const tile of split(pixels, data)) {
      context.signal.throwIfAborted();
      await context.emit('tile', {y: tile.y}, {rgba: tile.rgba});
    }
    return {data: 'ok', arrays: {pixels}};
  }
}));
```

呼び出す側は、必要になったときに口を探す。拡張の読み込み順は決まっていないため。

```ts
import {WORKER_TASKS_PORT, type WorkerTasksPort} from '@kubohiroya/turbowarp-parallel/bundle-module';

const tasks: WorkerTasksPort | undefined = Reflect.get(runtime, WORKER_TASKS_PORT);
tasks.register({id: 'my-filter', source, methods: ['tiles']});
const buffer = tasks.buffers.adopt(pixels, target.id);
const job = tasks.submit(
  {task: 'my-filter/tiles', owner: target.id, data: {width, height}, buffers: {pixels: {buffer, mode: 'lend'}}},
  {onProgress(done, total) {}, onEmit(name, data, {rgba}) {}}
);
const outcome = await job.done;   // 失敗や取消でも reject しない
```

同じ id に違うモジュールは登録できない（`DUPLICATE`）。作品の文字列を Worker のコードとして動かす口はない。Blob の Worker は配信元と同じオリジンで動くので、作品を開いただけで保存データや通信に届いてしまうため。

## Worker からのコールバック

| 呼び方 | 待つか | 混雑したとき | 同期ループの中で |
|---|---|---|---|
| `progress(done, total)` | 待たない | 50 ms ごとに間引く。最後の値は必ず届く | 使える |
| `post(name, data, arrays)` | 待たない | 未確認が1,024件か64 MiBを超えると `LIMIT` | 使える |
| `await emit(name, data, arrays)` | 受け手の処理が済むまで | Worker が待つ | 使えない |
| `await call(name, data, arrays)` | 答えが返るまで | Worker が待つ | 使えない |

- **専用の port**　`Comlink.proxy` は、メイン側の port を呼び出し元に渡さない。Worker を強制終了すると解放の連絡が届かず、閉じる手段もない。そのため `MessageChannel` をジョブごとに作り、終わったら閉じる。
- **順序**　結果とコールバックは別の port を通るので、届く順は決まらない。Worker 側で、送ったものがすべて受け取られてから結果を返す。
- **取消の後**　ジョブの状態を見て捨てるので、`on…` は呼ばれない。
- `onProgress`・`onPost` の例外は `console.error` に出すだけで、処理は続く。`onEmit`・`onCall` の例外は処理に返る。
- 同期ループの中では受け手の確認が届かないので、`post` の上限はループ全体にかかる。

## 配列の受け渡し

配列の代わりに参照 `{"$buffer": "b12"}` を使う。転送すると元の配列の長さは 0 になるので、配列そのものを複数の受け手に渡すと、誰かの転送でほかの受け手の中身が黙って消える。

| 渡し方 | 実行中 | 終わった後 | Worker を強制終了したとき |
|---|---|---|---|
| `copy`（既定） | 読める | そのまま | そのまま |
| `move` | `MOVED` | `MOVED` | `MOVED` |
| `lend` | `LENT` | 同じ参照で戻る | `LOST` |

- `submit` した時点で写す、または手放す。開始を待つ間に元の配列を変えても、結果は変わらない。
- 貸した配列は、処理が返さなくても、失敗しても戻る。処理が同じ名前で別の配列を返せば、その中身になる。途中で失敗した処理が書き換えた分は元に戻らない。
- 一度も開始しなかったジョブの `lend` は、そのまま戻る。
- 結果の配列は `owner` のバッファーになる。全体で256 MiBか4,096個を超えると、ジョブが `LIMIT` で失敗する。
- `onPost`・`onEmit` の配列は参照にせず、受け手のものになる。残すなら `buffers.adopt` する。
- `buffers.read` は配列そのものを返す。その場で読むだけにし、変更や保持をしない。

送る直前に `pack` が次を保証する。

- 配列がバッファーの一部だけなら、その部分を写す。写さずに送ると、バッファー全体（Wasm ならメモリー全体）が付いてくる。
- 2つの配列が同じバッファーを使っていれば、片方を写す。
- 転送の指定は引数の一番外側に付ける。Comlink は、オブジェクトの中の `transfer()` を知らせずに無視する。

Wasm の結果は `copyFromMemory` で取り出す。Wasm のメモリーは転送できない。

`SharedArrayBuffer` は使わない。COOP・COEP ヘッダーが必要で、GitHub Pages や単体の HTML では付けられないため。

## ジョブの終わり方

```text
queued → running → done
   └────────┴──→ failed / cancelled
```

1. 取消や期限切れでは、まず Worker に知らせる（`context.signal`）。処理が `await` していれば、自分で終わって貸した配列を返せる。
2. 200 ms 待っても終わらなければ、Worker を `terminate` する。同期ループの中の処理には知らせが届かないので、必ずこうなる。
3. 停止ボタン、作品の切替、クローンの削除では、待たずに終了する。停止と切替では、すべてのバッファーも解放する。登録は残る。

- 1つの Worker で動かすジョブは1つだけなので、強制終了がほかのジョブを巻き込まない。
- 失敗した処理の Worker は使い回さない。モジュールの中の状態が壊れているかもしれないため。
- Worker は論理プロセッサ数 − 1（1〜4）まで。30秒使わなければ終わる。既存のブロックの Worker（最大8）とは別に数える。
- 期限は開始から数え、既定は30秒。`emit` や `call` を待つ時間も含む。受け手がジョブの完了を待つと互いに待ち合うが、期限で必ず終わる。
- **Chromium は、計算中の Worker を終えるのに約2秒かける**（161 で実測。素の Worker でも同じ）。ジョブはすぐに終わった扱いになるが、その間は次の Worker と同時に CPU を使う。長い処理には、ときどき `await context.emit(…)` を入れるとよい。

## メインスレッドで動かす

`runTask` は、同じ処理を Worker なしで動かす。比較や単体テストに使う。Worker が使えないときに自動で切り替えることはせず、`UNAVAILABLE` で知らせる。

## 段階

| 段階 | 内容 |
|---|---|
| 1（済） | 登録口、Worker の使い回し、専用 port、配列の参照、Wasm の補助関数、組み込みの2つの処理 |
| 2 | 作品のブロック。[turbowarp-events](https://github.com/kubohiroya/turbowarp-events) へ `progress` は `tryEmit`、`emit` と完了は `send` でつなぎ、配列は参照で渡す。`call` は Named Functions へつなぐ |
| 3 | compute の数値バッファーとの受け渡しと、Worker の管理の共通化 |
| 4 | Worker に置いたままの配列。`BufferInfo.location` はそのための項目 |

完了はジョブの状態と `done` を正本とする。Events は満杯だと断るので、通知だけに頼らない。

## 試験

- `tests/tasks-*.test.ts`：所有権、取消、期限、順序、失敗。同じスレッドの中で本物の `MessagePort` を使い、転送も実際に起こす。
- `tests/tasks-browser.mjs`（`pnpm run test:browser`、CI でも実行）：ヘッドレス Chromium の本物の Worker。メインとの全画素一致、同期ループ中の進捗、強制終了、終わった後に Worker が残らないこと、Worker を禁じたページ。

## 切り戻し

既存のブロックは新しいコードを通らない。`src/extension.ts` の `installWorkerTasks` の1行を外せば、口もなくなる。

## 出典

平均フィルターは [vite-react-comlink-worker-assemblyscript-webgpu-boilerplate](https://github.com/kubohiroya/vite-react-comlink-worker-assemblyscript-webgpu-boilerplate)、マンデルブロは [benchmark-webworker-wasm-webgpu](https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu) を元にした（どちらも MIT、[表示](NOTICES.txt)）。
