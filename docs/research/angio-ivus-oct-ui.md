# 調査: アンギオ・IVUS・OCT の画面構成

状態: 2026-12-11 の調査。アンギオのシミュレータ(P3)の画面を作る前の下調べです。取扱説明書はどのメーカーも入手できず、根拠は公開のブローシャの画面写真・製品ページ・添付文書・論文・DICOM の規格です。

**多くの機種に共通する作法**は取り入れ、**1 社だけの特徴**は組にして写しません。

## 調べたもの

| 種類     | 機種                                  | 根拠                       |
| -------- | ------------------------------------- | -------------------------- |
| IVUS     | Boston Scientific AVVIGO+ / AVVIGO II | ブローシャの画面写真       |
| IVUS     | Philips IntraSight / SyncVision       | ブローシャの画面写真       |
| IVUS     | Terumo VISICUBE                       | 発表資料(画面の配置は不明) |
| OCT      | Abbott Ultreon 1.0〜3.0 / OPTIS       | 製品ページ・技術報告       |
| OFDI     | Terumo LUNAWAVE                       | 添付文書(画面の配置は不明) |
| アンギオ | Philips Azurion・QCA(Angio+)          | ブローシャ                 |
| 規格     | DICOM(C アームの角度の符号)           | 規格の本文                 |

Canon Alphenix・Siemens Artis の画面の中の表示、CAAS・QAngio XA の画面は確かめられていません。

## 共通の作法(取り入れる)

- 黒い地。断層像をいちばん大きく上に、縦断像(長軸像)を下の横の帯に置く。
- 断層像のいまの位置を、縦断像とアンギオの上のカーソルで示す。
- 内腔と血管(EEM・EEL)の輪郭を別の色・線の種類で描き、数値を同じ色で出す。
- 基本の数値は、内腔の面積・最小と最大の径・血管の面積・プラークの量(%)。
- 長さは、縦断像(または内腔のプロファイル)の上の 2 本のマーカーの間で測る。
- 計画の軸は、遠位の参照・近位の参照・最小内腔の 3 点。自動で見つけ、手で直せる。
- フレームの番号と mm の位置、ブックマーク、再生のボタン、カテーテルの中心からの目盛り。
- C アームの角度は、LAO/RAO と頭側/尾側の 2 つの角度(DICOM は LAO と頭側が正)。
- 冠動脈の区域は AHA の 15 区域(RCA 1〜4・LMT 5・LAD 6〜8・対角枝 9〜10・LCx 11〜15)。

## 1 社だけの特徴(組にして写さない)

- Boston Scientific: 濃紺の左のメニューと丸いブックマーク・括弧の形のマーカーと「Min」・上下対称で灰色に塗った血管のプロファイル・黄緑と水色の輪郭・LongView / Trace Assist / ALA の名前。
- Philips: 黄色 1 色の重ね描き・「Dist ⇄ Prox」・遠位 / 標的 / 近位の 3 枚並び・iFR の黄色い点の列。
- Abbott: 段階を追う作業の流れ(Morphology → Sizing → Deployment → Review)・オレンジの石灰化の弧・白い点線の EEL・オレンジ = 拡張不足、黄 = 不完全圧着。
- Terumo: 本体のつまみ・MLA のアイコン・2 画面の再生。
- Infraredx: 輪の形の脂質の地図。

## 画面を作るときに使えそうな工夫(案)

- 色だけに頼らず、線の種類・形・ラベルも使う。意味ごとの色は独自に決める。
- 縦断像・プロファイル・アンギオ・区域の図を 1 本の位置の軸でそろえ、mm とフレームを常に並べて出す。遠位と近位の向きを明示する。
- 計測値に根拠を付ける(どのフレーム・どの輪郭・式)。
- C アームの角度は、数値に加えて小さな立体の図で示し、短縮(foreshortening)を知らせる。
- タッチとキーボードの両方で操作でき、元に戻せる。

狭窄の場所や病変の種類は、終了するまで画面に出しません(AGENTS.md)。

## 出典

- Boston Scientific AVVIGO+ ブローシャ: https://www.bostonscientific.com/content/dam/bostonscientific/Interventional%20Cardiology/product/avvigo-/avvigo-brochure-ic-1559705.pdf
- Philips SyncVision: https://www.documents.philips.com/assets/20211123/c530e31f79b6431aa270ade900e9e256.pdf
- Philips IntraSight: https://www.documents.philips.com/assets/20240524/88ca1e1652084482b3ebb17a008d3403.pdf
- Philips Azurion: https://www.documents.philips.com/assets/20230721/1ffb7b6a3db644a5975db04600bfeb39.pdf
- Abbott Ultreon の作業の流れ: https://www.cardiovascular.abbott/int/en/hcp/products/percutaneous-coronary-intervention/intravascular-imaging/ultreon-software/ultreon-1-0/workflow.html
- OPTIS の技術報告: https://eurointervention.pcronline.com/article/the-optis-integrated-system-real-time-co-registration-of-angiography-and-optical-coherence-tomography
- ルナウェーブ 添付文書: https://www.pmda.go.jp/PmdaSearch/kikiDetail/ResultDataSetPDF/470034_22500BZX00058000_A_01_05
- DICOM の角度の符号: https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.8.7.5.html
