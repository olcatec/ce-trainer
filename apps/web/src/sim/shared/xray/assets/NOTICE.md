# 胸部の X 線の解剖の素材の出典(心カテマスター・人工呼吸器マスターで共通)

`apps/web/src/sim/shared/xray/assets/` の素材(胸椎・肋骨・胸骨・鎖骨・肩甲骨の `*.glb`、気管の `airway.glb`、肺の血管の `lung-vessels.glb`、胸腔の高さの表 `cavity.json`)は、
BodyParts3D のポリゴンデータから `tools/cath-anatomy` で作ったものです(座標の平行移動・頂点の溶接・面の簡略化・皮質の内側の面の追加。
胸腔の表は、肋骨・肋軟骨・胸骨・椎骨の点と横隔膜の上面から計算したもの)。
2026-12-14 に `sim/cath/assets/` から移しました(人工呼吸器マスターの胸部のレントゲンでも使うため。中身は同じ)。

> BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International

- 配布元: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html
- ライセンス: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html(CC BY 4.0。2026-12-11 に確認)
- 使った部品と入力のハッシュ: 各素材の横の `.json`
