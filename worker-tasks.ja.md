# 任意の処理を Worker で動かす設計

**段階2まで実装済み**。拡張から使う API と、作品で使うブロックがある。

## 作るもの

JS や Wasm で書いた処理を拡張が登録し、Worker で動かす。DOM やスプライトのように、メインスレッドにしかないものを使う処理は対象外。ブロックで書いた数値計算は、これまでどおり [turbowarp-compute](https://github.com/kubohiroya/turbowarp-compute) が受け持つ。

既存のマンデルブロのブロックと、その Worker は変えない。

```text
呼び出す側 ─ submit ─→ TaskRunner（メイン）       Worker
                       ├ 待ち行列・期限・取消 ─ Comlink ──→ task(input, context)
                       ├ arrays/v1（配列の表）←─── transfer ─→ ArrayBuffer
                       └ ジョブ専用の MessagePort ←─ progress / post / emit / call
```

| ファイル | 役割 |
|---|---|
| `src/worker-kit.ts` | Worker 側の道具。npm の `@kubohiroya/turbowarp-parallel/worker-kit` |
| `src/tasks/context.ts` | 処理から見える `context`。Worker でもメインでも同じ |
| `src/tasks/runner.ts` | Worker の使い回し、待ち行列、期限、取消 |
| `src/tasks/buffers.ts` | 0.4.0 の `buffers` の口。配列の表を呼ぶだけ |
| `src/tasks/port.ts` | VM の runtime に置く口 |
| `src/tasks/blocks.ts` | 作品のブロック。通知、関数呼び出し、配列の受け渡し |
| `src/tasks/providers.ts` | Events・Named Values・Named Functions の口 |
| `src/tasks/builtin.ts` | 組み込みの処理の登録 |
| `src/tasks/{builtin,image,number}-tasks.ts` | 組み込みの処理。`input.ts` は設定と入力の検査 |

配列の参照と所有権は [TurboWarp Arrays](https://github.com/kubohiroya/turbowarp-arrays) の表が持つ。表は VM に1つで、Parallel はその部品（`@kubohiroya/turbowarp-arrays/port`）を含む。配列を作る・読む・表示するブロックを使うには、Arrays 拡張を読み込む。

## 使い方

Worker の入口を、import のない1つのスクリプトにまとめて、文字列として拡張に埋め込む（`scripts/worker.mjs` が例）。

```ts
import {defineTasks, exposeTasks} from '@kubohiroya/turbowarp-parallel/worker-kit';

exposeTasks(defineTasks({
  async tiles({data, arrays: {pixels}, shapes}, context) {
    for (const tile of split(pixels, data)) {
      context.signal.throwIfAborted();
      await context.emit('tile', {y: tile.y}, {rgba: tile.rgba}, {rgba: [tile.height, tile.width, 4]});
    }
    return {data: 'ok', arrays: {pixels}, shapes: {pixels: shapes.pixels}};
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

処理が作品の配列や関数を使うなら、名前を登録時に宣言する。ブロックから開始したとき、宣言した名前のスコープ変数だけが渡る。

```ts
tasks.register({id: 'my-filter', source, methods: ['tiles'], uses: {tiles: {buffers: ['pixels'], functions: ['draw']}}});
```

同じ id に違うモジュールは登録できない（`DUPLICATE`）。作品の文字列を Worker のコードとして動かす口はない。Blob の Worker は配信元と同じオリジンで動くので、作品を開いただけで保存データや通信に届いてしまうため。

## 作品のブロック

```text
[写真] を (コスチューム [写真] を幅 [200] の画像にする) にする        ← Arrays
スコープ [pixels] = (配列データ (写真) を渡しきる)
  処理を開始 [image/edges] 設定 [{"strength":3}] 通知先 [なし]
処理 (最後に開始した処理) が終わるまで待つ
画像 (処理 (最後に開始した処理) の結果の配列 [pixels]) を見た目にする   ← Arrays
```

ブロックの一覧は [README](../README.md#block-reference) にある。

### 用意している処理

画像は形が「高さ×幅×4」の配列で、Arrays の `コスチューム … を幅 … の画像にする` で作れる。画像の一辺は4,096まで。位置は左上を0として数える。知らない設定の名前や、大きさの合わない配列はエラーになる。

| 処理 | 渡す配列 | 設定（省略時） | 結果 |
|---|---|---|---|
| `image/adjust` | `pixels` | `brightness`（0、−255〜255）、`contrast`（1）、`gray`（false）、`threshold`（なし。0〜256で白黒2色に）、`invert`（false） | 配列 `pixels`。表の左の設定から順にかける |
| `image/edges` | `pixels` | `strength`（1。大きいほど薄い線も濃い）、`invert`（false） | 配列 `pixels`。白地に暗い線 |
| `image/difference` | `pixels`、`other` | `threshold`（30。これを超える違いを数える） | 配列 `marks`（違う所だけ赤い透明な画像）、データ `count`・`percent`・`left`・`top`・`width`・`height` |
| `image/regions` | `pixels` | `color`（"#ff0000"）、`tolerance`（60）、`smallest`（20画素） | データ `count`、配列 `regions`。1行が1つのかたまりで、大きい順に、中心の x・y、左、上、幅、高さ、画素数 |
| `numbers/statistics` | `numbers` | `bins`（10）、`from`・`to`（最小・最大） | データ `median`・`quarter`・`threeQuarters`・`deviation`・`from`・`to`、配列 `counts`（区間ごとの個数） |
| `numbers/sort` | `numbers` | `descending`（false）、`by`（0。表を並べ替える列） | 配列 `numbers`、`order`（元の番号） |
| `numbers/shuffle` | `numbers` | `seed`（毎回違う数。0〜4,294,967,295） | 配列 `numbers`、`order`（元の番号）、データ `seed`（使った種） |
| `numbers/swap` | `numbers`、`first`、`second` | なし | 配列 `numbers`、データ `count`（入れ替えた組の数） |
| `numbers/spectrum` | `numbers` | `rate`（個数。1秒あたりの数） | データ `peak`（最も強い周波数）・`level`・`step`、配列 `levels`（0 Hz から `step` ごとの強さ） |
| `parallel/average` | `pixels` | `times`（必須）、`engine`（"wasm"） | 配列 `pixels`。ぼかした画像 |
| `parallel/mandelbrot` | なし | `params`（必須。`width`・`height`・`iterations`）、`engine`（"wasm"） | 配列 `rgba`。途中結果 `band` でも届く |

- 合計・平均・最小・最大は、Arrays の `配列データ … の [合計]` などで求められる。1つの数から1つの数を求める計算は compute の役目。
- 画像を `numbers/statistics` に渡すと、不透明度を除いた色の数だけを調べる。
- `image/regions` の `regions` は最大1万行。`count` は実際の数。
- `numbers/shuffle` は、同じ `seed` ならどの端末でも同じ並びになる。版が変わっても並びは変えない（テストで固定している）。表は行ごとに混ぜる。
- `numbers/swap` は、`first` と `second` の先頭から順に1組ずつ、その番号（0から）の中身を入れ替える。長さが違えば短い方で終わる。同じ番号が何度出てもよい。ない番号があれば、何も書き換えずに失敗する。
- `numbers/swap` に `numbers` を貸すと、写さずに書き換え、同じ参照で戻る。表や画像では、番号は「行×列数＋列」。
- 2つの一覧の長さが違い、どちらも番号の順に並んでいるときは、**両方を混ぜてから**入れ替える。片方だけでは、長い方の先頭ばかりが動く。
- 2048×2048 の分居モデルでは、約305万個と約105万個を同時に混ぜて約170 ms、約105万組の入れ替えが約24 ms（M1 Max の Chromium、送受信を含む。ほかの作業で負荷がかかった状態での計測）。
- `numbers/spectrum` は4〜1,048,576個。個数が2のべきでなければ、後ろに0を足して計算する。
- すべて JavaScript で書いた。1920×1080 の画像は16〜86 ms、約100万個の数は131〜326 ms（Apple Silicon の Chromium、送受信を含む1回の計測）で、Wasm にするほど遅いものはなかった。

サンプル：[draw-and-blur](../samples/draw-and-blur.sb3)（途中結果と進み）、[line-drawing](../samples/line-drawing.sb3)（写真を線画に）、[count-by-color](../samples/count-by-color.sb3)（赤い玉を数えて印を付ける）。

### スコープから渡す

- 処理に渡るのは、`uses` で宣言した名前だけ。値は開始した時点の写しで、あとから変数を変えても、スコープを抜けても変わらない。
- 名前が足りない、関数や配列でない、という場合は開始しない。理由は `処理の最後のエラー` に入る。
- 配列はそのまま入れれば写し、`配列データ [A] を [貸す]`・`[渡しきる]` を通せば `lend`・`move` になる。
- `context.call(name, data, arrays)` は、写した関数だけを呼ぶ。`data` が引数になり、配列は同じ名前の引数に参照で入る。参照は関数が終わると消える。
- 定義ブロックの中で開始した処理には、呼び出し元のスコープは見えない。
- Named Values 0.10.0 以降の `scopes/v1` の `read` を使う。関数を呼ぶには Named Functions も必要。0.30.0 以降は `function-calls/v1` の `callResult`、それより前は `call` を使う（0.30.0 以降に対応するのは Parallel 0.5.1 から）。宣言のない処理には、どちらも要らない。

### 通知

通知先は [Events](https://github.com/kubohiroya/turbowarp-events) のハットで受ける。Named Values のハットには届かない。

| 種類 | 届き方 |
|---|---|
| `progress` | 前の通知の受信が終わってから、その時点の進みだけを送る |
| 処理が付けた名前 | `emit` では、受信が終わるまで処理が次へ進まない。`post` では進む |
| `done`・`failed`・`cancelled` | 処理が終わった後に1回だけ |

- 1つの処理の通知は、1件ずつ順に届く。`tryEmit` と `send` は受信の終わりが分からず、古い進みがたまり、配列を消す時期も決められない。そのため `sendAndWait` を使う。
- 途中結果の配列は、受信したスクリプトがすべて終わると消える。残すなら Arrays の `配列データ … を写す` を使う。
- 遅い受信は処理も遅らせる。その時間も期限（30秒）に含まれる。
- 受信側が一杯（`FULL`）なら、通知を捨てずに送り直す。
- 途中結果を受けたスクリプトは、その処理の終わりを待てない。互いに待ち合うため、`終わるまで待つ` はエラーになる。
- 停止と作品の切替の後は何も届かない。
- 完了はジョブの状態を正本とする。通知先を「なし」にしても、`終わるまで待つ` や Named Functions の `await` で使える。

### エラー

`処理の最後のエラー` は、そのスクリプトで最後に実行した処理のブロックのもので、成功すると空になる。`LENT: …` のように符号で始まる。符号は版が変わっても変えない。Arrays のブロックのエラーは `配列データの最後のエラー` に入る。

`配列データ … を [渡しきる]` はエラーを記録しない（0.6.0 から）。使えない配列のエラーは、処理を開始するブロックが記録する。スコープは抜けるときに変数の中身をもう一度求めるので、0.5.1 までは、成功した処理の後に `MOVED` が残った。スコープの変数に `処理 … の結果の配列` を直接入れると、抜けるときにエラーが消えるので、開始のエラーはスコープの中で読むか、先に変数に入れる。

## Worker からのコールバック

| 呼び方 | 待つか | 混雑したとき | 同期ループの中で |
|---|---|---|---|
| `progress(done, total)` | 待たない | 50 ms ごとに間引く。最後の値は必ず届く | 使える |
| `post(name, data, arrays, shapes)` | 待たない | 未確認が1,024件か64 MiBを超えると `LIMIT` | 使える |
| `await emit(name, data, arrays, shapes)` | 受け手の処理が済むまで | Worker が待つ | 使えない |
| `await call(name, data, arrays, shapes)` | 答えが返るまで | Worker が待つ | 使えない |

- **専用の port**　`Comlink.proxy` は、メイン側の port を呼び出し元に渡さない。Worker を強制終了すると解放の連絡が届かず、閉じる手段もない。そのため `MessageChannel` をジョブごとに作り、終わったら閉じる。
- **順序**　結果とコールバックは別の port を通るので、届く順は決まらない。Worker 側で、送ったものがすべて受け取られてから結果を返す。
- **取消の後**　ジョブの状態を見て捨てるので、`on…` は呼ばれない。
- `onProgress`・`onPost` の例外は `console.error` に出すだけで、処理は続く。`onEmit`・`onCall` の例外は処理に返る。
- 同期ループの中では受け手の確認が届かないので、`post` の上限はループ全体にかかる。

## 配列の受け渡し

配列の代わりに、Arrays と同じ参照 `{"$array": "a12-…"}` を使う。転送すると元の配列の長さは 0 になるので、配列そのものを複数の受け手に渡すと、誰かの転送でほかの受け手の中身が黙って消える。

| 渡し方 | 実行中 | 終わった後 | Worker を強制終了したとき |
|---|---|---|---|
| `copy`（既定） | 読める | そのまま | そのまま |
| `move` | `MOVED` | `MOVED` | `MOVED` |
| `lend` | `LENT` | 同じ参照で戻る | `LOST` |

- `submit` した時点で写す、または手放す。開始を待つ間に元の配列を変えても、結果は変わらない。
- 貸した配列は、処理が返さなくても、失敗しても戻る。処理が同じ名前で別の配列を返せば、その中身になる。途中で失敗した処理が書き換えた分は元に戻らない。
- 一度も開始しなかったジョブの `lend` は、そのまま戻る。
- 配列の形は `input.shapes` で届く。結果や途中結果に `shapes` を付けると、その形の配列になる。付けなければ1次元になり、貸した配列は元の形で戻る。個数と合わない形は `SHAPE` で失敗する。
- 結果の配列は `owner` のものになる。全体の上限は Arrays が決め、超えるとジョブが `LIMIT` で失敗する。
- `onPost` が Promise を返すと、それが済むまで未確認として数える。
- `onPost`・`onEmit` の配列は参照にせず、受け手のものになる。残すなら `buffers.adopt` する。
- `tasks.buffers` は Arrays の表を呼ぶだけで、Arrays が作った配列も扱える。新しいコードでは Arrays の `arrays/v1` を直接使うとよい。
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
3. 停止ボタン、作品の切替、クローンの削除では、待たずに終了する。配列の片付けは Arrays の表が行う。登録は残る。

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
| 2（済） | 作品のブロック。通知は Events、関数と配列はスコープ変数、`call` は Named Functions。配列は Arrays と共有し、画像と数の処理を7つ加えた |
| 3 | compute も Arrays の配列を使う。Worker の管理の共通化 |
| 4 | Worker に置いたままの配列。`BufferInfo.location` はそのための項目 |

## 試験

- `tests/tasks-image.test.ts`・`tests/tasks-numbers.test.ts`：答えの分かる小さな画像と数で、組み込みの処理を確かめる。
- `tests/tasks-*.test.ts`：配列の受け渡し、取消、期限、順序、失敗。同じスレッドの中で本物の `MessagePort` を使い、転送も実際に起こす。
- `tests/tasks-browser.mjs`（`pnpm run test:browser`、CI でも実行）：ヘッドレス Chromium の本物の Worker。メインとの全画素一致、同期ループ中の進捗、強制終了、終わった後に Worker が残らないこと、Worker を禁じたページ。
- `tests/tasks-blocks.test.ts`：ブロックの振る舞い。接続先は代役。
- `tests/blocks-browser.mjs`（`pnpm run test:browser`）：Plus Editor と同じ固定版の VM と描画に、本物の Arrays・Events・Named Values・Named Functions をつなぐ。コンパイラの有無の両方で、サンプルの画素、スコープからの受け渡し、停止、保存と再読み込みを確かめる。公開前の拡張で試すには、`turbowarp-events` などを並べたディレクトリを `PROVIDERS_DIR` に指定する。

## 切り戻し

マンデルブロのブロックは新しいコードを通らない。新しいブロックだけをやめるなら `ParallelExtension` の `extends TaskBlocks` と定義を、口もやめるなら `installWorkerTasks` の1行を外す。0.5.0 のブロックを使った作品は、0.4.0 では開けない。

## 出典

平均フィルターは [vite-react-comlink-worker-assemblyscript-webgpu-boilerplate](https://github.com/kubohiroya/vite-react-comlink-worker-assemblyscript-webgpu-boilerplate)、マンデルブロは [benchmark-webworker-wasm-webgpu](https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu) を元にした（どちらも MIT、[表示](NOTICES.txt)）。
