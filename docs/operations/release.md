# リリースの手順

Firebase Hosting への配布は手動で行う。CI/CD は Google Cloud Build で構成する予定。

## 環境

|        | Firebase プロジェクト  | Hosting のサイト                | ビルドの環境変数               | 検索エンジン |
| ------ | ---------------------- | ------------------------------- | ------------------------------ | ------------ |
| テスト | `ce-trainer-dev-6e2b8` | `ce-trainer-dev-6e2b8.web.app`  | なし(既定で noindex)           | 載せない     |
| 本番   | `ce-trainer-prod`      | `ce-trainer-prod`(既定のサイト) | `PUBLIC_DEPLOY_ENV=production` | 載せる       |

- 本番のプロジェクトにはサイト `ce-trainer-01`(Web アプリの登録のときにできたもの)もありますが、使いません。
  独自ドメイン `apps.clinicalengineer.jp` は既定のサイト `ce-trainer-prod` につなぎます。
- Web アプリの配布対象は Hosting です。Firestore ルールや Functions の更新は [Firebase の手順](firebase.md) で別に扱います。
- **`PUBLIC_DEPLOY_ENV=production` を付けずにビルドすると、全ページが noindex・`robots.txt` がすべて拒否になります。**
  本番のビルドで付け忘れると検索に載らないので、本番のビルドの設定に必ず入れます。
- GA4(臨床工学技士.com と同じ測定 ID `G-MWNZH033HM`)は、ホストが `apps.clinicalengineer.jp` のときだけ送ります。
  ビルドの設定は要りません。

## 機器清拭マスターの配布

MANAMEDのCGは本番サイトでの配布許可を確認済み（2026年12月27日）。公開GitリポジトリにはCG・サムネイル・外形データを入れない。別の環境でリリースを作るときは、ビルド前に以下を行う。

1. `npm ci` の後、`npm run cleaning:models -- <MANAMEDのapps/ce/src/assets/devicesへのパス>` で100機種分のGLBと画像、清拭判定用の外形を用意する。生成先の `apps/web/src/sim/cleaning/models/` はGitの対象外。取り込み時にGLB内の画像と図鑑画像を軽量化し、全100機種のスマホ用GLBも生成する。標準版が最新なら `npm run cleaning:mobile` でスマホ版だけを作り直せる。`node tests/cleaning/mobile-models.mjs` で全107個体の5方向の外形と全機種の容量削減を確認する。以前の素材が残っている環境でも、軽量化の変更後はMANAMEDの元データから取り込み直す。素材のない環境では清拭を非表示にして他のアプリを検証できる。素材が一部しかない場合はビルドで検出する。
2. 本番用は `PUBLIC_DEPLOY_ENV=production` でビルドし、`PUBLIC_CLEANING_BROWSER_ONLY` は設定しない。配布前に `node scripts/check-cleaning-release.mjs` で清拭ページ、機種数、配布素材を確認する。素材なしで作られた成果物を本番へ配布しない。
3. 初回は本人の清拭記録と1回60点の上限を含む `firestore.rules` を先に配布し、同じ版のHostingを配布する。手順は下記を参照。

### 返却ラッシュのランキング関数

1. 清拭素材と Web 用 Wasm の生成後に、同じ作業ディレクトリで `npm run build -w @ce-trainer/functions` と `node scripts/build-cleaning-rank.mjs --required` を実行し、107個体の検証が成功することを確認する。生成物は `apps/functions/lib/` 以下に置き、公開リポジトリには含めない。CGなしで関数だけをビルドした場合には判定を無効にするため、その成果物をランキング用に配布しない。
2. `firebase emulators:exec --only firestore --project demo-ce-trainer "npm test -w @ce-trainer/functions && npm run test -w @ce-trainer/web -- ranking.test standings.test rankAwards.test && npx vitest run --root . tests/rules"` で保存、二重送信、削除、直接アクセスの拒否を確認する。
3. 順位表の配布前に既存の Firestore インデックスを確認し、既存の設定を保持したまま `firestore.indexes.json` の `cleaningRank` 用複合インデックス2件を追加する。削除の提案には同意しない。両方が `READY` になったら、対象プロジェクトの Firestore ルールでランキング文書の直接操作が拒否されることを確認する。
   - 初回の結果からの参加を有効にする前に、`firestore.indexes.json` にある `cleaningRankTrials.expiresAt` の TTL を対象環境で有効にする。仮の挑戦の失効は削除を待たず関数で判定する。本人を含め、ブラウザから仮の挑戦を直接読み書きできないことを確認する。
