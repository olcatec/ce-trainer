# 心カテマスター: カテーテルの形と大動脈の中の走行(調査)

状態: 調査の報告(2026-12-11)。**出典のある事実・調査側の推定・出典が取れなかった点が混ざっている**ので、区別の印(下)を見て使う。
臨床の監修の前。シミュレータに入れる値は、調整の画面で実際の造影と見比べて合わせる。

- **オーナー決定(2026-12-11)**: 基本のカテーテルは JL(Judkins Left)・JR(Judkins Right)・IL(Ikari Left)。
  大腿動脈からと腕(橈骨・上腕)からの両方を扱う。造影剤の一部がカスプ(バルサルバ洞)へ広がるのも描く。
- 調べ方: 5 つの観点(大腿からの診断用・腕から・バックアップ型のガイディング・大動脈基部の寸法と見え方・カスプへの逆流)を
  別々に Web で調べ、1 つにまとめた。出版社のサイトに断られて本文を開けなかった論文が多い(抄録か検索の要約だけ)。
- 区別の印: リンクつきの文 = 出典のある事実・「検索要約のみ」= 本文を開けず要約だけで確かめた値(要確認)・
  【推定】= 調査側の計算や導出・【未確認】= 出典なし。
- 患者の画像は使っていない。形の寸法は、特許の記述とメーカーの公開資料の範囲。1 社の製品の形をそのまま写さない(AGENTS.md)。

## カテーテルは対側の壁を支えに入口部へ届く

冠動脈造影のカテーテルは、上行大動脈の中で入口部の反対側(対側)の壁にもたれ、そこを支点にして先端を入口部に保つ。大腿動脈からは下行大動脈を上がり、弓部の外回りを越えて上行大動脈を降りるので、JL は第 2 カーブの頂点が入口部よりかなり高い位置で対側の壁に 1 点で当たり、押すだけで左主幹部に入る。JR は対側の壁に支えを持たず、弁の上まで下ろしてから時計回りに 90〜180° 回しつつ 2〜4 cm 引いて右冠動脈に落とす。右腕(右橈骨・上腕)からは弓部を通らず腕頭動脈からほぼ真下に降りるため、JL は壁への角度を失って半サイズ小さい JL 3.5 が合い、先端は左主幹部の天井を向きやすい。IL はこの経路に合わせて JL を 3 か所直した形で、対側の壁に長く沿い、押すだけで左に入る。左橈骨は弓部を越えるので大腿と同じ形・サイズが使えるが、弓部の内回りを通る。位置の数値は CT の実測がそろっており、**入口部は弁輪から左 14.4 mm・右 17.2 mm 上、互いに約 123° 離れ、基部は 1 拍ごとに約 1 cm 心尖側へ動く**。カスプへの逆流は「十分に造影できた証拠」として教科書が求める所見だが、量・時相・残る時間の実測は見つからず、本報告の逆流モデル(注入速度がその瞬間の冠血流を上回る分が、主に収縮期に、入口部のある洞だけへ出て、1〜3 拍で消える)は調査側の推定である。カテーテルの寸法が数値で公表されているのは特許に書かれた JL と Voda 型だけで、IL・Tiger・SPB の寸法と、投影ごとの透視での見え方を言葉で書いた出典は取れなかった。

この報告は、3D モデルから造影の動画を作る「心カテマスター」に、形・接続・逆流の 3 つを実際に近づけるための材料をまとめたものである。読み分けの決まりを先に置く。**リンクの付いた文は出典のある事実**である。リンクに「検索要約のみ」と添えたものは、ページの本文を開けず検索結果の要約だけで確かめた値で、公開の前に原典の確認が要る。**【推定】は調査側の計算・幾何からの導出・実装の提案**で、出典の記述ではない。**【未確認】は出典が取れなかった点**で、最後の節に一覧にした。座標は x = 患者の左、y = 前、z = 頭側で、画面の左右は透視画像の左右を指す。

## 入口部は弁輪から 14〜17 mm 上にあり、互いに 123° 離れている

