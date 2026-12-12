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
```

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
