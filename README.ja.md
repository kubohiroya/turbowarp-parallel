# TurboWarp-Parallel

<img src="assets/block-icon.svg" alt="" width="48" height="48">

[English](README.md) | 日本語

同じマンデルブロ集合を5通りの方法で描き、画像の一致、時計の動き、処理時間を比べるTurboWarp Plus拡張です。

## 実習

[compare.sb3](samples/compare.sb3) をPlus Editorで開きます。緑の旗で一括、行ごと、1 Worker、4 Worker固定分割、4 Worker動的分割を順に実行します。Same pixels? が yes、Status が done になるか確認してください。時計が止まる方式を予想し、COUNTとROWSを変えて再実行します。
Worker が失敗すると、その後の比較を止めて「Error / 理由」に原因を表示します。「Try / 実習」に従い、Main ms と Yield ms、時計の進み方を比べましょう。緑の旗で表示を消して再試行できます。

Pages公開後は [TurboWarp Plus Editorで開く](https://kubohiroya.github.io/turbowarp-plus-editor/editor.html?lang=ja&project_url=https://kubohiroya.github.io/turbowarp-parallel/samples/compare.sb3)・[SB3](https://kubohiroya.github.io/turbowarp-parallel/samples/compare.sb3) も利用できます。

## 制約

Workerを使えない場合は error を読み、main または yield を明示的に選んでください。main は完了まで画面操作が止まります。まず小さな画像から試してください。上限は同時8 Worker、16ジョブ、画像の一辺1024、反復4096回。停止で履歴と表示を消去します。

[ブロック一覧](README.md#block-reference)・[計測と履歴](docs/metrics.md)・[ライセンス](LICENSE)

## 並列実験

[全15単元](https://kubohiroya.github.io/turbowarp-plus-guides-parallel/talk-lessons/)で手順を確認できます。submit の MODE に wasm-main、wasm-static、wasm-dynamic、gpu を指定し、inspect または panel で実行の記録を表示します。[WebGPUの精度と制約](docs/webgpu.ja.md)

## 処理を Worker で動かすブロック

拡張が登録した処理を Worker で動かし、進みや途中結果をイベントで受け取れます。配列や関数は、`スコープ` ブロックの変数で渡します。

| サンプル | 内容 |
|---|---|
| [line-drawing.sb3](samples/line-drawing.sb3) | 写真を線画にする |
| [count-by-color.sb3](samples/count-by-color.sb3) | 赤い玉を数えて、1つずつ印を付ける |
| [draw-and-blur.sb3](samples/draw-and-blur.sb3) | マンデルブロ集合を計算しながら描き、終わった画像をぼかす |

画像の明るさ・白黒・輪郭・違い・色のかたまり、数の中央値・並べ替え・周波数を調べる処理、並びを混ぜる処理、場所の一覧どおりに中身を入れ替える処理が入っています。[処理の一覧](docs/worker-tasks.ja.md#用意している処理)

配列を作る・読む・表示するには [TurboWarp Arrays](https://github.com/kubohiroya/turbowarp-arrays) を使います。通知には [Events](https://github.com/kubohiroya/turbowarp-events) も、配列や関数を渡すには [Named Values](https://github.com/kubohiroya/turbowarp-named-values) 0.10.0 以降も必要です。[使い方](docs/worker-tasks.ja.md#作品のブロック)

## 拡張から使う

ほかの拡張は、自分の JS や Wasm の処理を登録し、Worker で動かせます。進捗や途中結果のコールバックと、配列のコピーなしの受け渡しにも対応します。[設計と使い方](docs/worker-tasks.ja.md)

## 発展実習

[配列の分割と結合](https://kubohiroya.github.io/turbowarp-parallel/arrays.html)・[ブラウザー実習](https://kubohiroya.github.io/turbowarp-parallel/lab.html)・[計算ブロックの仕様](docs/compute.ja.md)

- structured-data で同じスプライトに名前付き配列 pixels を作り、JSON 値を `[0,64,128,255]` にします。structured array の NAME に pixels、OP に sum、COUNT に 3 を入れると、逐次と並列の合計はどちらも447。brightness と DELTA 20 ならどちらも `[20,84,148,255]` です。名前の解決には共通の named-data レジストリを使います。入力には書き戻しません。
- compare brightness では同じ配列の JSON を直接渡します。明るさ補正の計算ブロックを型検査し、参照版と1 Worker版を比較します。計算手順を編集するにはブラウザー実習で「計算ブロック」を選びます。
- どちらも結果を JSON（sequential と parallel）で返し、失敗時は error に理由を返します。発展実習の同時実行は1件です。次の実験を開始するか作品を停止すると前の実験は中止され、空文字を返します。

接続試験には structured-data 0.15.0 と named-data 0.10.0 を使用。ホストが初期化前に STRUCTURED_DATA_MVP と NAMED_DATA_REGISTRY_MVP を有効にし、同一の VM runtime にレジストリが登録されている必要があります。未対応のエディターではブラウザー実習で配列を直接入力してください。通常のマンデルブロ実習にこれらの設定は不要です。
