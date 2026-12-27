import type { MessageKey } from '@/i18n'

// 本文はオフラインで読めるようYAMLに持ち、資料の位置はPDFの先頭を1ページ目として指定する。
export const CLINICAL_LINKS = {
  ceBasic: 'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/kihongyoumushishin2010n.pdf',
  ceRespiratory:
    'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin01.pdf',
  ceBypass: 'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin02.pdf',
  cePurification:
    'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin03.pdf',
  ceSurgery: 'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin04.pdf',
  ceCritical: 'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin05.pdf',
  ceCath: 'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin06.pdf',
  ceHyperbaric:
    'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin07.pdf',
  cePacing: 'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin08.pdf',
  ceManagement:
    'https://ja-ces.or.jp/ja-ces/01jacet/shiryou/pdf/2012gyoumubetsu_gyoumushishin09.pdf',
  ceEndoscopy:
    'https://ja-ces.or.jp/ja-ces/ce/wp-content/uploads/2013/07/2771417d7d5e102731aee5a7119fbd2f.pdf',
  ceInfection:
    'https://ja-ces.or.jp/ja-ces/ce/wp-content/uploads/2013/03/50e316add8be37f0e1c0a628edcd0829.pdf',
  jsaMonitoring: 'https://anesth.or.jp/files/pdf/monitor3.pdf',
  jsaAnesthesia: 'https://anesth.or.jp/files/pdf/guideline_checkout_20221117.pdf',
  jges: 'https://www.jstage.jst.go.jp/article/gee/68/9/68_1597/_html/-char/ja',
  dialysisInfection:
    'https://www.touseki-ikai.or.jp/htm/05_publish/doc_m_and_g/20231231_infection_control_guideline.pdf',
  jsdt: 'https://www.jsdt.or.jp/tools/file/download.cgi/1709/%E6%97%A5%E6%9C%AC%E9%80%8F%E6%9E%90%E5%8C%BB%E5%AD%A6%E4%BC%9A2016%E5%B9%B4%E7%89%88%E9%80%8F%E6%9E%90%E6%B6%B2%E6%B0%B4%E8%B3%AA%E5%9F%BA%E6%BA%96.pdf',
  jrc: 'https://www.jrc-cpr.org/wp-content/uploads/2022/07/JRC_0017-0046_BLS.pdf',
  jrsPulse: 'https://www.jrs.or.jp/activities/guidelines/file/pulse-oximeter_medical.pdf',
  jsmiSterile: 'https://www.jsmi.gr.jp/pdf/guideline2021ver2.pdf',
  cdcGlucose: 'https://www.cdc.gov/injection-safety/hcp/infection-control/index.html',
  cdcDisinfection:
    'https://www.cdc.gov/infection-control/hcp/disinfection-sterilization/summary-recommendations.html'
} as const
export const CLINICAL_TITLES = {
  ceBasic: '臨床工学合同委員会「臨床工学技士基本業務指針2010」',
  ceRespiratory: '日本臨床工学技士会「呼吸治療業務指針」',
  ceBypass: '日本臨床工学技士会「人工心肺業務指針」',
  cePurification: '日本臨床工学技士会「血液浄化業務指針」',
  ceSurgery: '日本臨床工学技士会「手術室業務指針」',
  ceCritical: '日本臨床工学技士会「集中治療業務指針」',
  ceCath: '日本臨床工学技士会「心血管カテーテル業務指針」',
  ceHyperbaric: '日本臨床工学技士会「高気圧酸素業務指針」',
  cePacing: '日本臨床工学技士会「ペースメーカ／ICD業務指針」',
  ceManagement: '日本臨床工学技士会「医療機器管理業務指針」',
  ceEndoscopy: '日本臨床工学技士会「内視鏡業務指針」',
  ceInfection: '日本臨床工学技士会「医療機器を介した感染予防のための指針」',
  jsaMonitoring: '日本麻酔科学会「安全な麻酔のためのモニター指針」第5回改訂',
  jsaAnesthesia: '日本麻酔科学会「麻酔器の始業点検」第6版',
  jges: '日本消化器内視鏡学会「消化器内視鏡の洗浄消毒標準化にむけたガイドライン」第2版',
  dialysisInfection:
    '日本透析医会「透析施設における標準的な透析操作と感染予防に関するガイドライン」六訂版',
  jsdt: '日本透析医学会「2016年版 透析液水質基準」',
  jrc: '日本蘇生協議会「JRC蘇生ガイドライン2020」一次救命処置',
  jrsPulse: '日本呼吸器学会「Q&A パルスオキシメータハンドブック」',
  jsmiSterile: '日本医療機器学会「医療現場における滅菌保証のガイドライン2021」',
  cdcGlucose: '米国CDC「血糖測定とインスリン投与時の感染対策」',
  cdcDisinfection: '米国CDC「医療施設の消毒と滅菌に関する勧告」'
} as const satisfies Record<keyof typeof CLINICAL_LINKS, MessageKey>
