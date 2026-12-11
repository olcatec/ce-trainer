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

   `apps/web/src/sim/cath/assets/*.glb` と、その横の `.json`(入力の OBJ のハッシュ・位置合わせ・三角形の数・出力のハッシュ)を書きます。

## していること

- 頂点を溶接し、**閉じているか**(どの辺もちょうど 2 つの面に逆向きで使われる)と、面が外向きかを確かめます。閉じていない部品があれば止めます(厚みの計算で筋が出るため)。
- 骨は「外の面(皮質の外)」と「内の面(海綿骨)」の 2 枚にします。内の面は、頂点を法線の逆へ `bone.cortexMm` だけ動かします。ただし、その場所の骨の厚みの `bone.maxInsetFraction` 倍を超えては動かしません(薄い突起で突き抜けないように)。
  描く側(`apps/web/src/sim/cath/anatomy/boneLayer.ts`)が、外を重み 1 で足し、内を重み −(1 − `bone.cancellous`)で引いて、皮質の殻にします。
- 座標は BodyParts3D と同じ向き(+X 左・+Y 背中側・+Z 頭側)なので、`registration.translate` の平行移動だけです。
  いまは、上行大動脈の根元を、仮の場面の大動脈の弁輪に重ねています(心臓と大動脈も BodyParts3D にしたら見直す)。
