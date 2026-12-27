# cath-studio: 心カテマスターの動画の書き出し

ヘッドレスのブラウザ(GPU)でサイトの `/cath/capture/` を開き、X 線レンダラーで 1 コマずつ決まった時刻で描いて、
ffmpeg で動画(H.264・yuv420p)とポスター(WebP)にします。アプリの中でその場で描くのと同じレンダラーを使います。

いまは手元に書き出すだけです(Cloud Storage への配置と一覧の更新は、症例の形式ができてから)。
冠動脈は心カテマスターのコアで合成します。

## 要るもの

- Node.js 24・リポジトリの `npm ci`(Playwright はこの workspace の依存に入っている)
- Playwright の Chromium(無ければ `npx playwright install chromium`)
- ffmpeg(PATH にあるもの。別の場所なら環境変数 `FFMPEG_PATH`)
- GPU のあるパソコン(GPU が使えないと止まる。そのまま描くなら `--allow-software`)

## 使い方

```sh
npm run build                       # サイトをビルド(レンダラーとコアが入る)
npm run preview -w @ce-trainer/web  # 別の端末で。http://localhost:9000
npm run cath:render                 # jobs/samples.json の動画を out/ に書き出す
npm run cath:render -- --only sample-ap-hr95 --force
```

| 指定                 | 中身                                           |
| -------------------- | ---------------------------------------------- |
| `--jobs <ファイル>`  | 動画の一覧(既定: `jobs/samples.json`)          |
| `--out <場所>`       | 書き出す場所(既定: `out/`。git には入れない)   |
| `--base <URL>`       | サイトの場所(既定: `http://localhost:9000`)    |
| `--only <名前,名前>` | その名前の動画だけ                             |
| `--crf <数>`         | 圧縮の強さ(既定 22。大きいほど小さく粗い)      |
| `--force`            | 入力が同じでも作り直す                         |
| `--allow-software`   | GPU が無くても描く(遅い・見え方がわずかに違う) |

## 動画の一覧の形(`jobs/*.json`)

```json
{
  "fps": 15,
  "seconds": 7,
  "jobs": [
    {
      "name": "sample-ap",
      "view": { "lao": 0, "cranial": 0 },
      "rhythm": { "heartRateBpm": 70, "breath": "hold", "rrJitterMs": 15 },
      "params": { "lag": 0.3 }
    }
  ]
}
```

- `view`: 角度(度)。LAO が正・RAO が負、頭側が正・尾側が負。
- `anatomy` で冠動脈の木の設定を上書きできます。同じ走行を再現するには種に加えて、心臓の姿勢・大きさや枝の指定もそろえます。
- `aorta` には左右の入口部の高さ（`left_ostium_height_mm`・`right_ostium_height_mm`）、右の角度（`right_ostium_angle_deg`）、左右の開き（`ostia_separation_deg`）を指定できます。省略時は標準の大動脈です。バーチャル冠動脈と合わせるときは `exploreAnatomy` が返す `anatomy` と `aorta` を一緒に渡します。
- `params`: レンダラーの数値の上書き。調整の画面(`/cath/lab/`)の「設定をコピー」で書き出したものを入れられる。
- `lungMarkings`: `false` にすると、肺紋理(肺の中の血管と細い枝)を入れない(既定は入れる)。
- `autoExposure`: `false` にすると、明るさの基準を自動で合わせない(`params.windowCenter` をそのまま使う)。

## 出るもの(動画ごと)

- `<名前>.mp4`: 動画。
- `<名前>.webp`: 最初のコマ(造影前なので、ネタばれしない)。
- `<名前>.json`: 記録。入力のハッシュ(`inputHash`)・使った数値・エンジンの版・GPU・ffmpeg の版と指定・コマのハッシュ・動画のハッシュと大きさ。

入力(動画の指定・数値・コマ数・エンジンの版・圧縮の指定)が同じなら、作り直しません。
同じ GPU なら同じコマになりますが、GPU が違うと最後の桁が変わることがあります(記録に GPU の名前を残します)。
