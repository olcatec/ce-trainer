# 調査: 人工呼吸器の画面構成

状態: 2026-12-11 の調査。人工呼吸器のシミュレータ(P2)の画面を作る前の下調べです。根拠は公開の取扱説明書・クイックガイド・研修資料の本文です。画面の写真は見ていません。

**多くの機種に共通する作法**は取り入れ、**1 社だけの特徴**は組にして写しません。

関連する調査(2026-12-12): 機械の動き(トリガー・吸気の終了・アラーム・測定値の定義)は [ventilator-machine-behavior.md](ventilator-machine-behavior.md)、力学とガス交換の式と数値は [ventilator-mechanics.md](ventilator-mechanics.md)、症例の型と目標の数値は [ventilator-cases.md](ventilator-cases.md)。

## 調べた機種

| メーカー  | 機種                | 根拠                                         |
| --------- | ------------------- | -------------------------------------------- |
| Hamilton  | HAMILTON-C6         | 取扱説明書・クイックガイド                   |
| Dräger    | Evita Infinity V500 | 取扱説明書・ポケットガイド                   |
| Getinge   | Servo-u             | 取扱説明書 v4.0                              |
| Medtronic | Puritan Bennett 980 | 研修資料・早見表だけ(取扱説明書は開けず)     |
| GE        | CARESCAPE R860      | クイックリファレンスだけ(取扱説明書は開けず) |

Dräger V800・Servo-i・PB840・Hamilton G5/C3・Philips・日本光電は調べていません。

## 共通の作法(取り入れる)

- 設定の変更は「選ぶ → 調整する → 確定する」の 3 段階。選んでいる間は色が変わる。
- いまのモードの設定値は、画面の 1 辺に常に並ぶ(下の辺が多い)。モードを変えると項目が入れ替わる。
- いちばん上の段に、モードの名前・患者の区分・アラームの文。
- アラームは、高い優先度が赤、中が黄。消音は 2 分。
- 波形は、圧・流量(・換気量)を時間の軸で縦に積む。ループとトレンドは切り替えて出す。
- 測定値のそばに、アラームの上限と下限を小さく出す。
- 吸気ホールド・呼気ホールドは専用の操作で、結果(プラトー圧・auto-PEEP・静的コンプライアンス)は数値で出る。
- 単位は cmH2O・mL・L/min・/min。

## 1 社だけの特徴(組にして写さない)

- Hamilton: 肺の動く図と、離脱の域を示す浮きの指標・左に主な測定値、右に設定・選ぶと黄、有効にするとオレンジ。
- Dräger: 「Touch-Turn-Confirm」と黄 → 濃い緑・右のメニューの帯・低い優先度のターコイズ・線の太さで表す肺の図。
- Getinge: 安全スケールのスライダー・タイルで選ぶモード・遠くから読む表示と家族向けの表示・目標からのずれを色で示す表示。
- Medtronic: まとめて確定・本体のポーズのキー・吸気を強制と自発で塗り分け。
- GE: 過去・現在・未来の作業の場・縦の気道内圧のバー。

## 画面を作るときに使えそうな工夫(案)

- ホールドの結果を波形の上に書き込む(プラトーの位置・駆動圧)。
- 確定の前に、変更した後の予測(体重あたりの換気量・分時換気量・I:E)を出す。確定の後は、前の波形を薄く重ねる。
- 肺保護の目標の帯(体重あたりの換気量・プラトー圧・駆動圧)を、数値と波形の両方に出す。
- アラームの優先度を、色だけでなく形と文でも分ける。
- つまみを前提にせず、スライダーと増減のボタンで操作する。
- 主な数値の横に、短いトレンドを常に出す。

症例の内容(病態)は、終了するまで画面に出しません(AGENTS.md)。

## 出典

- Hamilton C6 取扱説明書: https://www.hamilton-medical.com/dam/jcr:32ec370d-3b9e-45b4-92d4-0f40fef81bd3/HAMILTON-C6_ops-manual_v1.2.x_en_10197564.00.2026-05-05-08-50-10.pdf
- Hamilton C6 クイックガイド: https://www.hamilton-medical.com/dam/jcr:6d97137c-e65e-4133-b3c4-b3090e70d237/HAMILTON-C6_quick-guide_en_624972.00.pdf
- Dräger V500 取扱説明書(写し): https://usme.com/wp-content/uploads/2022/06/draeger-Medcial-evita-infinity-V500_enUS.pdf
- Servo-u 取扱説明書 v4.0(写し): https://icdn.tradew.com/file/201606/1569362/pdf/7325015.pdf
- PB980 早見表: https://www.med.upenn.edu/uphscovid19education/assets/user-content/documents/curricula/pb980-4.6.2020.pdf
- GE R860 クイックリファレンス: https://www.manualslib.com/manual/2920453/Ge-Carescape-R860.html
