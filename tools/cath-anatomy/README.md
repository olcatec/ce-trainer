# tools/cath-anatomy

心カテマスターの X 線レンダラーの背景の素材(骨)を、BodyParts3D のポリゴンデータから作ります。外の道具(Blender など)は使いません。

## 出典とライセンス

> BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International

- 配布元: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html
- ライセンス: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html(CC BY 4.0。2026-12-11 に確認)
- 素材を使う画面には、この出典を表示します(`apps/web/src/components/cath/AnatomyCredit.astro`)。書き出した動画の記録(`.json`)にも残します。

## 作り方

1. 元のデータ(約 62 MB)は**リポジトリの外**に置きます。`config.json` の `source.sha256` と一致することを確かめてください。

   ```sh
   curl -L -o partof_BP3D_4.0_obj_99.zip https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/partof_BP3D_4.0_obj_99.zip
   sha256sum partof_BP3D_4.0_obj_99.zip
   ```

2. `config.json` の `assets[].parts[].file` の OBJ を、1 つの場所に展開します(例: `unzip -j partof_BP3D_4.0_obj_99.zip 'partof_BP3D_4.0_obj_99/FJ3158.obj' ...`)。
   部品の番号(FJ…)は、配布元の `partof_element_parts.txt` で概念(FMA…)から引きます。

3. 作ります。

   ```sh
   npm run cath:anatomy -- --source <展開した場所>
   ```

   `apps/web/src/sim/shared/xray/assets/*.glb` と、その横の `.json`(入力の OBJ のハッシュ・位置合わせ・三角形の数・出力のハッシュ)を書きます。

## していること

- 素材の種類(`config.json` の `assets[].kind`):
  - `bone`(胸椎・肋骨・胸骨・鎖骨・肩甲骨): 「外の面(皮質の外)」と「内の面(海綿骨)」の 2 枚。内の面は、頂点を法線の逆へ `bone.cortexMm` だけ動かす(その場所の骨の厚みの `bone.maxInsetFraction` 倍まで)。描く側(`apps/web/src/sim/shared/xray/boneLayer.ts`)が、外を重み 1 で足し、内を重み −(1 − `bone.cancellous`)で引いて、皮質の殻にする。
  - `air`(気管): 外の面だけ。描く側が空気として引く。
  - `soft`(肺の血管): 外の面だけ。描く側が、肺の空気を軟部に戻す重みで足す。部品が多いので、`partsOf` の概念(FMA…)から配布元の `partof_element_parts.txt`(展開した場所に置く)で部品を引く。`tips` を付けると、部品ごとの末端(肺門からいちばん遠い頂点。肺門は左右それぞれ、血管の高さの中央 ±40 mm で正中にいちばん近い 2 % の頂点の平均)を `.json` に書く(肺紋理の細い枝の根)。
  - `points`(肋軟骨・横隔膜): 描かない。胸腔の表の壁と床に使う。
- 頂点を溶接し、**閉じているか**(どの辺もちょうど 2 つの面に逆向きで使われる)と、面が外向きかを確かめる。閉じていない部品があれば止める(厚みの計算で筋が出るため)。
- 肋骨の前の部分(`anteriorFadeMm`・`anteriorSmooth`): 前の端に近いほど皮質を薄くし(実際の写真でも前の肋骨は淡い)、端の杯の形のくぼみ(肋軟骨の入る所)をならして丸くする(`lib/mesh.mjs` の `smoothTip`。つながりは変えないので閉じたまま)。
- 面は短い辺から順につぶして軽くする(`simplifyMm`。`lib/simplify.mjs`。閉じたまま・向きもそのまま。外の道具は使わない)。肋骨は 1 本 約 1 万 → 約 700 面。細い部品(肺の小さな血管)で体積が半分より小さくなるときは、つぶさない。
- **胸腔の高さの表**(`cavity.json`): BodyParts3D には肺の表面のメッシュが無い(気管支と血管だけ)。そこで、4 mm ごとの輪切りで、胸郭の壁(肋骨・肋軟骨・胸骨・椎骨の点)のいちばん内側から 4 mm 内側を胸腔の輪郭にし、縦の柱ごとに肺の入る高さの上(いちばん高い輪切り)と下(横隔膜の上面。点の無い所はまわりから埋める)を求める。描く側(`anatomy/lungs.ts`)が、縦隔の真ん中の帯を心臓に合わせて除き、閉じた面にする。
- 座標は BodyParts3D と同じ向き(+X 左・+Y 背中側・+Z 頭側)。`registration.translate` で平行移動したあと、`registration.scaleY` で前後を背骨の前の面を基準に、`registration.scaleX` で左右を体の正中を基準に広げる(胸郭を、論文の平均の心臓に合わせる。docs/models/cath.md「心臓と胸郭の位置合わせ」)。
