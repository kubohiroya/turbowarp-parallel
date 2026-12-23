# TurboWarp-Parallel

<img src="assets/block-icon.svg" alt="" width="48" height="48">

[English](README.md) | 日本語

同じマンデルブロ集合を5通りの方法で描き、画像の一致、時計の動き、処理時間を比べるTurboWarp Plus拡張です。

## 実習

[compare.sb3](samples/compare.sb3) をPlus Editorで開き、同梱された拡張の内容を確認して、信頼できる場合にサンドボックス外の実行を許可します。緑の旗で一括、行ごと、1 Worker、4 Worker固定分割、4 Worker動的分割を順に実行します。Same pixels? が yes、Status が done になるか確認してください。時計が止まる方式を予想し、COUNTとROWSを変えて再実行します。
Worker が失敗すると、その後の比較を止めて「Error / 理由」に原因を表示します。「Try / 実習」に従い、Main ms と Yield ms、時計の進み方を比べましょう。緑の旗で表示を消して再試行できます。

Pages公開後は [Editorで開く](https://turbowarp.org/editor?project_url=https://kubohiroya.github.io/turbowarp-parallel/samples/compare.sb3)・[SB3](https://kubohiroya.github.io/turbowarp-parallel/samples/compare.sb3) も利用できます。

## 制約

Workerを使えない場合は error を読み、main または yield を明示的に選んでください。main は完了まで画面操作が止まります。まず小さな画像から試してください。上限は同時8 Worker、16ジョブ、画像の一辺1024、反復4096回。停止で履歴と表示を消去します。

[ブロック一覧](README.md#block-reference)・[計測と履歴](docs/metrics.md)・[ライセンス](LICENSE)

## 並列実験

[全15単元](https://kubohiroya.github.io/turbowarp-plus-guides-parallel/talk-lessons/)で手順を確認できます。submit の MODE に wasm-main、wasm-static、wasm-dynamic、gpu を指定し、inspect または panel で実行の記録を表示します。[WebGPUの精度と制約](docs/webgpu.ja.md)
