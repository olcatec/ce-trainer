# 調査: ペースメーカーの症例の型と数値の根拠

状態: 2026-12-11 の調査。症例(`scenarios/pacemaker/`)の数値と解説の根拠です。
「資料で確認」は、本文か抄録を開いて確かめたもの。そうでないものは一般の知識による推定で、症例では臨床の監修で確かめる前提です。

## 症例の型と根拠

| 型                                | 主な数値(資料で確認したもの)                                                             | 症例           | 出典    |
| --------------------------------- | ---------------------------------------------------------------------------------------- | -------------- | ------- |
| 完全房室ブロック・依存            | 捕捉不全のとき補充調律 30〜45 /分、心室ペーシング率 99.9 %                               | pm-001, pm-003 | A, B, C |
| 徐脈性心房細動(VVI)               | 洞不全・発作性心房細動から慢性心房細動へ。心室ペーシング率 60 % 台                       | pm-004         | F       |
| 植込み後の閾値上昇(exit block)    | 0.7 V → 1 か月 1.5 V → 3 か月 5.5 V(0.4 ms)、インピーダンスは変わらない、補充調律 30 /分 | pm-008         | A, G    |
| リードの位置移動                  | 閾値 0.75 → 2.5 V、R 波 13.0 → 0.5 mV 未満、インピーダンス 455 → 380 Ω                   | pm-009         | D, G    |
| 導体の断線                        | インピーダンス 303 → 1891 → 3827 Ω、最大出力でも捕捉しない                               | pm-010         | B, G    |
| 絶縁の損傷                        | 閾値 0.7 → 6 V、インピーダンス 840 → 260 Ω(300 Ω 以上の低下)                             | pm-011         | G       |
| T 波のオーバーセンシング          | VVI 70・感度 0.9 mV で実際の心拍 40〜48、感度 2 mV で 70 に戻る                          | pm-014         | C, K    |
| 遠隔 R 波(不適切なモードスイッチ) | 不適切なモードスイッチのいちばん多い原因。心房の感度を下げる・PVAB を調整する            | pm-015         | L       |
| PMT                               | 室房伝導 350〜360 ms、PVARP 225〜275 ms、頻拍 109〜123 /分。PVARP を 350 ms 以上に       | pm-016         | N, O    |
| 電池の消耗(ERI)                   | ERI 2.50 V 以下・マグネットレートの低下・レート応答の停止(機種で違う)。ERI で VVI 65     | pm-017         | Q, R    |
| ペースメーカー症候群              | ERI で VVI になり逆行性の P 波、心房リードの断線から                                     | pm-018         | R, U    |
| 変時性不全                        | 運動負荷試験を使ったレート応答の調整                                                     | pm-020         | T       |
| フュージョン・偽フュージョン      | DDDR 60、AV 180/150 ms。下限レートを上げて正常と確かめる                                 | pm-021         | J       |
| 上限レートの動作                  | 2:1 になる心拍数は AV 間隔 + PVARP(TARP)で決まる                                         | pm-022         | V       |
| 強さ–時間曲線                     | 時値 心房 0.24・心室 0.25 ms、安全域は時値での閾値の 2 倍                                | pm-023         | W       |

2 度房室ブロック(pm-005, pm-006)・洞停止(pm-007)・心室ペーシング抑制(pm-024, pm-025)は、症例報告を開いて確かめられていません。数値は一般の知識によります。

## フォローアップの数値の目安

- 植込み時: P 波 1.5 mV 以上、R 波 5.0 mV 以上、双極のインピーダンス 400〜1000 Ω、閾値 0.5 ms で 1 V 未満(AA)。
- インピーダンスが前回から 300 Ω 以上変われば異常を疑う。原因ごとの組み合わせ(G):

| 原因       | 閾値   | インピーダンス |
| ---------- | ------ | -------------- |
| 断線       | 上がる | 上がる         |
| 絶縁の損傷 | 上がる | 下がる         |
| 位置移動   | 上がる | 正常           |

- 出力の安全域: 時値での電圧閾値の 2 倍(W)。「パルス幅閾値の 3 倍」「感度は波高の 1/2〜1/3」は出典を確かめられていません(推定)。

