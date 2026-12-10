# リプレイの形式

状態: P0 の実装に合わせた版(保存・再生の画面と、サーバーでの検証はまだありません)

リプレイは、1 回のプレイをそのまま再現できる記録です。保存・再生・採点・(将来の)点の検証に使います。

## 形

```json
{
  "format": 1,
  "sim": "pacemaker",
  "engine": { "version": "0.1.0", "wasm_sha256": "9f2c…" },
  "scenario": { "id": "pm-001", "version": 1, "sha256": "41aa…" },
  "seed": "1234567890123",
  "commands": [
    {
      "tick": 4200,
      "cmd": { "type": "start_threshold_test", "chamber": "v", "start_amplitude_cv": 250 }
    },
    { "tick": 19850, "cmd": { "type": "stop_threshold_test" } }
  ],
  "end_tick": 31000,
  "checkpoints": [{ "tick": 10000, "state_hash": "c3a1…" }],
  "ui": { "rewind_used": false, "hints_used": 0 }
}
```

| 項目                 | 意味                                            |
| -------------------- | ----------------------------------------------- |
| `format`             | この形式の版                                    |
| `sim`                | シミュレータの名前                              |
| `engine.version`     | コアの版。コアの動きが変わるたびに上げる        |
| `engine.wasm_sha256` | 動かした `.wasm` のハッシュ                     |
| `scenario`           | シナリオの ID・版・内容のハッシュ               |
| `seed`               | 乱数の種。64 ビットの整数を 10 進の文字列で書く |
| `commands`           | 操作の列。`tick` はコアが受け取った刻み(昇順)   |
| `end_tick`           | プレイを終えた刻み                              |
| `checkpoints`        | 途中の状態のハッシュ。計算し直した結果と比べる  |
| `ui`                 | 画面の側の記録。コアの計算には使わない          |

## 決まり

- **操作の時刻はコアが決める。** 画面が操作を送り、コアが受け取った刻みを記録します。
- **同じ `.wasm` でだけ再現を約束する。** 版をまたぐ再現は約束しません。古いリプレイは古い `.wasm` で計算し直します。
- **状態のハッシュに浮動小数を入れない。** 整数の状態だけを決まった順に並べて計算します。
- **指標はコアが出す。** リプレイを最後まで流すと、コアが生の指標(下の例)を返します。点は、指標に採点基準(版つき)を当てて計算します。
- **巻き戻し・ヒントを使った回**は `ui` に残し、ランキングの対象から外します。

## 指標の例(ペースメーカー)

```json
{
  "tests_run": 1,
  "reported_threshold_cv": 75,
  "true_threshold_cv": 75,
  "test_pulse_width_us": 400,
  "test_duration_ms": 14700,
  "loss_of_capture_paces": 4,
  "longest_vv_interval_ms": 2500,
  "final_amplitude_cv": 200,
  "final_pulse_width_us": 400,
  "final_true_threshold_cv": 62
}
```

- `true_threshold_cv` は、最後のテストのパルス幅での閾値を、テストの出力の格子(下げ幅)へ切り上げた値です。テストをしていなければ `null` です。
- `final_true_threshold_cv` は、最終のパルス幅での閾値そのもの(格子に丸めない値)です。
- `longest_vv_interval_ms` は、テストを始めてから、止めた後の最初の拍までの、いちばん長い心室の間隔です。

## 検証(将来)

サーバーは、`engine.wasm_sha256` の `.wasm` を Node.js で読み、`scenario`・`seed`・`commands` を流して指標を計算し直します。
`checkpoints` のハッシュと指標が一致すれば、その記録を正しいものとして扱います。
