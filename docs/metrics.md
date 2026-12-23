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