## まだ症例にしていない型

クロストークとセーフティペーシング・筋電位のオーバーセンシング・Twiddler/Reel 症候群・リードと本体の接続部の問題(モデルが未対応)。

## 出典

- A: 植込み時良好の心室閾値が慢性期に急上昇し 2 回の再手術を要した完全房室ブロックの 1 例(Therapeutic Research 36(3), 2015) https://square.umin.ac.jp/saspe/archive/44/44th_01.pdf
- B: Escape-Noncapture Bigeminy(HeartRhythm Case Reports, 2022) https://pmc.ncbi.nlm.nih.gov/articles/PMC9237271
- C: T-wave oversensing precipitating cardiogenic shock in a pacer-dependent patient(HeartRhythm Case Reports, 2023) https://pmc.ncbi.nlm.nih.gov/articles/PMC10691938
- D: ペースメーカー植込み後にリード移動を認め再固定に難渋した 1 症例(Therapeutic Research 40(4), 2019) https://square.umin.ac.jp/saspe/archive/53/53th_01.pdf
- F: 右室前面心外膜ペーシングから両心室ペーシングへの up grade(第 52 回 埼玉不整脈ペーシング研究会) https://square.umin.ac.jp/saspe/archive/52/52th_02.pdf
- G: Medial subclavicular musculotendinous complex and insulation break(Indian Heart Journal, 2015) https://pmc.ncbi.nlm.nih.gov/articles/PMC4798979
- J: Pseudofusion in a dual chamber pacemaker(Journal of Arrhythmia, 2016) https://pmc.ncbi.nlm.nih.gov/articles/PMC4823583
- K: Inappropriate pacing due to T-wave oversensing(Journal of Thoracic Disease, 2020) https://pmc.ncbi.nlm.nih.gov/articles/PMC7330290
- L: AVOID-FFS(PLoS One, 2012) https://doi.org/10.1371/journal.pone.0038277
- N: CRT-D でペースメーカ起因性頻拍の経験(Therapeutic Research 45(6), 2024) https://square.umin.ac.jp/saspe/archive/62/62nd_01.pdf
- O: Algorithm-Facilitated PMT Mimicking Refractory Septic Shock(JACC Case Reports, 2026) https://doi.org/10.1016/j.jaccas.2026.110616
- Q: Magnet Rate, Battery Voltage and ERI Indications(Abbott Technical Insight, 2017) https://www.cardiovascular.abbott/content/dam/cv/cardiovascular/pdf/guides/TI-Nonlatching-Pacers-MagnetRate-BatteryVoltage-ERIIndications-Jan-2017.pdf
- R: Adverse clinical events caused by pacemaker battery depletion: two case reports(BMC Cardiovascular Disorders, 2020) https://link.springer.com/article/10.1186/s12872-020-01622-x
- T: CPET-Guided Optimization of Pacemaker Rate-Response(JACC Case Reports, 2025) https://doi.org/10.1016/j.jaccas.2025.105278
- U: Pacemaker syndrome due to atrial lead fracture(Clinical Case Reports, 2020) https://doi.org/10.1002/ccr3.2579
- V: Hitting the Wall: 2:1 Block in Pacemaker Patients(PACE, 2025) https://doi.org/10.1111/pace.70006
- W: Coates S, Thwaites B. The Strength-Duration Curve and Its Importance in Pacing Efficiency(PACE, 2000) https://warwick.ac.uk/fac/sci/eng/research/grouplist/biomedicaleng/abspie/es97f_heathtechnologyengineering2018/coates_et_al-2000-pacing_and_clinical_electrophysiology.pdf
- AA: Pacemaker lead malposition in the left atrial roof is masked by normal pacing thresholds, Table 1(Journal of Cardiothoracic Surgery, 2014) https://link.springer.com/article/10.1186/1749-8090-9-53/tables/1

埼玉不整脈ペーシング研究会の過去の抄録の一覧(https://square.umin.ac.jp/saspe/06syouroku.htm)は、臨床工学技士による実例が多く、症例を足すときの元として使えます。
