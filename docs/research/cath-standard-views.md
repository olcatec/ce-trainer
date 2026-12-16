# 心カテマスター: よく使う撮影の角度(文献調査)

状態: 2026-12-17。角度は教科書・施設で幅があり、その幅の中で選んだ目安。臨床の監修の前。

## オーナー指示(2026-12-17)

- よく使う角度のボタン(バーチャル冠動脈・プレイの画面・結果の画面)は、造影している冠動脈(LCA・RCA)で選択肢を替える。基本の角度は調べて決める。

## 決めた角度(`apps/web/src/sim/cath/quiz/angleControl.ts` の `STANDARD_VIEWS`)

左冠動脈(LCA):

| 角度 | よく見える所 | 文献の幅 |
|---|---|---|
| RAO 30 | 左冠動脈の全体 | RAO 単独を最初の 1 枚に挙げる解説(ceme・心カテブートキャンプ) |
| RAO 30 / CAU 25 | 左主幹部・回旋枝・鈍縁枝 | RAO 20〜40 / CAU 20〜30(Wikidoc・Kern) |
| RAO 30 / CRA 30 | 前下行枝の中間部から末梢・対角枝 | RAO 5〜45 / CRA 20〜45(Kern ほか) |
| AP / CRA 35 | 前下行枝の近位部から中間部 | AP / CRA 30〜40(Wikidoc は 40) |
| LAO 50 / CRA 30 | 前下行枝と対角枝の分岐(#9・#10) | LAO 30〜50 / CRA 20〜30(Wikidoc は LAO 50 / CRA 30) |
| LAO 45 / CAU 30 | 左主幹部の分岐(#5・#6・#11。スパイダー) | LAO 30〜60 / CAU 10〜45(Wikidoc は LAO 50 / CAU 30) |
| AP / CAU 30 | 左主幹部と回旋枝 | AP / CAU 30(Wikidoc) |

右冠動脈(RCA):

| 角度 | よく見える所 | 文献の幅 |
|---|---|---|
| LAO 45 | 右冠動脈の全体(#1〜#3)。入口部・近位部 | LAO 30〜60(Wikidoc は LAO 30、教科書は LAO 45、国内の解説は LAO 45〜60) |
| RAO 30 | 右冠動脈の中間部(#2・#3) | RAO 30〜45(Wikidoc は straight RAO 30) |
| LAO 30 / CRA 30 | 右冠動脈の遠位部と #4AV・#4PD の分岐 | LAO 30〜50 / CRA 15〜30(Kern・国内の解説) |
| AP / CRA 30 | #4AV・#4PD の分岐(crux) | AP / CRA 30〜40(Wikidoc は AP / CRA 30。軽く吸気で横隔膜を外す) |

- 左冠動脈の RAO 30 / CAU 25 と LAO 45 / CAU 30 は、症例の解説(ca-003 など)の角度とそろえた。
- 右冠動脈は 4 つ。国内の解説も LAO・RAO・頭側(LAO+CRA または AP+CRA)の 3〜4 方向を挙げる。

## 出典

- Wikidoc「Coronary angiography standard views」 https://www.wikidoc.org/index.php/Coronary_angiography_standard_views
- EuroIntervention「Tools and techniques: angiographic views」(LCA は前下行枝に頭側・回旋枝に尾側、RCA は LAO で入口部・近位部、LAO+頭側で遠位の分岐) https://eurointervention.pcronline.com/article/tools-and-techniques-angiographic-views
- Kern MJ. The Cardiac Catheterization Handbook(第 3 版の角度の表。上の Wikidoc ほかの引用による)
- 国内の解説(角度の数値は無く方向だけ): 冠動脈造影 CAG(ceme) http://ceme.me/pci/coronary-angiography/ ・心カテブートキャンプ https://med-infom.com/?p=1031
