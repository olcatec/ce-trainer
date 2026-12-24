# tools/cath-anatomy-stats

心カテマスターの冠動脈の木の「形の人ごとの違い」を、実際の造影の注釈と同じ式で測って比べる道具です(計画 F)。
考え方と結果は [docs/research/cath-anatomy-variation.md](../../docs/research/cath-anatomy-variation.md)。

**画像はリポジトリに入れません。** 実際のデータ(ARCADE など)はリポジトリの外(`research_notes/angio-datasets/`。git に入れない)に置き、
注釈から測った数値の JSON だけを入れます(`reference-arcade-anatomy.json`)。

## 使い方

```sh
# 実際の造影(ARCADE の SYNTAX の区域の多角形。CC0)
A=research_notes/angio-datasets/arcade/arcade/syntax
node tools/cath-anatomy-stats/real.mjs $A/train/annotations/train.json $A/val/annotations/val.json $A/test/annotations/test.json \
  > tools/cath-anatomy-stats/reference-arcade-anatomy.json

# 実際の造影(CARDIAG の区域のマスク・角度・mm。CC BY 4.0)。約 2 分
node tools/cath-anatomy-stats/real-cardiag.mjs research_notes/angio-datasets/cardiag \
  > tools/cath-anatomy-stats/reference-cardiag-anatomy.json

# 自前の木(症例 × パターン × よく撮る角度)。npm run build:wasm の後に
JITI_ALIAS='{"@/":"<リポジトリ>/apps/web/src/"}' npx jiti tools/cath-anatomy-stats/synthetic.mts > out/anatomy-synthetic.json

node tools/cath-anatomy-stats/compare.mjs tools/cath-anatomy-stats/reference-arcade-anatomy.json out/anatomy-synthetic.json

# 各版の synthetic.mts 30 の結果を、両資料に共通する区域で比べる
node tools/cath-anatomy-stats/distribution.mjs out/before.json out/after.json

# 病変なしの 3D の分岐角・起始位置・枝長。引数はバーチャル冠動脈の最初の種と件数
JITI_ALIAS='{"@/":"<リポジトリ>/apps/web/src/"}' npx jiti tools/cath-anatomy-stats/branches.mts 50001 1000
```

`distribution.mjs` は区域ごとに 25・50・75 パーセンタイルの絶対差の平均、中央値の絶対差、四分位範囲の幅の絶対差を求め、区域を同じ重みで平均します。単位は入力と同じです。実写資料ごとに分けて表示します。

`branches.mts` は分岐点から親の遠位側と娘枝に沿ってそれぞれ 10 mm 先へ引いた直線のなす角を測ります。両側で 10 mm 取れる分岐だけを使います。LM2 は中間枝なし、LM3 はあり、crux は十字部の後下行枝と房室枝です。起始位置は LAD 側では左主幹部の分岐、LCx 側では回旋枝の最初の点からの中心線長です。末尾に `--rows` を付けると合成モデルの種ごとの値を JSON で出力します。

## 測る値

| 値                | 意味                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| lengthWidths      | 区域の写った長さ ÷ 平均の太さ(画像の縮尺によらない)                                                                     |
| tortuosity        | 中心線の長さ ÷ 端と端のまっすぐの距離(1 でまっすぐ)                                                                     |
| bends             | 太さ 2 本ぶんの区間の向きが、次の区間で 45° を超えて変わる所の数(蛇行の定義「45° を超える曲がりが 3 つ以上」に合わせる) |
| tortuousShare     | bends が 3 以上の区域の割合                                                                                             |
| widthMm・lengthMm | 太さと写った長さ(mm。アイソセンターの大きさ。CARDIAG と自前だけ)                                                        |
| branches          | 親の区域(#7・#11・#3)が写るコマで、対角枝・鈍縁枝・後側壁枝の区域がいくつ写っているか                                   |

実際の中心線は、区域の多角形を塗って細線化(Zhang–Suen)し、いちばん長い道を取ります。太さは面積 ÷ 長さ。
自前は、コアの木を線源から見た透視で写し、同じ式で測ります(細い枝・中隔枝は、実際の注釈にも無いので数えない)。
