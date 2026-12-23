# 計測の読み方

同じスクリプトで submit → waitJob(last) → metric(last, ms) の順に使う。別スクリプトには last の数値を渡す。別スプライトやクローンでは他の対象のジョブを参照できない。行番号は0から始まり末尾を含まない。TO=-1 で画像の末尾を指定する。手動分割は複数の範囲を投入し waitAll 後に pixel で読む。idle はジョブの実行枠が解放された通知。タスク内の個別Workerの稼働区間は task で調べる。

- ms は入力検査・確保・Worker生成・通信・画像への書き込み・終了を含む経過時間。show の描画は別。frame は実行中のアニメーションフレーム間隔と両端の観測区間の最大値。短い試行では全時間になる。
- compute は各タスクの終了−開始、wait は割当−投入、roundtrip は受領−割当、draw は画像への格納完了−受領の合計。並行した区間は重なる。往復には計算やキュー待ちも含まれ、通信だけの時間は不明。bytes はWorkerから渡した画素データ量。送信制御メッセージは含めない。
- まず main を実行し match で同じ入力・行範囲の全画素を比較。次に同じ方式・送信方法・分割幅で1 Workerを計測してから p Workerを実行。speedup は直近の T1/Tp、efficiency は speedup/p。各ジョブでWorkerを作り直す。初回は別に記録し、反復は median で集計。欠測は空欄。端末、ブラウザ、入力、記録の有無を併記する。
- 拡張APIの connectTrace(session) に [algorithm-trace](https://github.com/kubohiroya/turbowarp-algorithm-trace/tree/309f4f0f5de089047e3ca6d62914e81aa183dd93) のTraceSessionを注入する。targetId と name=parallel で購読する。markのdiffに version, job, mode, kind, task, worker, start, end, bytes, time を格納。runId と sequence はセッションが付ける。時刻はホストの performance.timeOrigin 基準のms。Workerから届く開始・終了は発生時刻と受信順が異なる。画像データは送らない。購読解除はsubscribeの戻り値で行い、connectTrace() で次のジョブから接続を外す。

## 統合確認（2026-12-23）

![Plus Editorの実行画面](compare.png)

Chromium 141（ヘッドレス）と公開Plus Editor 0.5.12。project_url のSB3応答だけをローカルの samples/compare.sb3 に差し替えた。未公開のPages配信確認は含まない。拡張の許可画面で内容を確認し、実行画面を開き、VMの緑旗・途中停止・再実行を操作した。再実行直後は未測定欄が空、Status は running。完了時は done、最終画像の全画素比較は yes。VMでSB3に保存し再読込した後も done / yes。実行画面の切替時にGUIから Monitor rectangle not formatted correctly の出力があり、計測欄8個と画像の表示は確認できた。時間は端末やウィンドウ状態に左右される一例。

別試験で algorithm-trace 309f4f0 の実装からTraceSessionを生成。8行の yield で48イベントを受信し、購読解除後は増加しないことを確認。800×800・反復4096の実Worker試験では、固定4分割と動的80分割で copy と transfer の両方が逐次と一致した。

## 0.2.0 の観察パネル

submit の直後に inspect (ステージ) または panel (エディターのフローティングパネル) を置くと、履歴を最大10回/秒で表示します。waitJob の後に置けば計算中の描画を省けます。左はWorkerの時間軸、右は同じタスクの行と画素です。最新の完了を黄色枠で示し、選択中のタスクが割り当てられるまでの待ちを軸下の線で表示します。前へ・次へは受領後の格納完了順（中止・失敗も終端）です。稼働率はこの時点までに終わったタスクの計算時間の和を、経過時間と設定枠数の積で割った参考値です。進行中は未完了分を含みません。

タスクごとの時刻と表示用の累積量を分け、再生時に計算・イベント発行を繰り返しません。タスクは最大1024帯、ジョブは16件、間引きなし。停止と作品切替で解除します。高頻度の表示にはCanvasを用い、図式化用ライブラリや表の実装を追加せず、algorithm-traceの任意購読と同じタスク時刻を参照します。

Chromium 141のヘッドレス環境、800×800、反復128、動的80帯の1試行では、パネルあり112.9 ms、なし92.6 ms。起動やスケジューリングのばらつきがあり、差を一定の負荷とはみなしません。固定4帯・動的80帯とも全画素一致。tests/viewer-browser.mjs で再測定できます。

## 計算方式の選択

- wasm-main、wasm-static、wasm-dynamic はAssemblyScriptを事前にコンパイルした f64 の計算です。wasmInit は初期化・メモリ確保、wasmCopy はWasm領域から転送用配列へのコピー時間の合計。Workerごとに独立したインスタンスを使用します。Wasmが使えないときは error を読み、main 等へ手動で切り替えます。
- gpu は [WebGPUの実験](webgpu.ja.md) を参照。gpuInit、gpuUpload、gpuCompute、gpuReadback はホストから見た各区間のmsです。gpuCompute は投入から完了待ちまでです。GPU内部の専用タイマーではありません。show 後の display は画像提出のCPU側時間、withDisplay は計算全体とその合計で、画面の走査までは含めません。
- 同条件で先に main を実行し、mismatch でRGBAの差分画素数、firstMismatch で最初の座標を確認します。反復回数を色に変換する際に同じ色になる場合があります。計算結果の精度を考察するときは単精度と倍精度を区別します。
