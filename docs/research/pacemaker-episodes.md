# ペースメーカーのエピソード・保存波形・電池の表示(調べたこと)

状態: 2026-12-11 に調べた。エピソードの一覧と保存波形の画面・ホームの電池のバーの設計のもと

特定の 1 社の画面を写さず、複数のメーカーの資料から共通の考え方を取り出して組んだ(AGENTS.md「名前と表示」)。

## 調べた資料

- Boston Scientific の徐脈のペースメーカーのリファレンス ガイド(Arrhythmia Logbook・Battery Status)
  - https://www.bostonscientific.com/content/dam/elabeling/crm/92390662-001_Pacemaker_RG_en_S.pdf
- Medtronic の製品の性能の報告(RRT の決め方・RRT から EOS までの期間)
  - https://wwwp.medtronic.com/productperformance/model/DDBB1D4-evera-xt.html
  - https://wwwp.medtronic.com/crs-upload/letters/103/103_D00874378--rev_B_Explant_of_Implantable_devices_at_EOS-ICD.pdf
- Abbott の Assurity MRI の説明(保存 EGM の長さ・トリガー・ERI から EOL)
  - https://www.cardiovascular.abbott/us/en/hcp/products/cardiac-rhythm-management/pacemakers/assurity-pacemaker/about/how-it-works.html
  - https://manuals.plus/m/14897d2ff3f42fe7baf0fd2af3a6c7b7720bdf3a4b5c5a6b37d9afcc9a4e2095
- Abbott(旧 St. Jude Medical)の電池のゲージの説明(Technical Insight TI11-005「The Longevity Gauge - Explained」)。
  緑のバーが左から伸び、右端が満タン(5 年以上・3.2 V など)、ERI の印は左端の近く。電池が減るとバーが短くなる
  - https://www.cardiovascular.abbott/content/dam/cv/cardiovascular/pdf/guides/TI-The-Longevity-Gauge-Rev-D-Jul-2016-PDF.pdf
- 保存 EGM の検出前の記録(onset)とマーカーの診断の価値(Europace 2003)・症例報告(トリガー 150 /分・連続 5 拍など)
  - https://pubmed.ncbi.nlm.nih.gov/16008796
  - https://www.hmpgloballearningnetwork.com/site/eplab/articles/Near-Fatal-Episode-Polymorphic-Ventricular-Tachycardia-Captured-Intracardiac-Electrogram-Si

## 分かったこと

**エピソードの一覧**(各社に共通)

- 番号・日時・種類・持続・平均/最大のレートを並べ、選ぶと詳細(要約・保存 EGM・間隔)を開く。
- 種類は、心房の高いレート(モードスイッチ・AT/AF)、心室の高いレート、PMT など。
- 機器はエピソードの数と EGM の長さに上限があり、古い・優先度の低いものから上書きする。

**保存 EGM**

- 心房・心室のリードの EGM と、注釈のマーカー(AS・AR・VP など)を残す。体表心電図は残らない。
- 検出(トリガー)の前から残す(onset)。検出の前の数秒〜十数秒、後の数秒〜十数秒。
- 見るときは、左右に動かす・速さ(10〜100 mm/s)・振幅の倍率・キャリパーで間隔と波高を測る。前・次のエピソードへ移れる。
- 要約に、検出の時の平均の心房・心室のレート・モードスイッチの間の心室のレートなどを出す。
- 機器の分類(心房の高いレートなど)は誤ることがあり(遠隔 R 波を心房のレートとして数えるなど)、保存 EGM とマーカーで確かめるのが大事。

**電池**

- 電池の残りをゲージで出し、ERI(RRT・Explant)・EOL(EOS・Battery Capacity Depleted)を示す。
  ゲージは残りの量で、左が空(ERI・EOL)・右が満タン。減るとバーが左へ縮む(Abbott の説明の図)。
- ERI の後、EOL までは約 3 か月(機種により 1〜6 か月)。マグネットレートは電池の状態で下がる(例: 100 → 90 → 85 /分)。

## このシミュレータでの作り(2026-12-11)

- **ホーム**: 電池とイベントのカードを分けた。電池は残りのバー(左端 EOL・左寄りに ERI・右端 BOL。残りの分だけ左から伸びる)といまの位置、電圧・ERI までの推定・マグネットレート・植込みから。
  ERI から EOL は 3 か月とした。
- **イベントのカード**: 刺激と感知の割合と、エピソードの行(押すと一覧と保存波形へ)。
- **エピソードの画面**: 左に一覧(種類・日・持続・最大レート)、右に要約(検出の後の平均の心房・心室のレート・モードスイッチ)と保存 EGM
  (心房・心室・マーカー・検出の線)。2 秒ずつ動かす・引いて動かす・検出へ・25/50 mm/s・前・次のエピソード。
- **保存 EGM の作り方**: 録画した波形ではなく、同じコアをこの症例の設定で早回しして作る(`apps/web/src/sim/pacemaker/episodes.ts`)。
  シナリオのエピソードの `recording` に、検出の秒・記録の長さ・心臓の設定の変え方(`before`・`during`・`after`)を書く。
  コアの操作 `patch_heart`(心房細動の始まり・f 波の間隔・洞結節の周期・補充調律の周期・室房伝導)で発作の始まりを再現する。
  `during` が無いときは、記録の中から検出を探す(心房はモードスイッチに入ったところ・心室は速い拍が 5 つ続いたところ)。

## まだ無いもの

- 保存 EGM のキャリパー・振幅の倍率・間隔の表(Intervals)。
- エピソードの上書き(上限)と、検出のトリガーの設定。

## 気をつける点(監修で見てほしい)

- pm-012(心房のアンダーセンシング)には、もとは「心房の高いレート 182 /分」のエピソードがあった。再現すると心房の f 波が 1 つも感知されず、
  機器が数えられない(感知できない発作は記録されない)ので、2026-12-11 のオーナー決定でエピソードを消した。解説の「心房細動を見落とす危険」と合う。