4. 東京リージョンの `cleaningrank` だけを配布する。既存の関数の実行用・ビルド用アカウントと公開設定を事前に確認する。開発用は専用の `cleaningrank-runtime`（Firestore の読み書き）と `cleaningrank-builder`（ビルド）を使用。組織のドメイン制限があるため、開発用は [Cloud Run の公開設定](https://cloud.google.com/run/docs/authenticating/public) でこの関数だけ Invoker IAM チェックを無効にし、関数内で App Check と MANAMED ID の両方を必須にしている。本番の権限や組織ポリシーを開発環境からコピーしない。
5. 配布先サイトの Origin で呼び出しの事前確認（OPTIONS）が成功し、認証なしの POST が関数から `UNAUTHENTICATED` で拒否されることを確認する。403 なら Hosting を切り替えず関数の公開設定を確認する。Web と関数を同じ版で揃え、ログインして参加、60秒の完走、週間・歴代への反映、参加の取り消しを確認する。清拭の形状・出題・布幅・採点を変える際も関数と Web の版を合わせ、互換性が変わる場合は `RUSH_VERSION` を更新する。

## ビルドと配布(Cloud Build を組むまでは手で)

```sh
npm ci
npm run build                                   # シナリオ → WebAssembly → Astro(apps/web/dist)
PUBLIC_DEPLOY_ENV=production npm run build      # 本番
npx firebase-tools deploy --only hosting --project dev   # または prod
```

ビルドには Node.js 24・Rust(`rust-toolchain.toml`)・wasm-pack が要ります。

PWA の配布では `sw.js`・`manifest.webmanifest`・アイコンも同じビルドから Hosting に配る。ビルド後の `node tests/pwa/offline.mjs` で通信断と更新を確認する。再配布やロールバック後は、各タブの状態を確認して自動で切り替える。旧版（0.20.0）のページから初めて移行するときは、従来の更新ボタンを使うか、アプリと関連タブをすべて閉じてから開き直す。詳しくは [オフライン学習](../specs/offline-learning.md) を参照。

### 監修の前の sim

監修が済んでいない sim(いまは無い。人工呼吸器マスター `ventilator` は 2026-12-16 に監修が済み、0.10.0 で外した)は、本番のビルド(`PUBLIC_DEPLOY_ENV=production`)に出しません。
一覧は **`scenarios/unreviewed.json` の `sims` の 1 か所**です。ここにある sim は、本番のビルドで次のようになります。

- 症例の JSON を書き出さない(`scripts/build-scenarios.mjs`。`apps/web/public/scenarios/{sim}/` を作らず、`index.json` にも載せない)。
  ビルドのログに「本番のビルドなので、監修の前の sim を書き出しません: ventilator」と出ます。
- ページを作らない(`apps/web/src/simulators.ts` の `VENTILATOR_OPEN`。`/ventilator/` はトップへ移し、ホームのカードは「予定」)。
- 開発用のページ `/dev/monitor/`・`/dev/chest-xray/` もトップへ移す(人工呼吸器の試作 `/ventilator/spike/` は `VENTILATOR_OPEN`)。
- コードを出さない(`apps/web/astro.config.mts` の `hideUnreviewedVentilator`)。Astro はページを描かなくても島とページのスクリプトを束ねるので、
  遊ぶ画面(`VentilatorPlay.vue`)・試作(`VentSpike.vue`)・確かめのページのスクリプト・点の計算(`sim/ventilator/gamification.ts`)を
  空のモジュールに差し替える。そのため Worker と `sim_ventilator_bg.wasm` も出ない。`/ventilator/cases.json` は空の `{}`。

テスト系・手元のビルド(環境変数なし)では、今までどおりすべて出します。

**監修が済んだら**、`scenarios/unreviewed.json` の `sims` から外します(テスト
`apps/web/src/scenarios/__tests__/buildScenarios.test.ts` の 3 つ目も直す)。あわせて、`simulators.ts` の状態(`dev` → `open`)・
ページの noindex・`docs/review/` の確認表を、ペースメーカ・心カテのときと同じ手順で見直します。
確かめ方: `PUBLIC_DEPLOY_ENV=production npm run build` の後、`apps/web/public/scenarios/` と `apps/web/dist/scenarios/` に
その sim のフォルダが無く、`index.json` にその sim の行が無いこと。人工呼吸器なら、`apps/web/dist/_astro/` に `sim_ventilator_bg` の wasm・`VentilatorPlay`・`VentSpike` が無いこと(確かめた後は、環境変数なしでビルドし直して手元を戻す)。
Cloud Build では、この 3 つが入ったイメージで `npm ci` → 検査(下)→ ビルド → 配布の順に流します。

検査: `cargo fmt --all --check`・`cargo clippy --all-targets -- -D warnings`・`cargo test`・`npm run format:check`・
`npm run lint`・`npm run typecheck`・`npm test`。

## 検索と共有の確認

- 本番の `/sitemap-index.xml` からたどれる URL と、自分自身を canonical に指定している検索対象ページを照合する。症例を選ぶ一覧・心カテクイック判定・バーチャル冠動脈は検索対象。個別の症例、ランダム出題、開発用画面、マイページ、認証コールバックは検索対象外にする。
- 本番でトップへ転送する `/dev/monitor/` と `/dev/chest-xray/` は、転送先を canonical に指定する。どちらも `noindex` があり、サイトマップに含まれないことを確認する。
- 症例の JSON はアプリから読み込めるまま、Hosting の `X-Robots-Tag: noindex` で検索結果から除く。対象は `/scenarios/` 以下と各シミュレータの `cases.json`。本番では robots.txt で取得を禁止すると検索エンジンがこのヘッダーを読めなくなる。[Google の noindex の説明](https://developers.google.com/search/docs/crawling-indexing/block-indexing?hl=ja)
- 共有画像は 1200×630。差し替えたらファイル名も変え、OGP と X の画像 URL、代替テキスト、構造化データの画像が一致することを確認する。アプリ画面の撮影には教材だけを使う。心カテでは患者の頭が画面の左にあり、透視の角度と C アームが一致することを確かめる。

## 最初の 1 回だけの準備

1. **Google Cloud Build の導入時** は PR の検査と配布のトリガーを分ける。PR 用のサービスアカウントにはデプロイ権限や配布用の秘密情報へのアクセスを与えない。外部 PR の実行には管理者の確認を挟む。テスト系は `main` への push、本番はリリース用の `v*` タグを対象とし、配布先ごとに権限を分ける。GitHub の `main` 保護ルールには、PR で検査結果が届くことを確認してから実際のチェック名を登録する。
2. **独自ドメイン**(2026-12-11 に設定済み。下の「DNS」)。
3. **Search Console**: `apps.clinicalengineer.jp` を登録し、`https://apps.clinicalengineer.jp/sitemap-index.xml` を送る。
4. **外部の PR を取り込む前に** CLA の本文・同意方法・記録先を確定し、同意を確認する。CLA Assistant を導入する場合は外部 PR での案内と記録を検証する。

## DNS

`apps.clinicalengineer.jp` は親から切り離した別のゾーンにし、このプロジェクトの中で管理します(2026-12-11 オーナー決定)。

| ゾーン                                                 | 場所                              | 中身                                                                     |
| ------------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------ |
| `clinicalengineer.jp`(`clinicalengineer-jp`)           | Cloud DNS・`me-spotapp`(まなメド) | `apps` の NS だけ(委任。`ns-cloud-c1`〜`c4.googledomains.com`)           |
| `apps.clinicalengineer.jp`(`apps-clinicalengineer-jp`) | Cloud DNS・`ce-trainer-prod`      | A `199.36.158.100`・TXT `hosting-site=ce-trainer-prod`(Firebase Hosting) |

- ゾーンの頂点なので CNAME は置けません。Firebase Hosting には A と TXT(所有の確かめ)でつなぎます。
- 親のゾーンは DNSSEC を使っていないので、DS レコードは要りません。親で DNSSEC を始めるときは、子のゾーンでも有効にして DS を親に入れます。
- `apps` は学会サイトのサブドメインに使えないよう、まなメドの `RESERVED_CONFERENCE_SLUGS` に入れておきます。

## 毎回の手順

1. テスト系(`ce-trainer-dev-6e2b8.web.app`)で全部の症例が開けることを確かめる。
2. `CHANGELOG.md` に版の節を書き、ルートと `apps/web` の `package.json`(と `package-lock.json`)の版を上げる。
   「このサイトについて」(`/about/#version`)のバージョン情報は、ビルド時に `apps/web/package.json` の版を表示する。変更履歴のリンク先は `main` の `CHANGELOG.md`。
   コアの動きを変えたら `Cargo.toml` のエンジンの版も上げる([docs/specs/replay.md](../specs/replay.md))。
3. PR を `main` にマージし、タグを打って push する: `git tag v0.1.0 && git push origin v0.1.0`。
   - **`firestore.rules` を変えた版は、Hosting より先にルールを配る**(`firebase deploy --only firestore:rules --project dev|prod`)。
     ページが先に出ると、新しい項目(点・星・XP・プロフィール)の書き込みがルールに断られ、ログインした人の記録が残らない。
     テスト系でも同じ順に配る。
4. 本番に配ったら、本番で 1 症例を始めから結果まで通し、GA4 のリアルタイムに出ることを確かめる。

## 公開の前の確かめ(0.1.0)

2026-12-11 に、オーナーがレビュー完了と判断し、0.4.3 から検索エンジンに載せた(`PUBLIC_DEPLOY_ENV=production` でビルドして配布)。
**これからの本番のビルドは、必ず `PUBLIC_DEPLOY_ENV=production` を付ける。** 付け忘れると、全ページが noindex に戻る。

- [x] **臨床の監修**(2026-12-11 レビュー完了): 監修者が症例(`scenarios/pacemaker/`)とモデル([docs/models/pacemaker.md](../models/pacemaker.md))を確かめ、
      直す点を反映した(2026-12-11 オーナー決定: 監修の後に一般公開)。確認表は [docs/review/pacemaker.md](../review/pacemaker.md)。
- [x] **人工呼吸器マスターの監修**(2026-12-16 完了・オーナー判断): 症例 30 本・基礎の課題 24 本(`scenarios/ventilator/`)。0.10.0 で公開し、`/ventilator/` と症例の一覧を検索に載せた(症例を遊ぶページは載せない)。
      0.10.0 は `firestore.rules` を変えた(人工呼吸器の 100 点)ので、本番でもルールを Hosting より先に配る。確認表は [docs/review/ventilator.md](../review/ventilator.md)。
- [x] **心カテマスターの症例のレビュー**(2026-12-12 完了・オーナー判断): 症例 8 本(`scenarios/cath/`)と解説。0.8.0 で公開し、`/cath/` と症例の一覧を検索に載せた。
      0.8.0 は `firestore.rules` を変えた(心カテの 60 点)ので、本番でもルールを Hosting より先に配る。
- [ ] 監修者の名前を出すかを決め、出すなら「このサイトについて」に書く。
- [x] (0.27.6)利用規約(`/terms/`)とプライバシーポリシー(`/privacy/`)の文が、実装と合っているか確かめた。
- [ ] GA4 にカスタム ディメンション(`sim`・`scenario_id`・`placement`)を作った(イベントは下)。
- [ ] Cloud Build・独自ドメイン・Search Console の準備ができた。
- [ ] テスト系で、パソコンとタブレットの画面で全部の症例が開けた。
- [ ] 臨床工学技士.com からのリンク(`/guide/equipment/pacemaker-programmer/` など)を足す時期を決めた。

## GA4 のイベント

| イベント             | いつ                                         | パラメータ                                                                                           |
| -------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `page_view`          | ページを開いた(gtag の既定)                  |                                                                                                      |
| `sim_start`          | 症例の「始める」・「もう一度」               | `sim`・`scenario_id`(`pm-001` など番号だけ)・`mode`・`difficulty`(1〜3)・`range`(ランダムだけ。1〜3) |
| `sim_finish`         | 「終了して結果を見る」                       | `sim`・`scenario_id`・`mode`・`difficulty`・`range`・`duration_s`                                    |
| `cta_click`          | `data-track` を付けたリンク・ボタン          | `placement`・`link_url`                                                                              |
| `login`              | MANAMED ID でログインした                    | `method`                                                                                             |
| `login_prompt_click` | 結果の画面の「ログインして記録する」         | `placement`(`result_top`・`result_bottom`)                                                           |
| `login_prompt_saved` | 預けた結果をログインの後に記録した           | `sim`                                                                                                |
| `share`              | 結果の画面の「結果を共有」で共有した         | `method`(`native`・`x`・`line`・`copy`・`image`)・`sim`・`scenario_id`                               |
| `daily_case_play`    | ログイン中に今日の症例をその日はじめて終えた | `sim`・`scenario_id`                                                                                 |
| `level_up`           | ログイン中にレベルが上がった                 | `level`                                                                                              |
| `badge_unlock`       | ログイン中にバッジを取った                   | `badge_id`                                                                                           |

心カテ・ペースメーカのクイック判定では、ログインして記録する案内は点数の下（`result_top`）にまとめる。
結果の下は「次の問題」を主な操作とし、バーチャル画面での復習とトップへの移動はリンクで分ける。

バーチャル画面とクイック判定の間は、通常のリンクで同じタブを移動する。操作中の「1問解く」は全画面でも使える。
クイック判定からは見出しの横・結果の復習リンクで同じ分野のバーチャル画面を開く。設定や問題の内容は渡さない。

| 移動                          | `cta_click` の `placement`（先頭の `{sim}` は `cath` または `pacemaker`）        |
| ----------------------------- | -------------------------------------------------------------------------------- |
| バーチャル画面 → クイック判定 | 操作欄 `{sim}_explore_quick_toolbar`、説明の下 `{sim}_explore_quick_description` |
| クイック判定 → バーチャル画面 | 見出し `{sim}_quick_explore_heading`、結果 `{sim}_quick_explore_result`          |

診断・所見・点は送りません。確かめるときは `localStorage.setItem('cet:analytics-debug', '1')` で送る内容がコンソールに出ます。

## 戻し方

Firebase コンソールの Hosting のリリースの履歴から、前のリリースを「ロールバック」する。
直したら新しい版(`v0.1.1` など)のタグで配り直す。同じタグを打ち直さない。
