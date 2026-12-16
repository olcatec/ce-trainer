# 人工呼吸器マスターの患者モデル

顔、首、前腕、手、髪、眉に使う架空の成人モデル。病衣、寝具、眼球、気道に付く部品は three.js で組み合わせる。実在の患者の情報や画像は使っていない。

## 出典

- [MakeHuman Community のライセンス説明](https://static.makehumancommunity.org/mpfb/faq/is_it_really_free.html)のとおり、グラフィック素材は CC0。ベースメッシュと表情などのターゲットは [MPFB の同一リビジョン](https://github.com/makehumancommunity/mpfb2/tree/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data)に固定した。
- [MakeHuman System Assets の CC0 パック](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip)から middleage_asian の肌、short02・short03 の髪、eyebrow002 の眉を使用。元のメッシュのクレジットは Data Collection AB、Joel Palmius、Jonas Hauquier。入力の SHA-256 は `inputs.sha256` に記録した。

## 再生成

通常の Web ビルドは生成済みの GLB を使う。再生成時は Python 3.11 以降と Blender 5.3 を使用する。入力と中間ファイルはリポジトリの外の作業ディレクトリに置く。次の例ではルートから実行し、`blender` は実行ファイルのパスに合わせる。

```powershell
$work = Join-Path $env:TEMP 'ce-ventilator-patient'
python tools/ventilator-patient/prepare.py $work
blender --background --factory-startup --python-exit-code 1 --python tools/ventilator-patient/build.py -- $work apps/web/src/sim/ventilator/bedside/assets
```

- `prepare.py` は入力を取得し、ハッシュが一致したパックから必要なディレクトリだけを展開する。
- `build.py` は必要な部位を選択し、使う UV の範囲を残して肌のテクスチャを作る。頭部は眼の位置、前腕は肘と手首で位置を合わせる。単位は m。反対側の腕は描画時に反転して共用する。
- 顔と手には近くの面による遮蔽を頂点色に焼き込む。顔のシェイプキーは `Blink`、`Effort`、`Accessory`。眉にも `Effort` がある。前腕、顔と眉の原点、部品名は `portrait.ts` に対応する。
- PC 用は曲面を 1 段階細分化し肌を 3072 px、髪を 1024 px にする。軽量版は細分化前のメッシュを使い、肌を 1024 px、髪を 512 px にする。

## 毛髪と寝具

PC の髪は透過テクスチャの不透明な部分を選んで、毛先へ細くなる毛束を配置する。軽量版ではこの追加の形状を省略する。

毛布の格子は Python と NumPy で再生成できる。幅、長さ、対角の伸びと曲げをばねで近似し、腰や脚と寝具の高さを下限にして落ち着かせる。実行時には格子の位置を mm から m に直して使い、PC は格子の間を補間する。折り返しと縫い目は同じ格子に沿わせる。

```powershell
python tools/ventilator-patient/bedspread.py apps/web/src/sim/ventilator/bedside/assets/drape.json
```
