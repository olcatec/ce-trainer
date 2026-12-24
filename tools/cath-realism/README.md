# tools/cath-realism

心カテマスターの描画の「質感」を、実際の造影の数値と比べる道具です(計画の手順 11)。考え方と結果は
[docs/research/cath-cine-realism.md](../../docs/research/cath-cine-realism.md)。

## 使い方

```sh
npm run build                     # 調整の画面を含むサイトを作る
npm run preview -w @ce-trainer/web # 別の端末で。http://localhost:9000
node tools/cath-realism/capture.mjs out/realism            # 9 方向 × 2 時刻の画像と、造影剤の層
node tools/cath-realism/texture.mjs render out/realism > out/realism.json
node tools/cath-realism/compare.mjs tools/cath-realism/reference-arcade.json out/realism.json
```

`reference-arcade.json` は、実際の造影の公開データ ARCADE(CC0。Zenodo 10.5281/zenodo.10390295)の 120 コマを
同じ式で測った値です。**画像そのものはリポジトリに入れていません**(数値だけ)。測り直すときは、リポジトリの外に展開して:

```sh
node tools/cath-realism/texture.mjs arcade <arcade/syntax/val/annotations/val.json> <arcade/syntax/val/images> 120
```

## 測る値

| 値                           | 意味                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| p5・p50・p95                 | 画面(ふちの 16 画素を除く)の明るさの 5・50・95 % の点(0〜255)                           |
| vessel・background・contrast | 血管の芯の明るさ・血管のまわり(2〜7 画素外)の明るさ・(まわり − 血管) ÷ まわり           |
| noiseByLevel                 | 血管から離れた所の粒(画像 − σ 2 のぼかし)の標準偏差を、局所の明るさごとに               |
| grainLag1・grainLag2         | 粒の、隣(1・2 画素)との相関(粒の大きさの目安)                                           |
| clutter                      | 血管から離れた所の、σ 6 でぼかした明るさのばらつき ÷ 平均(骨や心臓の影などの模様の強さ) |
| border                       | 外側 24 画素の帯の明るさ ÷ 真ん中の明るさ(コリメータと周辺の減光)                       |
| edgeSharpness                | 血管のふちの勾配 ÷ (まわり − 血管)(輪郭の強調・ぼけ)                                    |

実際の造影の血管の型は、データの多角形(SYNTAX の区域ごと)。自前の描画の血管の型は、造影剤の層の明るさ 40 以上。
多角形は細い枝を含まず少し太めに描かれているので、血管の割合と contrast は目安として見る。