シミュレータの土台は大動脈基部の寸法と入口部の位置で、ここは CT の実測がそろっている。弁膜症のない成人 50 人の CT では、男性と女性で洞の直径が約 38 mm と 32〜33 mm、洞の高さが約 21〜22 mm と 20 mm、ST 接合部(STJ)が 31.4 mm と 28.0 mm、上行大動脈が 35.2 mm と 33.1 mm だった([Nieznańska 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7018779))。入口部の高さは 169 人の CT で**左 14.4 ± 2.9 mm、右 17.2 ± 3.3 mm**(弁輪から)で、右が 2〜3 mm 高い([Tops 2008](https://pubmed.ncbi.nlm.nih.gov/19356444/))。日本人の心臓手術の患者 400 人の CT では STJ が弁輪(basal ring)から 18.7 ± 2.0 mm と低く、入口部は左の 93.5%・右の 90.5% が STJ より下にあり、STJ からの距離は左 5.4 ± 3.7 mm、右 4.1 ± 3.4 mm だった([Tatsuishi 2015](https://www.jstage.jst.go.jp/article/circj/79/10/79_CJ-15-0415/_html/-char/en))。【推定】この 2 つの平均の差から、日本人の入口部の高さは左 約 13.3 mm、右 約 14.6 mm と見積もれる(報告された値ではなく平均どうしの引き算)。同じ論文の洞の直径 25.5 mm はほかの CT 研究の 32〜38 mm より大幅に小さく、測り方が違うと考えられるので、日本人の洞の直径としては使わないほうがよい【推定】。

| 項目                       | 男性                               | 女性                       | 出典                                                                |
| -------------------------- | ---------------------------------- | -------------------------- | ------------------------------------------------------------------- |
| 弁輪の長径 / 短径          | 29.3 ± 2.7 / 23.0 ± 1.9 mm         | 25.1 ± 1.9 / 19.8 ± 1.9 mm | [Nieznańska 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7018779) |
| バルサルバ洞の直径         | 約 38 mm                           | 約 32〜33 mm               | 同上                                                                |
| 洞の高さ(左 / 右)          | 20.9 / 22.3 mm                     | 20.2 / 19.8 mm             | 同上                                                                |
| STJ の径                   | 31.4 ± 3.1 mm                      | 28.0 ± 2.6 mm              | 同上                                                                |
| 上行大動脈の径             | 35.2 ± 3.8 mm                      | 33.1 ± 2.7 mm              | 同上                                                                |
| 基部の容積(弁輪〜STJ)      | 25.4 ± 5.3 cm³                     | 15.9 ± 4.0 cm³             | 同上                                                                |
| 入口部の高さ(男女込み)     | 左 14.4 ± 2.9 mm、右 17.2 ± 3.3 mm | 同左                       | [Tops 2008](https://pubmed.ncbi.nlm.nih.gov/19356444/)              |
| 入口部の間の角度(男女込み) | 122.9 ± 13.1°                      | 同左                       | [Almuwaqqat 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3578623) |

円周の方向も数値がある。大動脈の中心から見た左右の入口部の間の角度は**平均 122.9°(SD 13.1°)**である([Almuwaqqat 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3578623))。入口部は洞のほぼ中央にあり、洞の中心からのずれは左 2.3 ± 2.5 mm、右 4.1 ± 3.1 mm で、右のほうがばらつく。同じコホートの 20.5% に小さな副入口部(独立した円錐枝など)があった([Tatsuishi 2015](https://www.jstage.jst.go.jp/article/circj/79/10/79_CJ-15-0415/_html/-char/en))。入口部を真正面から見る角度は CT で左が RAO 29°/CAU 50°、右が RAO 18°/CRA 5°([Targoński 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8747821/))、入口部と近位部を真横から見る角度は左が LAO 23 ± 21°/CRA 25 ± 23°、右が LAO 36 ± 37°/CRA 36 ± 51° で、右は個人差が大きい([Hell 2021](https://doi.org/10.1016/j.jcct.2020.12.002))。【推定】真正面の角度を方向ベクトルに直すと、左の入口部の外向きは約 (+0.31, −0.56, +0.77) で「左・後ろ・やや上」、右は約 (−0.31, +0.95, +0.09) で「ほぼ真前・わずかに右・ほぼ水平」になる。この 2 本のなす角は約 124° で、上の 123° と合う。カテーテルの先が同軸になるために向くべき方向の第一近似として使える。

基部の傾きは、弁輪に垂直な投影の実測から導ける。大動脈弁狭窄の 40 人で、弁輪を真横から見る角度は LAO 39 ± 8° のとき CRA 25 ± 7°、RAO 25 ± 5° のとき CAU 21 ± 9°(CT では 29 ± 10°)だった([Kurra 2010](https://pubmed.ncbi.nlm.nih.gov/20129578/))。この「垂直の線」は患者ごとに 70° 以上ずれる([Samim 2013](https://pubmed.ncbi.nlm.nih.gov/23489538/))。【推定】2 つの平均の投影方向の外積から、基部の軸(左室から大動脈へ)は約 (−0.65, +0.09, +0.76)、つまり鉛直から約 41° 右へ傾き、わずかに前を向く。高齢の弁狭窄の患者の値なので、若い正常の基部はもう少し立っている(30〜35° 程度)と考えるが、これには出典がない。

### 基部は 1 拍で約 1 cm 動き、弓部は 3 mm しか動かない

拍動の実測はシミュレータの動きを決める。正常 73 人のシネ MRI で、**弁輪は拡張末期から収縮末期に長軸方向へ 11.6 ± 2.9 mm(範囲 3〜19 mm)動き**、20 歳以下で 14.6 mm、61〜80 歳で 9.6 mm と年齢で減る。一方、弓部の動きは 2.9 ± 0.4 mm にとどまる([Plonek 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6069890))。別の 40 人では基部の下向きの動きは 0〜14 mm で、左室の収縮が悪いと小さく、大動脈弁逆流があると大きい([Beller 2004](https://pubmed.ncbi.nlm.nih.gov/14970113/))。【推定】したがって、入口部にかかったカテーテルは先端が 1 拍ごとに約 1 cm 上下し、弓部のシャフトはほぼ止まったままなので、上行大動脈の中のカーブが 1 拍ごとに開いたり閉じたりする。動く向きは基部の軸の逆(下・左・やや前)とする。上行大動脈の断面積は高齢者で 1 拍に約 8%(基部の長軸方向の動きを補正すると 13〜14%)変わるので([Bell 2014、検索要約のみ](https://pmc.ncbi.nlm.nih.gov/articles/PMC4338743))、径に直すと 4〜7%、33 mm の大動脈で 1.2〜2.3 mm の拍動になる【推定】。呼吸では、左主幹部の動きは右横隔膜の動きの平均 0.6 倍(個人差 0.17〜0.93)と報告されており([検索要約のみ](https://pmc.ncbi.nlm.nih.gov/articles/PMC2396325))、【推定】安静の吸気で基部と先端が 7〜9 mm 下がると置ける。透視でカテーテルの先端そのものの振れ幅を測った報告は見つからなかった【未確認】。

### 腕からの入り口は弓部の分枝の位置で決まる

アプローチの違いは、カテーテルが大動脈に入る場所の違いである。CT 92 人の計測で、腕頭動脈から左総頸動脈の起始までは 12.6〜13.8 mm、左総頸動脈から左鎖骨下動脈までは 17.7〜19.6 mm、腕頭動脈は水平面に対して冠状面・矢状面とも約 85〜88° でほぼ垂直に立ち、弓部の接線に対しては 49〜65° で分かれる。著者は「標準の弓部は存在しないようだ」と結んでいる([Demertzis 2010](https://pmc.ncbi.nlm.nih.gov/articles/PMC3035863))。STJ から腕頭動脈の起始までの上行大動脈の中心線の長さは健常で 71 mm([Krüger 2016、検索要約のみ](https://academic.oup.com/ejcts/article-pdf/50/2/241/8038914/ezw025.pdf))、弓部の中心線の曲率半径は 30.0 ± 8.1 mm([検索要約のみ](https://pmc.ncbi.nlm.nih.gov/articles/PMC7984392/table/jmri27431-tbl-0003))である。径は上行 30.9 mm、弓部の近位 27.7 mm、遠位 26.1 mm と先へ行くほど細くなり([Hager 2002、検索要約のみ](https://katalog.lib.cas.cz/KNAV/EdsRecord/edsair,edsair.doi.dedup.....5fe230ba286c60b05b938d9659639d39))、曲率半径 20 mm 未満は急な弓部として扱われる([検索要約のみ](https://pmc.ncbi.nlm.nih.gov/articles/PMC8921448))。右鎖骨下動脈が腕頭動脈につながる角度と、吸気でのその変化は数値が見つからなかった【未確認】。

## 大腿動脈からは弓部の外回りを越え、JL は高い位置の 1 点で壁にもたれる

大腿動脈からのカテーテルは、J 型のガイドワイヤーを先に出したまま逆行性に進め、バルサルバ洞のすぐ上でワイヤーを抜く([Thoracic Key, Native Coronary Angiography](https://thoracickey.com/native-coronary-angiography/))。下行大動脈は第 4 胸椎の高さで脊椎の左に始まり、下へ行くほど正中に寄る([Radiopaedia、検索要約のみ](https://radiopaedia.org/articles/17825))。弓部では、LAO 35° の透視で大腿からのカテーテルが大弯(外回り)に沿って動くことが症例の比較で示されている([Sohal 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9984880/))。診断用は長さ 100 cm が標準で、外径は 5 Fr が 1.70 mm、6 Fr が 2.00 mm([Terumo Optitorque](https://terumois.com/products/catheters/optitorque.html))、内径は 4 Fr 1.07 mm、5 Fr 1.17 mm、6 Fr 1.37 mm である([Merit Performa](https://cloud.merit.com/catalog/Brochures/403369002.pdf))。フレンチは外径の単位で 1 Fr = 1/3 mm なので、4 Fr は 1.33 mm に当たる([Radiopaedia、検索要約のみ](https://radiopaedia.org/articles/french-gauge?lang=us))。

### JL: 番号は「腕」の長さで、押すだけで左主幹部に入る

JL の番号は、第 1 カーブ(先端側)と第 2 カーブの間のまっすぐな部分(腕)の長さを cm で表す([Thoracic Key, Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/))。寸法を数値で書いた出典は Voda の特許の従来技術の説明だけで、典型的な Judkins 左は**第 1 カーブ 90°、先端のまっすぐな部分 約 1 cm、腕 約 4 cm、第 2 カーブ 約 180°(半径 約 1 cm)**とされる([US5445625A](https://patents.google.com/patent/US5445625A/en))。教育用スライドは第 1 カーブ 90°・第 2 カーブ 180°・第 3 カーブ 35° としている([スライド](https://www.slideshare.net/kefelegnTadesse/guiding-catheter-in-coronary-intervention))。診断用の先端は 5 Fr に細くなっているものが多い([Johnson Francis](https://johnsonfrancis.org/professional/?p=938))。メーカーのカタログは形の名前とサイズだけで、半径や区間の長さは載せていない【未確認】。

大動脈の中では、第 2 カーブが対側の壁にもたれ、短い先端が左主幹部に落ちる。操作は「前に押すだけ」で足りることが多い([WikiDoc](https://wikidoc.org/index.php/Coronary_angiography_left_coronary_artery))。特許の記述では、壁への当たりは第 2 カーブの頂点の事実上 1 点で、その位置は**左主幹部の入口部より「かなり上」**にあり、腕は上行大動脈の径より長いので入口部と対側の壁の間に突っ張る([US5445625A](https://patents.google.com/patent/US5445625A/en))。この 1 点が蝶番になるため、押し返されると先端が抜けやすく、また第 1 カーブが 90° に固定されているので先端は左主幹部と同軸になりにくく、壁を向くことが多いと同じ特許は指摘する。【推定】入口部は基部の左後ろにあるので、当たる壁は右・前外側である。「後壁に当たる」と書いた出典は見つからなかった。大動脈の中では 180° の第 2 カーブが壁で開かれるので、包装の中の形と留置した形は違う。腕は高い当たり点から入口部へ斜めに下り、腕が大動脈の幅に対して短いほど腕が立って先端が上を向く。これが下の「短いと上、長いと下」の幾何の理由である。

サイズは大動脈の幅で選ぶ。JL 4 が標準で、身長 5 フィート 4 インチ(約 163 cm)未満は JL 3.5、6 フィート 2 インチ(約 188 cm)超は JL 5 から始める術者がおり、拡大した大動脈では JL 5・6 が要る([Thoracic Key, Native Coronary Angiography](https://thoracickey.com/native-coronary-angiography/))。スライドは「アジア人には 3.5 cm がたいてい合う」とする([スライド](https://www.slideshare.net/kefelegnTadesse/guiding-catheter-in-coronary-intervention))。JL は大動脈を支点にするので、時計回りで先端が後ろ(回旋枝側)、反時計回りで前下行枝側へ動く([Thoracic Key, Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/))。理想のかかり方は、圧のなまりがなく、同軸で、深さ 2〜3 mm とするスライドが 1 つある([スライド](https://www.slideshare.net/slideshow/coronary-engagementpdf-258591722/258591722))。

### JR: 対側の壁に支えがなく、回しながら引いて落とす

JR は鋭い第 1 カーブと浅い第 2 カーブを持ち、番号は JL と同じく 2 つのカーブの間の長さである([Johnson Francis](https://johnsonfrancis.org/professional/?p=947))。JR の角度や半径を数値で示した出典は見つからなかった【未確認】。操作は LAO で行う。先端を左の入口部の側へ向けたまま右冠尖まで下ろし、ゆっくり引きながら時計回りに回すと右の入口部に入る。入口部はふつう弁の約 2 cm 上にある([Thoracic Key, Native Coronary Angiography](https://thoracickey.com/native-coronary-angiography/))。別の教科書は「弁まで下ろして少し引き、引きと 90〜180° の回しを同時に」とし、トルクが伝わると先端が下へ潜りやすいので引く力を保つよう書く([Thoracic Key, Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/))。スライドは弁の面から 2〜4 cm 引きながら約 180° 時計回りとする([スライド](https://www.slideshare.net/slideshow/coronary-engagementpdf-258591722/258591722))。トルクがたまると先端が突然回る(ヘリコプター)。長いシースで回しやすくなる([Thoracic Key, Native Coronary Angiography](https://thoracickey.com/native-coronary-angiography/))。

支えについて、JR は「対側の大動脈壁に接しない」([Dove Press の総説](https://www.dovepress.com/current-and-emerging-catheter-technologies-for-percutaneous-translumin-peer-reviewed-fulltext-article-RRCC))、「上行大動脈に当たり点がなく支えがきわめて弱い」([Srikanth のスライド](https://wincarsassociation.com/wp-content/uploads/2017/05/IJCD-2017_Know-your-instrument_Guide.pdf))とする出典が多い。第 2 カーブが対側の壁にもたれると書く教育ページが 1 つあり([Johnson Francis](https://johnsonfrancis.org/professional/?p=947))、ここは出典が割れている。大腿からの右冠動脈用カテーテルの主な支えは弓部である([Ikari 2009](https://europepmc.org/article/MED/19901410))。円錐枝は約 50% で独立した入口を持ち、カテーテルが入ることがある。入ったら、さらに時計回りに回して後ろを狙うか、より下を向く形(JR 5・AR 1)に替える([Thoracic Key, Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/))。【推定】支えがないので、JR の先端は右冠動脈に上から斜めに入り、わずかな動きで深く入る。円錐枝に入った絵は、先端が本来の入口部より少し前・上にあり、細い血管をカテーテルが埋めている形に描ける。

### IL を大腿から使う場合の記述は乏しい

IL は右橈骨用に作られた形で、大腿からの走行やかかり方を書いた出典は見つからなかった【未確認】。分かっているのは 2 点である。動脈の模型での測定で、IL のバックアップ力は橈骨と大腿でほぼ同じだった([Ikari 2005](https://europepmc.org/article/MED/16327043))。一方、メーカーが協賛する記事は IL を「右橈骨動脈からだけ使える」と書いており([Dhillon 2026](https://citoday.com/articles/2026-sept-oct/the-heartrail-ikari-left-catheter-streamlining-transradial-angiography-and-pci-with-a-single-catheter-technique))、食い違う。【推定】シミュレータでは、大腿からの IL は「選べるが、形の根拠は右橈骨のものを流用している」と明示するのが正直である。

### サイズが合わないと先端が上か下を向く

うまくかからないときの形は、教科書の記述がそろっている。下の表は出典のある事実だけを並べた。

| 状態                             | 形・見え方                                             | 対処                                                                       | 出典                                                                                              |
| -------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| JL の腕が大動脈に対して短い      | 先端が上を向き左主幹部の天井に当たる。注入で解離の危険 | JL 5・6 に上げる                                                           | [Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/)       |
| JL の腕が長い・大動脈が細い      | 先端が下を向く、または入口部より下にとどまる           | 小さいサイズへ(JL 4 → 3.5)                                                 | 同上、[スライド](https://www.slideshare.net/slideshow/coronary-engagementpdf-258591722/258591722) |
| JL が折れ返る                    | カテーテルが自分の上に畳まれる                         | サイズを上げる(JL 4 → 5)。拡大した大動脈ではワイヤーを弁まで入れてから抜く | 同上                                                                                              |
| JR が高すぎる                    | 試し打ちの造影剤が大動脈の凸の側をなぞる               | 回しを戻して下へ押し、やり直す                                             | [Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/)       |
| JR が円錐枝に入る                | 圧がなまる。注入で心室細動の危険                       | さらに時計回り、または下向きの形に替える                                   | 同上、[Thoracic Key](https://thoracickey.com/coronary-angiography-and-ventriculography/)          |
| 深すぎる・壁に当たる・入口部狭窄 | 圧のなまり(全体が下がる)または心室化(拡張期だけ下がる) | すぐ大動脈へ引く。なまったまま強く打たない                                 | [Thoracic Key, Grossman & Baim の章](https://thoracickey.com/coronary-angiography-4/)             |

圧のなまりと心室化は右冠動脈で左よりずっと多い([同章](https://thoracickey.com/coronary-angiography-4/))。どの深さ、どの径の比でなまるかの数値は見つからなかった【未確認】。【推定】CT の入口部の面積 18.2 mm²([検索要約のみ](https://journals.viamedica.pl/folia_morphologica/article/download/FM.a2016.0059/38648))は直径 約 4.8 mm に当たり、6 Fr(2.0 mm)は左の入口部の径の約 4 割、右(3.4〜4 mm 程度)では 5〜6 割を占める。右でなまりやすい理由はこの比で説明できる。

### 透視での見え方: かけるのは LAO、前後のずれは RAO で見る

投影についての事実は限られる。冠動脈にかけるときは起始に直交する投影、つまり LAO を使う([Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/))。LAO 30〜50° が通常である([スライド](https://www.slideshare.net/slideshow/coronary-engagementpdf-258591722/258591722))。左主幹部は RAO 30° でかけると書くページが 1 つあり([WikiDoc](https://wikidoc.org/index.php/Coronary_angiography_left_coronary_artery))、食い違う。RAO では、先端が画面の右にあれば前すぎ、左にあれば後ろすぎと読める([Kindya 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9707558))。LAO ではカテーテルのシャフトと脊椎が画面の右に見える([WikiDoc](https://wikidoc.org/index.php/Coronary_angiography_technique))。LAO で無冠尖は最も後ろで最も低く、右冠尖は最も前で 2 番目に低い。カテーテルが「落ちた」ときは右冠尖か無冠尖にいる([Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/))。

【推定】ここから先は投影の幾何からの導出で、出典の記述ではない。LAO 40〜50° では弓部が開いて逆 U 字(杖の形)になり、下行大動脈のシャフトが画面の右、上行大動脈が画面の左に来る。かかった JL は、第 2 カーブが上行大動脈の画面左の壁にもたれ、腕が横向きに見え、先端が画面の右(脊椎側)を向く。JR は回す前に先端が画面の右を向き、時計回りで先端が手前へ振れていったん点のように短くなり、画面の左へ伸び直して右冠動脈に入る。その間にカテーテルは 2〜4 cm 上がる。RAO 30° では上行と下行が重なって弓部が細く見え、JL の腕と先端は奥行き方向に縮んで見える。投影ごとの見え方を言葉で書いた出典は診断用・ガイディング用とも見つからなかったので、監修者に実際の透視像と突き合わせてもらう必要がある【未確認】。

## 右腕からは弓部を通らず、JL は半サイズ下げ、IL が壁への角度を作り直す

日本は橈骨が主流の国である。2015 年の J-PCI の解析コホートでは PCI の 73.8% が橈骨、26.2% が大腿だった([Shoji 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9391571/))。日本の看護の教材は経橈骨(TRI)・経上腕(TBI)・経大腿(TFI)の 3 つを並べて教える([看護roo!](https://www.kango-roo.com/learning/7336/))。診断だけの造影でのアプローチの内訳と、日本でどの診断用の形が多いかの資料は見つからなかった【未確認】。

### 右橈骨・上腕: 腕頭動脈が支点になり、JL は壁への角度を失う

右橈骨からのカテーテルは、橈骨動脈から上腕動脈を通り、腕頭動脈を経て上行大動脈に入る([US5916209](https://patents.google.com/patent/US5916209A/en))。最初の関門は腕頭動脈の蛇行と上行大動脈への進入で、深呼吸が助けになる([CI Today 2011](https://citoday.com/articles/2011-mar-apr/radial-catheter-selection))。模型では、右冠動脈用のカテーテルの主な支えは大腿からだと弓部、右橈骨からだと腕頭動脈だった([Ikari 2009](https://europepmc.org/article/MED/19901410))。【推定】上腕動脈からのカテーテルは胸の中では右橈骨とまったく同じ道(腋窩・鎖骨下・腕頭・上行大動脈)を通るので、大動脈の中の振る舞いは同じに扱える。遠位橈骨・尺骨からも同じである。右腕のカテーテルは腕頭動脈と大動脈の合流部で 1 回曲がり、弓部にはほとんど触れずに上行大動脈の長軸に近い向きで降りる。

この経路の違いが JL の合い方を変える。バックアップ力を決めるのはカテーテルの太さ、対側の壁に当たる角度、接する長さの 3 つで、模型では JL のバックアップ力は大腿のほうが橈骨より 60% 大きく、バックアップ型(EBU・XB)では 8% の差、IL では差がなかった([Ikari 2005](https://europepmc.org/article/MED/16327043))。同じ JL でも橈骨では対側の壁との角度 θ が小さくなる([ikaricurve.com](https://ikaricurve.com/en/about/about04.html))。そのため右橈骨では**JL を半サイズ下げる(大腿の JL 4 に対して JL 3.5)**のが決まりで、JL 3.5 のほうがよくかかるが「先端が左主幹部の天井を向くことがある」ので静かに注入する。ワイヤー越しに入れた JL の先端はまず右冠尖に入り、そっと引くと左冠尖へ移って左主幹部にかかることが多い([CI Today 2011](https://citoday.com/articles/2011-mar-apr/radial-catheter-selection))。JR のサイズは大腿と同じで時計回りでかかるが([Cohen のスライド](https://www.slideshare.net/slideshow/cohen-mg/9700053))、右橈骨では JR 5 に上げるとより安定する([CI Today 2011](https://citoday.com/articles/2011-mar-apr/radial-catheter-selection))。

右橈骨での不安定さには数値がある。1,412 件の右橈骨の造影で、撮影中に入口部から外れて半選択的な造影になった割合は、**Judkins で左 27.4%・右 26.3%、Tiger で左 34.0%・右 10.8%**だった([Langer 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5749733/))。シミュレータが「注入で外れる」場面を出す頻度の目安になる。腕からのカテーテルは呼吸で位置が変わり、右冠動脈のカテーテルは深吸気で入口部から跳ね出ることがある([Thoracic Key](https://thoracickey.com/coronary-angiography-and-ventriculography/))。

### IL: 腕頭動脈の角度に合わせた曲がりを足し、対側の壁に長く沿う

IL は JL を 3 か所直した形である。第 3 と第 4 の角の間を短く、第 1 と第 2 の角の間を長くし、腕頭動脈に合う新しい角を足した。1995 年に考案され、2002 年に市販された([Cath Lab Digest、検索要約のみ](https://www.hmpgloballearningnetwork.com/site/cathlab/articles/long-term-experience-using-ikari-guide-catheter-radial-pci))。腕頭動脈と上行大動脈の角度を織り込み、対側の大動脈壁にもたれて支えを得る形で、ふつう自然に左冠洞に入り、ワイヤーを抜きながら時に少し回すだけで左主幹部にかかる。サイズは JL と同じ読み方で、IL 4 は JL 4 に当たる([CI Today 2011](https://citoday.com/articles/2011-mar-apr/radial-catheter-selection))。日本のメーカーのページも「左冠動脈には、基本カテーテルを押すだけで入ります」と書く([Boston Scientific Japan](https://www.bostonscientific.com/jp-JP/medical-specialties/Interventional-cardiology/ct_web/pci-product/guiding/ikari.html))。サイズは 3.5・3.75・4.0・4.5 があり、基部の大きさで選ぶ([Dhillon 2026](https://citoday.com/articles/2026-sept-oct/the-heartrail-ikari-left-catheter-streamlining-transradial-angiography-and-pci-with-a-single-catheter-technique))。日本のカタログで確かめられたのは IL 3.5 と IL 4.0 である([Medtronic Japan](https://www.medtronic.com/content/dam/medtronic-wide/public/asia-pacific/japan/products/cardiac-vascular/cardiovascular/coronary-catheters/launcher-guide-catheter-6f-ordering-information-ja.pdf))。

IL の特徴は「パワーポジション」である。かかった IL を回さずに押すと、カテーテルと大動脈壁の角度が小さい角度から約 90° に変わり、左冠動脈では先端は深く進まない。右冠動脈では先端が深く入る([ikaricurve.com](https://ikaricurve.com/en/about/about05.html))。模型でのバックアップ力の順は、橈骨で「IL 4 のパワーポジション > IL 4 > バックアップ型 3.5 > JL 4 の深挿入 > JL 3.5 > JL 4」だった([Ikari 2005](https://europepmc.org/article/MED/16327043))。IL は右冠動脈にも使える。0.035 インチのワイヤーを入れると JR に似た形になり、引いて立て、右冠尖へ押し、時計回りに回し、入ったら反時計回りでたまったトルクを抜く([ikaricurve.com](https://ikaricurve.com/en/about/about07.html))。

【推定】右腕からの IL は、腕頭動脈を降りて最も手元側の角で上行大動脈に入り、内腔を斜めに渡って対側(右・外側)の壁に長い区間で沿い、そこから Judkins に似た先端のかぎが左主幹部へ戻る、と描ける。同じ経路の JL と比べて壁に接する区間が長く、先端はより水平で同軸に近い。IL と Ikari Right の区間の長さと角度は取れなかった(Ikari 2005 の本文と Terumo の資料が開けなかった)【未確認】。IL は日本では主にガイディング(6 Fr)として売られており、診断用(4〜5 Fr)の IL が日本で日常的に使われているかは確かめられなかった【未確認】。

### IL のかかった形(図から読んだこと。2026-12-11 追記)

オーナーの依頼で、IL の形を図で探した。かかった状態では大動脈の壁で形が大きく変わるので、包装の中の形より、かかった形を見た。
画像そのものはリポジトリに入れていない(出典の図を見て、形の特徴だけを文にした)。

- **JL からの 3 つの変更**: 考案者のサイトの図では、JL の「先の手前の区間を長く」「先の区間(第 1 と第 2 の角の間)を短く」し、シャフトに腕頭動脈に合う「角」を足している([ikaricurve.com、IKARI L](https://ikaricurve.com/en/about/about03.html))。EuroIntervention の論文の数値は、先端側から 0.8 cm・1.1 cm(IL 3.5。IL 4 は 1.3 cm、IL 4.5 は 1.5 cm)・1.1 cm・5.9 cm で、シャフトに曲がりが 1 つ多い([Youssef 2008](https://eurointervention.pcronline.com/article/a-single-transradial-guiding-catheter-for-right-and-left-coronary-angiography-and-intervention))。
- **左にかかった形**: 右腕からの模型の図では、JL は腕が立って先が浮き、外れやすい。IL は対側の壁に長く沿い、入口部の高さで壁から離れて、ほぼ水平に左主幹部へ入る([ikaricurve.com、IKARI L](https://ikaricurve.com/en/about/about03.html))。模型の写真で測った「腕と対側の壁の角度」は **JL・右腕 θr ≈ 37°、JL・大腿 θf ≈ 63°、IL・右腕 θi ≈ 78°** だった(写真の上で線を当てて読んだ値【推定】。[ikaricurve.com、Physics of Backup Force](https://ikaricurve.com/en/about/about04.html))。バックアップ力の棒は JL 右腕 < JL 大腿 < IL 右腕。
- **パワーポジション**: 押すと腕と壁の角度が約 90° になる。左では先は深く入らない([ikaricurve.com、Power position](https://ikaricurve.com/en/about/about05.html))。
- **右にかかった形**: 0.035 インチのワイヤーを中に入れると JR に似た形になり、時計回りに回してワイヤーを抜くと右の入口部に入る([Youssef 2008](https://eurointervention.pcronline.com/article/a-single-transradial-guiding-catheter-for-right-and-left-coronary-angiography-and-intervention))。かかった透視像(LAO)では、シャフトは上から下り、大きくなめらかな 1 つの曲がりで右冠動脈へ入る。模型の写真では、IL は対側(左後ろ)の壁にもたれ、弁には触れない。押すと先は深く入る([ikaricurve.com、IKARI L for right coronary artery](https://ikaricurve.com/en/about/about07.html))。バックアップ力は JR 4 < IR 1.5 < AL 1 < IL 3.5。
- 左右の両方に 1 本で使え、621 例でかかった割合は 98.1 %(左右とも)だった([Youssef 2008](https://eurointervention.pcronline.com/article/a-single-transradial-guiding-catheter-for-right-and-left-coronary-angiography-and-intervention))。
- メーカーの日本語のページ(ボストン・サイエンティフィック)は本文を読めたが、図の取得は断られた。取りに行き直していない。

### 左橈骨: 大腿と同じ形でよいが、弓部の内回りを通る

左橈骨は腕頭動脈を通らず、操作は大腿に近く、大腿用の形がそのまま使える([ClinicalTrials.gov NCT03292367](https://clinicaltrials.gov/study/NCT03292367))。右橈骨では JL 3.5、左橈骨では JL 4.0 が標準とされる([WikiDoc](https://wikidoc.org/index.php/PCI_equipment:_guiding_catheter_selection))。ただし走行は同じではない。LAO 35° の透視の比較で、大腿のカテーテルは弓部の大弯に沿い、左橈骨のカテーテルは**小弯(内回り)に張り付く**と報告されている。1 例の比較に基づく仮説で、著者は手技への影響は大きくないだろうとしている([Sohal 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9984880/))。左橈骨ではワイヤーが下行大動脈へ入りやすく、深吸気と反時計回りで上行大動脈へ向け直す([CI Today 2013](https://citoday.com/articles/2013-july-aug/guide-catheter-selection-for-transradial-pci))。

壁に当たる場所がアプローチで違うことは、生体の CT でも確かめられている。左冠動脈用のガイディング 88 例で、左主幹部の対側の壁の当たり点の位置(鉛直線に対する角度)は**右橈骨 −3.7°、左橈骨 −46.5°、大腿 −30.7°**(中央値)で、アプローチと入口部の位置がそれぞれ独立に効いた([Yokoi 2021](https://europepmc.org/article/MED/32537725))。抄録からは符号の向きが読み取れないので、「右橈骨だけ当たり点がはっきり違い、大腿は左橈骨に近い」という順序だけを描写に使うのが安全である【推定】。

### 腕からの経路を変える障害

右鎖骨下動脈の蛇行と短い上行大動脈は、75 歳以上、低身長、女性で上行大動脈への到達を難しくし、右の強い蛇行は左橈骨を選ぶ理由になる([ACC ハンドブック](https://www.acc.org/-/media/Non-Clinical/Files-PDFs-Excel-MS-Word-etc/Membership/Coronary-Interventions-Handbook/Chapter-2_Radial-Access.pdf))。深吸気は心臓を下げて鎖骨下動脈の蛇行を伸ばし、トルクの伝わりも戻す([CI Today 2018](https://citoday.com/articles/2018-nov-dec-supplement/overcoming-radial-access-challenges))。異所性右鎖骨下動脈は 0.6〜1.4% にあり、下行大動脈から起こるので、ワイヤーが何度も下行大動脈に入るときに疑う([Allen 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4949336/))。

【推定】腕からの透視像は次のように描ける。正面では、右腕のシャフトは画面の左上から入り、右鎖骨下動脈に沿って内側へ進み、正中のすぐ右(画面では脊椎の左)で下へ折れて上行大動脈を降りる。弓部は描かない。左腕のシャフトは画面の右上から入り、弓部の下側(内回り)を通って画面の右から左へ正中を渡り、上行大動脈を降りる。LAO では、大腿のカテーテルが杖の外側の縁を、左腕のカテーテルが内側の縁をなぞり、右腕のカテーテルは上行の縦の部分と腕頭動脈の合流部の曲がり 1 つだけを見せる。この見え方を投影ごとに書いた査読論文やメーカーの資料は見つからなかった【未確認】。

## バックアップ型は入口部の真向かいに 1.5 cm 以上の面で当たる

比較の対象として最も重要なのは、PCI で使うバックアップ型の左用ガイディングである。寸法が分かるのは Voda の特許だけで、ほかの製品(EBU・XB・CLS・BL・SPB)は名前とサイズしか公表されていない。特許の形は、先端から順に、**まっすぐな先端 約 1.5 cm、ゆるい第 1 カーブ 約 160°、まっすぐ 約 0.5 cm、第 2 カーブ 約 180°(半径 約 1 cm)、壁に当たるまっすぐな区間 1.5 cm 以上、第 3 カーブ 約 140°、シャフト**である。当たる区間の先端側の端は左主幹部の入口部の「ほぼ真向かい」の壁にあり、先端と大動脈を渡る区間が一直線の「支えの軸」を作って左主幹部と同軸になる。サイズの数字は先端から第 2 カーブの頂点までの距離で、細い大動脈に 3.5、標準に 4.0、拡大に 4.5 以上を使う([US6475195B1](https://patents.google.com/patent/US6475195B1/en))。JL が高い位置の 1 点で当たり 90° の曲がりで入口部に入るのと対照的である。

「SPB」は朝日インテックの ASAHI Hyperion の左用の形 **Super Power Backup** で、SPB 3.0・3.5・3.75・4.0 が 6・7・8 Fr にある。同じ表に PB(Power Backup)3.0・3.5・4.0 もある([朝日インテック](https://medical.asahi-intecc.com/products-coronary/asahi-hyperion.html))。SPB の図面や寸法、PB や EBU との違いを説明したメーカーの資料は見つからなかった【未確認】。日本の臨床工学技士の教育ページは、同じ「バックアップ左」の形のメーカーごとの名前を、テルモ BL、メドトロニック EBU、ボストン VL・CLS、ニプロ SS、朝日インテック SPB と並べている([cekyoblo](https://cekyoblo.com/?p=1213))。個人の教育ページなので権威は低いが、国内での呼び名の対応として使える。【推定】SPB を EBU と違う形に描く根拠はなく、Voda 型の共通の形で描いてよい。ただし各社の形が特許の寸法と同じである保証はない。

サイズは JL より半サイズ小さく読む。Cordis は XB 3.5 が JL 4 に当たると書く([Cordis のカタログ(写し)](https://storage.mtender.gov.md/get/6abaa8ab-9eb4-4bb1-87e4-3665fcca1abd-1732023525253))。右橈骨ではさらに約 0.5 小さい形(EBU 3.5 など)を使い、左橈骨では大腿と同じでよい([EuroIntervention](https://eurointervention.pcronline.com/article/tools-and-techniques-choice-and-use-of-guiding-catheters))。橈骨では入口部の下から反時計回りでかける([CI Today 2013](https://citoday.com/articles/2013-july-aug/guide-catheter-selection-for-transradial-pci))。先端の向きは、小さい形が上(前下行枝)、大きい形が下(回旋枝)を向く([WikiDoc](https://wikidoc.org/index.php/PCI_equipment:_guiding_catheter_selection))。日本の教育ページは Voda 型が回旋枝を向きやすいと書く([心カテブートキャンプ](https://med-infom.com/?p=3427))。深く入れた EBU 4.5 は、CT で大動脈の中をらせん状にねじれ、長い区間で壁に付いていた([Yokoi 2019](https://www.jstage.jst.go.jp/article/circj/83/8/83_CJ-18-1338/_html/-char/en))。ガイディングは診断用より太く描く。ASAHI Hyperion の内径 / 外径は 6 Fr が 1.80 / 2.09 mm、7 Fr が 2.05 / 2.40 mm、8 Fr が 2.28 / 2.70 mm である([Yamane のスライド](https://www.slideshare.net/EuroCTO/masahisa-yamane-recognizing-the-importance-of-guiding-catheters-for-successful-pci))。

Ikari の理論は、この差を 1 つの式にまとめる。デバイスを押す力 F のうち F·cosθ がカテーテルを対側の壁に沿って滑らせる成分で、これが静止摩擦 λ 以下なら保たれる。つまり **Fmax = λ / cosθ** で、θ(カテーテルと対側の壁の角度)が 90° に近いほど、太いほど、接する面が長いほど強い([Srikanth のスライド](https://wincarsassociation.com/wp-content/uploads/2017/05/IJCD-2017_Know-your-instrument_Guide.pdf)、[ikaricurve.com](https://ikaricurve.com/en/about/about04.html))。式の形は二次資料からで、原著の本文は開けなかった。

| 形                                        | 形の要点                                                | 大動脈の中での支え                                        | 入口部へのかかり方                                                                                    | 出典                                                                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| バックアップ型(EBU・XB・VL・CLS・BL・SPB) | 長い先端、ゆるい第 1 カーブ、180° の第 2 カーブ         | 入口部の真向かいの壁に 1.5 cm 以上の面で当たる            | 先端が左主幹部とほぼ一直線。長い先端は解離に注意                                                      | [US6475195B1](https://patents.google.com/patent/US6475195B1/en)、[SCAI](https://www.scai.org/quality-improvement-tools/qi-tips/maximizing-guide-catheter-support-percutaneous-coronary) |
| Amplatz Left(AL 1・2・3)                  | 「あひる」の形。番号が大きいほど第 2 カーブが大きい     | 第 2 カーブが冠尖(と後壁)に座る。どの冠尖かは出典で割れる | 入口部の下から上がり、先端は上を向く。引くと深く入り、押すと外れる                                    | [Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/)                                                                                             |
| Amplatz Right(AR 1・2)                    | 第 2 カーブが小さい                                     | 冠尖にも後壁にも座らない                                  | JR のように扱う。JR 4 より下を向く                                                                    | 同上                                                                                                                                                                                    |
| Tiger(TIG 4.0)                            | 右橈骨用の左右共用。側孔 1 つ、5・6 Fr                  | まず右冠尖に落ちることが多い                              | 左は引いて左冠尖へ移し、Amplatz のように上げてから少し引く。右は時計回りで引く。左で外れやすい(34.0%) | [CI Today 2011](https://citoday.com/articles/2011-mar-apr/radial-catheter-selection)、[Langer 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5749733/)                                  |
| Jacky 3.5・Sarah 4.0                      | 側孔 2 つ、Amplatz 型の先端                             | 冠尖の底にループで座る【推定】                            | 下から入口部へ上がる【推定】                                                                          | [Terumo](https://terumois.com/products/catheters/optitorque.html)、[Cohen のスライド](https://www.slideshare.net/slideshow/cohen-mg/9700053)                                            |
| Kimny                                     | 第 1 カーブ 45°、第 2 カーブ 90°                        | 対側の大動脈壁                                            | 左は下から、右は水平か上から                                                                          | [CI Today 2013](https://citoday.com/articles/2013-july-aug/guide-catheter-selection-for-transradial-pci)                                                                                |
| マルチパーパス(Sones の流れ)              | ほぼまっすぐで先端に 1 つの曲がり(A 120°、B ゆるい 90°) | 形は冠尖に押し当てて作る                                  | 左は冠尖の壁を滑り上がらせて反時計回り。左室へ落ちやすい                                              | [Kindya 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9707558/)、[スライド](https://www.slideshare.net/slideshow/diagnostic-catheters-for-coronary-angiography/88990380)               |
| 3DRC・ノートルク右                        | 「あらかじめ回してある JR 4」                           | JR と同じ                                                 | 弁まで下ろし、回さずに引く                                                                            | [Hanna ch. 35](https://thoracickey.com/cardiac-catheterization-techniques-tips-and-tricks/)、[Thoracic Key](https://thoracickey.com/native-coronary-angiography/)                       |

右冠動脈のバックアップ型に「SPB-R」は存在せず、朝日インテックの右用は RCA Backup(RB 0.75・1.0)である([朝日インテック](https://medical.asahi-intecc.com/products-coronary/asahi-hyperion.html))。Tiger の「めったに同軸にならず、先端が上を向く」という教育スライドの記述は、Tiger のことか Jacky のことかがスライドを開けず確定できなかった【未確認】。【推定】描き分けは 2 系統で足りる。冠尖の底にループで座り先端が下から上がる形(Amplatz・Tiger・Jacky・マルチパーパス)と、対側の壁から吊られて冠尖の底に触れない Judkins 型である。

## 逆流は注入が冠血流を上回る分だけ、主に収縮期に同じ洞へ出る

### 少しの逆流は「十分に打てた証拠」で、洞が埋まるのは打ちすぎ

手技の教科書は逆流を求めている。注入では「大動脈へ造影剤が十分に戻ること」を確かめ、その目的は入口部の病変の有無を見ることである([Thoracic Key](https://thoracickey.com/coronary-angiography-and-ventriculography/))。撮影の手順は「冠動脈を完全に造影し、大動脈への逆流を確かめる。やさしく始めて打ちながら力を上げる」と書く([Thoracic Key (7)](https://thoracickey.com/coronary-angiography-7/))。逆流がないことにも意味がある。Grossman & Baim の章は「逆流がないのは、カテーテルの先端が入口部の流入を強く妨げているか塞いでいることを示す」とし、そのときはそっと打つことを求める([Thoracic Key (4)](https://thoracickey.com/coronary-angiography-4/))。幅の広い逆流と圧のなまりがないことは左主幹部の入口部狭窄を否定する材料になり、細い噴流の逆流は入口部の病変を疑わせる([Thoracic Key](https://thoracickey.com/coronary-angiography-and-cardiac-ventriculography/))。

一方で、多すぎる逆流は無駄とされる。造影の質の分類は洞への逆流を等級に入れ、「逆流がないかごくわずか」を最良、「2 つ以上の洞がカテーテルと同じ濃さで完全に埋まる」を最悪とする([Généreux 2017、検索要約のみ](https://www.hmpgloballearningnetwork.com/site/jic/articles/classification-assessing-quality-diagnostic-coronary-angiography))。注入の一部を逃がして造影剤を減らす装置は、画質を落とさずに 1 手技あたり平均 38.9% を減らした([Bruno 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6525317))。別の試験群では 17〜41% である([NICE、検索要約のみ](https://www.nice.org.uk/guidance/htg594/chapter/3-Evidence))。【推定】2 つの見方は両立する。目標は「小さいが確かな逆流」で、シミュレータの理想の注入は、冠動脈が 2〜3 拍のあいだ均一に濃く、1 拍ごとに小さな一吹きが入口部と洞の底をなぞって次の拍までに消える形である。日常の注入のおよそ 2〜4 割が大動脈へ戻っているという上限の目安も、装置の数字から得られる。

### どれだけ: 注入速度と冠血流の差で決まる

注入の実測は 1 つある。6〜8 Fr の手押しで良い画像が得られた注入は、**左が 7.1 mL を 3.6 秒(2.1 mL/s)、右が 4.8 mL を 3.0 秒(1.7 mL/s)**で、カテーテルが太いほど量が増え時間が短くなった([Dodge 1998](https://pubmed.ncbi.nlm.nih.gov/9600520/))。教科書は手押しを 2〜4 mL/s、右 2〜6 mL、左 7〜10 mL とし、インジェクタの設定を右 6 mL・3 mL/s、左 10 mL・4 mL/s、上限 450 psi とする([Thoracic Key](https://thoracickey.com/coronary-angiography-and-ventriculography/))。試し打ちは 1〜2 mL である([Thoracic Key (7)](https://thoracickey.com/coronary-angiography-7/))。受け取る側の冠血流は、狭窄のない 88 本の連続熱希釈で 1 本あたり安静時 71 ± 27 mL/分、充血時 194 ± 78 mL/分だった([Gallinoro 2021](https://eurointervention.pcronline.com/article/thermodilution-derived-volumetric-resting-coronary-blood-flow-measurement-in-humans))。拡張期と収縮期の流速の比は 482 本の測定で左 1.85 ± 0.70、右 1.53 ± 0.34 で、収縮期が優位な血管は 2.7% しかなかった([Seligman、IDEAL 研究](https://eurointervention.pcronline.com/article/phasic-flow-patterns-of-right-versus-left-coronary-arteries-in-patients-undergoing-clinical-physiological-assessment))。

【推定】ここからの逆流の量は調査側のモデルで、逆流を直接測った研究は見つかっていない。ある瞬間の逆流 = 注入速度 − その瞬間に入口部が受け取る流量(0 未満にはならない)と置く。左主幹部の平均を 2.4 mL/s(収縮期 1.5、拡張期 2.8)、優位な右冠動脈を 1.2 mL/s(収縮期 0.9、拡張期 1.4)とし、心拍 70/分、収縮期 0.3 秒、拡張期 0.55 秒、先端は同軸で入口部を塞がないとすると、下の表になる。3〜4 mL/s での 2〜4 割という割合は、上の装置の 17〜41% と合う。手押しは約 1 秒かけて立ち上がるので、最初の拍は逆流なし、2〜3 拍めに一吹き、というふつうの見え方になる。

| 冠動脈   | 注入速度                   | 収縮期の余り | 拡張期の余り | 1 拍の逆流 | 注入量に占める割合 |
| -------- | -------------------------- | ------------ | ------------ | ---------- | ------------------ |
| 左       | 2.1 mL/s(手押しの実測平均) | 0.6 mL/s     | 0            | 約 0.2 mL  | 約 10%             |
| 左       | 3 mL/s                     | 1.5 mL/s     | 0.2 mL/s     | 約 0.55 mL | 約 20%             |
| 左       | 4 mL/s(インジェクタの設定) | 2.5 mL/s     | 1.2 mL/s     | 約 1.4 mL  | 約 40%             |
| 右(優位) | 1.7 mL/s(手押しの実測平均) | 0.8 mL/s     | 0.3 mL/s     | 約 0.4 mL  | 約 30%             |
| 右(優位) | 3 mL/s(インジェクタの設定) | 2.1 mL/s     | 1.6 mL/s     | 約 1.5 mL  | 約 60%             |

【推定】受け皿の大きさも見積もりである。基部の容積は 15〜25 mL で、弁が閉じているとき 1 枚の弁尖の上のポケットは男性で 5〜8 mL、小柄な女性で 3〜5 mL、そのうち入口部より下の「カップ」は約半分の 2〜4 mL になる。1 拍 0.2〜0.5 mL の逆流はカップの 1 割から 4 分の 1(底と外壁に沿う薄い三日月)、1〜1.5 mL は 1 拍でカップの約半分を埋め、2 拍で基部へあふれる。洞 1 つの容積の実測は見つからず、基部の容積も出典で 2 倍近く違う【未確認】。カテーテルの太さは、同じ手の力なら内径の 4 乗に比例して効き、5 Fr は 6 Fr の約 55%、4 Fr は 35〜40% の流量になる。

### いつ: 収縮期に多く出て、拡張期に輪郭が残る

逆流の時相を言葉で書いた出典は見つからなかった【未確認】。【推定】流量のデータからの帰結は次のとおりである。冠動脈の受け取りは左右とも収縮期に減るので、一定の注入では余りは収縮期に最も多い。左は拍動が強く(比 1.85)、注入速度が平均流量に近ければ収縮期にはっきりした一吹きが出て拡張期にはほとんど出ない。右は流れが均一に近く(比 1.53)、ふつうの注入速度が両方の時相で流量を上回るので、逆流はほぼ連続で収縮期にやや増える。見え方には作られる時相と流される時相の 2 つが効く。収縮期は弁が開いていて駆出の流れが基部を掃くので、一吹きはすぐ上へ引き伸ばされて薄まる。拡張期は弁が閉じて基部が袋になるので、遅い収縮期や拡張期に戻った造影剤はとどまり、次の駆出までカスプの輪郭を描く。最も濃くはっきりしたカスプの輪郭は拡張期に、大動脈を上へ流れる筋は収縮期に見える。模擬循環の実験が「収縮期に基部へ打った造影剤の大半は駆出で基部から運び去られる」と述べていることは、この見方を支える([Miyazaki 2017](https://eurointervention.pcronline.com/article/a-novel-synchronised-diastolic-injection-method-to-reduce-contrast-volume-during-aortography-for-aortic-regurgitation-assessment-in-vitro-experiment-of-a-transcatheter-heart-valve-model))。

### どこへ、どのくらい残るか: 同じ洞に溜まり 1〜3 拍で消える

洞の洗い出しの仕組みは実験で示されている。駆出の噴流と弁尖の動きによる洞の形の変化が主な原動力で、大きい基部ほど洗い出しが悪い([Bern の計算研究、検索要約のみ](https://boris.unibe.ch/198997/1/1-s2.0-S0010482524009132-main.pdf))。冠血流は洞の渦を奥へ引き込み、冠動脈のある洞では無冠洞に見られない洗い出しの増加が起こる([Moore & Dasi 2015、検索要約のみ](https://pmc.ncbi.nlm.nih.gov/articles/PMC4838673))。経カテーテル弁の台上の試験では洞の中の滞留が 0.7〜約 2 拍だった([Hatoum、検索要約のみ](https://pmc.ncbi.nlm.nih.gov/articles/PMC6407635))。冠動脈造影のあとに洞の造影剤が何フレーム残るかを測った報告は見つからなかった【未確認】。

【推定】実装の案として、洞をよく混ざった袋と見なし、1 拍ごとに中身の 60〜75% を失う(残りは冠動脈のある洞で 0.25〜0.4、無冠洞で 0.4〜0.5、拡大した基部や低い 1 回拍出量で 0.5〜0.7)と置く。これで中くらいの溜まりは注入を止めて 1 拍ははっきり見え、2 拍めに薄く、3 拍めに消える。洞全体への造影(カスプショット)は 3〜4 拍で消える。成人の検査室のシネは 15 フレーム/秒が最も多いので([Thoracic Key](https://thoracickey.com/coronary-angiography-and-ventriculography/))、70/分では 1 拍が約 13 フレーム(収縮期 4〜5、拡張期 8)になる。洞を出た造影剤は STJ の縁に沿って引き出され、その洞の側の上行大動脈の壁を細く薄れる筋として上がり、上行大動脈の中ほどより先では見えなくなる。冠動脈の中の通過は、前下行枝の末梢の目印まで 36 ± 3 フレーム、右冠動脈で 20 ± 3 フレーム(30 フレーム/秒)という実測がある([Thoracic Key](https://thoracickey.com/angiographic-data-2/))。洞が 1〜3 拍で空になるのに冠動脈に造影剤が残り続けるなら、流れが遅いかカテーテルが塞いでいる、という教え方に使える。

溜まる場所と形も、出典があるのは使い方だけである。入口部の病変を疑うときは正面か浅い RAO で洞へ 1〜2 mL の「カスプ」造影をして素早く引く([Thoracic Key](https://thoracickey.com/angiographic-data-2/))。見つからない右冠動脈は右洞への非選択的な注入で高い前方の起始が分かる([Thoracic Key (4)](https://thoracickey.com/coronary-angiography-4/))。【推定】かかったカテーテルからの逆流は、その入口部のある洞だけに入る。弁尖と交連が 3 つの袋を分けているからで、無冠洞は交連を越えるあふれか非選択的な注入でしか埋まらない。2〜3 つの洞が埋まるのは、逆流が多いか先端が外れているときである。溜まりは先端より下、大動脈壁と閉じた弁尖の間にでき、下の縁は弁尖でくっきりと下に凸(カップ・三日月)、上の縁は入口部か STJ の高さでぼやけて毎フレーム変わる。洞を通る X 線の厚みは 10〜15 mm で冠動脈の 3〜4 mm より厚いので、25〜30% に薄まった造影剤でも冠動脈と同じ濃さに見える。LAO 30〜50° では、左洞は基部の画面右の膨らみ、右洞は画面左(前)の膨らみとして横から見え、左の注入では先端の下・やや基部寄りに、右の注入では画面左の先端の下に溜まる。右は入口部が底から高いのでカップが深く見える。RAO 30° ではビームが右の入口部の向きにほぼ沿うので、右の溜まりは先端に重なる丸い塊になり入口部は隠れる。左洞と右洞は基部の影の前半分で重なる。投影ごとの逆流の見え方を書いた図譜や本文は見つからず、実際の造影像での確認が要る【未確認】。

### カテーテルの位置と血流で逆流は大きく変わる

事実として言えるのは次の範囲である。深く入った、または塞いだ先端では逆流がなく、造影剤が血管の近位から中間部にとどまる([Thoracic Key (4)](https://thoracickey.com/coronary-angiography-4/))。注入中にカテーテルが外れる原因は、注入の力に対する支えの不足と、患者の深呼吸(とくに橈骨)で、注入の圧をゆっくり上げて防ぐ([Thoracic Key (7)](https://thoracickey.com/coronary-angiography-7/))。円錐枝に入ると圧がなまり、注入は心室細動を起こしうる([Thoracic Key](https://thoracickey.com/coronary-angiography-and-ventriculography/))。細いカテーテル(とくに 4 Fr)、側孔つき、弱い注入、高い冠血流(重い大動脈弁狭窄など)は不完全な造影の原因になる([Thoracic Key (7)](https://thoracickey.com/coronary-angiography-7/))。側孔 2 つの 4 Fr カテーテルは先端の噴流の圧を下げ、注入中に入口部から外れるのを減らした([Ootomo 2002](https://pubmed.ncbi.nlm.nih.gov/12082190/))。

【推定】下の表は、上の事実を足場にした定性的な実装ルールで、どの状況にも逆流を数えた出典はない。

| 状況                                             | 洞への逆流                                             | 冠動脈                                         | 圧波形                               | 注入のあと                                           |
| ------------------------------------------------ | ------------------------------------------------------ | ---------------------------------------------- | ------------------------------------ | ---------------------------------------------------- |
| 同軸、先端が入口部の中 2〜4 mm、速度が適切       | 収縮期ごとに小さな一吹き。1 つの洞。次の拍までに消える | 末梢まで濃く均一                               | 大動脈圧                             | 冠動脈は約 1 秒、洞は 1〜2 拍で消える                |
| 同軸、速度が低すぎる                             | なし                                                   | 灰色で筋状。拡張期ごとに造影されない血液が入る | 大動脈圧                             | すぐ消える                                           |
| 同軸、速度が高すぎる・長すぎる                   | 洞が埋まり、隣の洞と上行大動脈へあふれる               | 濃い                                           | 大動脈圧                             | 洞は 2〜4 拍                                         |
| 深挿入・塞いでいる・入口部狭窄                   | 強く打っても出ない                                     | とても濃い。造影剤が止まるか、ゆっくり抜ける   | なまり、または心室化                 | 引き戻すまで数拍残り、引くと抜けて遅れた一吹きが出る |
| 入口部にあるが同軸でない(天井か床を向く)         | 多い。噴流の大半が壁に当たって洞へ戻る                 | 部分的。片側の壁に沿う筋                       | 大動脈圧、壁に当たるとときどきなまる | 洞の溜まりが主                                       |
| 洞の中でかかっていない(カスプショット)           | すべて。カップ形の溜まり、次に基部全体                 | 薄く遅れて映る、または映らない                 | 大動脈圧                             | 3〜4 拍                                              |
| 注入で外れる                                     | 最初の数フレームは選択的、次に基部の雲へ急に変わる     | 途中で入口部から薄れる                         | 大動脈圧                             | カスプショットと同じ                                 |
| 円錐枝・小さい枝にかかる                         | 1 mL ですぐ多量に戻る。塞いでいれば出ない              | 流出路へ向かう細い血管だけ                     | なまることが多い                     | 小さな領域の染まり。心室細動の危険                   |
| 小さい・非優位の右冠動脈                         | 標準の量では多く、連続する                             | 2〜3 mL で埋まる                               | なまることが多い                     | —                                                    |
| 近位の完全閉塞                                   | 断端と側枝が埋まると、ほぼすべて戻る                   | 短い断端と側枝。末梢は側副血行で遅れて         | 大動脈圧                             | 断端は洞より長く残る                                 |
| 流れが遅い                                       | 同じ速度でも早く多く出る                               | ゆっくり埋まる                                 | 大動脈圧                             | 洞は消えても冠動脈は何拍も残る                       |
| 流れが多い(大動脈弁逆流、肥大、反復注入後の充血) | 同じ速度では少ないか出ない                             | 薄く洗われた見え方                             | 大動脈圧                             | とても早く消える                                     |

## シミュレータに入れる数値と、出典が取れなかった点

下の表は実装用の既定値の案である。「実測」は出典のある値をそのまま、「実測から」は実測値を丸めたり組み合わせたりした値、「推定」は調査側の計算や提案である。根拠の出典は各節に示した。

| 項目                        | 既定値(男 / 女)                                                                                  | 幅・変え方                                                  | 区分                   |
| --------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ---------------------- |
| 弁輪の等価直径              | 26 / 22.5 mm                                                                                     | 長径・短径は 29×23 / 25×20 mm の楕円                        | 実測から               |
| バルサルバ洞の直径          | 36〜38 / 32 mm                                                                                   | 最も広いのは弁輪の 10〜12 mm 上(推定)                       | 実測から               |
| 洞の高さ(弁輪〜STJ)         | 21 / 19.5 mm                                                                                     | 日本人の手術コホートは 18.7 mm                              | 実測から               |
| STJ の径                    | 30 / 27 mm                                                                                       | —                                                           | 実測から               |
| 上行大動脈の径              | 33 / 31 mm                                                                                       | 1 拍で径が 4〜7% 変わる(面積の変化 8〜14% から換算)         | 実測から               |
| STJ〜腕頭動脈の起始         | 70 mm(中心線)                                                                                    | 検索要約のみの値                                            | 実測(要確認)           |
| 弓部の径 / 曲率半径         | 27 → 26 mm / 30 mm                                                                               | 半径 20 mm 未満は急な弓部                                   | 実測(要確認)           |
| 分枝の間隔                  | 腕頭 → 左総頸 13 mm → 左鎖骨下 18 mm                                                             | 腕頭動脈はほぼ垂直(85〜88°)                                 | 実測                   |
| 基部の軸(左室 → 大動脈)     | (−0.65, +0.09, +0.76)                                                                            | 鉛直から約 41°。若年は 30〜35°(出典なし)                    | 推定                   |
| 入口部の高さ(弁輪から)      | 左 14 mm、右 17 mm                                                                               | SD 約 3 mm。小柄な日本人の設定は 13 / 15 mm                 | 実測(日本人の値は推定) |
| 入口部の間の角度            | 123°                                                                                             | SD 13°                                                      | 実測                   |
| 入口部の外向きの方向        | 左 (+0.31, −0.56, +0.77)、右 (−0.31, +0.95, +0.09)                                               | 洞の中心から左 ±8°、右 ±15° のばらつき                      | 推定                   |
| 入口部の径                  | 左 約 4.8 mm、右 3.4〜4 mm                                                                       | 左は CT の面積から換算、右は剖検の値                        | 実測から(要確認)       |
| 基部の拍動                  | 10 mm、基部の軸の逆向き                                                                          | 若年 12〜14、高齢 9、収縮不良 4〜6 mm。弓部は 3 mm          | 実測から               |
| 呼吸での動き                | 安静の吸気で 7〜9 mm 下                                                                          | 横隔膜の動きの 0.17〜0.93 倍                                | 推定                   |
| カテーテルの外径            | 4 Fr 1.33、5 Fr 1.67〜1.70、6 Fr 2.00 mm                                                         | ガイディング 6 Fr 2.09、7 Fr 2.40 mm(Hyperion)              | 実測                   |
| カテーテルの内径(診断用)    | 4 Fr 1.07、5 Fr 1.17、6 Fr 1.37 mm                                                               | 流量は内径の 4 乗に比例(推定)                               | 実測                   |
| JL の形(包装時)             | シャフト → 第 3 カーブ 35° → 第 2 カーブ 180°・半径 1 cm → 腕 N cm → 第 1 カーブ 90° → 先端 1 cm | N = 3.5〜6。腕だけを番号で変えるのは推定                    | 特許とスライドの値     |
| Voda 型の形(包装時)         | 先端 15 mm → 160° → 5 mm → 180°・半径 10 mm → 当たる区間 15 mm 以上 → 140° → シャフト            | EBU・SPB などに流用するのは近似                             | 特許の値               |
| 右腕での JL・バックアップ型 | 大腿より半サイズ小さく(JL 3.5、EBU 3.5)                                                          | 左橈骨は大腿と同じ                                          | 実測(臨床の決まり)     |
| JR の操作                   | 弁から 2〜4 cm 引きながら時計回り 90〜180°                                                       | 入口部は弁の約 2 cm 上                                      | 実測(教科書)           |
| 適正な深さ                  | 2〜3 mm、同軸、圧のなまりなし                                                                    | スライド 1 つだけの値                                       | 実測(弱い)             |
| 注入で外れる頻度(右橈骨)    | Judkins 左 27%・右 26%、Tiger 左 34%・右 11%                                                     | —                                                           | 実測                   |
| 手押しの注入                | 左 7 mL・3.6 秒(2.1 mL/s)、右 4.8 mL・3.0 秒(1.7 mL/s)                                           | 6〜8 Fr の実測。5 Fr は約 55%、4 Fr は 35〜40% の速度(推定) | 実測                   |
| インジェクタの設定          | 左 10 mL・4 mL/s、右 6 mL・3 mL/s、上限 450 psi                                                  | 試し打ち 1〜2 mL                                            | 実測(教科書)           |
| 冠血流(時相の平均)          | 左主幹部 2.4(収縮期 1.5、拡張期 2.8)、右 1.2(0.9、1.4)mL/s                                       | 1 本 71 ± 27 mL/分と流速の比から。充血で約 2.8 倍           | 推定                   |
| 洞のカップの容量            | 2〜4 mL                                                                                          | 基部の容積から幾何で見積もり                                | 推定                   |
| 洞の 1 拍あたりの残り       | 冠動脈のある洞 0.25〜0.4、無冠洞 0.4〜0.5                                                        | 拡大した基部・低拍出で 0.5〜0.7                             | 推定                   |
| 透視のフレーム              | 15 フレーム/秒(7.5〜15 が標準)                                                                   | 70/分で 1 拍 約 13 フレーム                                 | 実測                   |

出典が取れなかった点は、監修で確かめる優先順に並べると次の表になる。調査の中で記憶から挙がった値(Sones カテーテルの寸法、心エコーの基準値、橈骨動脈の走行異常の頻度など)は、出典を開けなかったので本文に数値を入れていない。

| 出典が取れなかった点                                                                         | いまの扱い                         | 確かめ方                                   |
| -------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------ |
| 投影ごと(正面・LAO・RAO)のカテーテルの見え方の記述                                           | 幾何からの推定                     | 監修者が実際の透視像と突き合わせる         |
| 逆流の時相・量・洞に残る時間の実測                                                           | 流量と洗い出しのデータからのモデル | 実際のシネ画像でフレームを数える           |
| 投影ごとの逆流の形                                                                           | 幾何からの推定                     | 同上                                       |
| IL・Ikari Right の区間の長さと角度                                                           | 定性的な説明だけ                   | Ikari 2005 の本文、Terumo Heartrail の資料 |
| JR・Amplatz・Tiger・マルチパーパスの寸法、Amplatz の番号が測るもの                           | 定性的な説明だけ                   | メーカーの図面、添付文書                   |
| SPB の図面、PB・EBU との違い                                                                 | Voda 型として描く                  | 朝日インテックのカタログ・添付文書         |
| IL を大腿・左橈骨から使うときの走行                                                          | 記述なし。右橈骨の形を流用         | 術者への聞き取り                           |
| 右腕の JL のシャフトがどの壁に当たるか、腕頭動脈からの進入角度                               | 推定                               | Yokoi 2021 の本文(符号の定義を含む)        |
| 右鎖骨下動脈と腕頭動脈の角度、吸気での変化                                                   | 数値なし                           | 文献の追加調査                             |
| 圧がなまる深さ・径の比のしきい値                                                             | 数値なし                           | 文献の追加調査                             |
| Judkins・Amplatz の原著の寸法、Grossman & Baim の逆流の原文                                  | 二次資料だけ                       | 原著・教科書の紙面                         |
| 日本での診断用カテーテルの形の内訳、日本語の教科書の逆流の記述                               | 資料なし                           | CVIT の教材、国内の教科書                  |
| 「検索要約のみ」と記した値(弓部の径・曲率、入口部の径、呼吸の係数、洞の洗い出しの実験値など) | 要確認として採用                   | 原典を開いて照合                           |

## 結論

形そのものより「どこにもたれるか」を先に決めると、3 つのアプローチと 3 つのカテーテルが 1 つの仕組みで説明できる。JL は高い 1 点、JR は支えなし、IL とバックアップ型は入口部の向かいの面、Amplatz 系は冠尖の底という支えの違いが、先端の向き、外れやすさ、深く入る危険、そして逆流の出方までを決める。シミュレータは形を絵として持つより、支点の位置、壁との角度、入口部の方向ベクトル、基部の 1 cm の拍動を変数として持ち、そこから形と圧波形と逆流を同じ変数で動かすほうが、監修で直しやすく、うまくかからない場面も同じ仕組みで出せる。

実測で固められるのは基部の寸法、入口部の位置、拍動、注入量までで、学習者が画面で最も目にする部分、つまり投影ごとのカテーテルの見え方とカスプに広がる造影剤の形と残り方は、公開された文献では言葉にも数値にもなっていない。ここは臨床工学技士と術者の監修が出典の代わりになる領域であり、推定の値をパラメータとして外に出し、実際のシネ画像と並べてフレーム単位で合わせ込む工程を計画に入れておくべきである。
