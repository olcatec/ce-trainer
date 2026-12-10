# リリースの手順

状態: 0.1.0(最初の公開)に合わせた版

## 環境

|        | Firebase プロジェクト  | Hosting のサイト                | 配る契機         | 検索エンジン                        |
| ------ | ---------------------- | ------------------------------- | ---------------- | ----------------------------------- |
| テスト | `ce-trainer-dev-6e2b8` | `ce-trainer-dev-6e2b8.web.app`  | `main` への push | 載せない(`scripts/noindex.mjs`)     |
| 本番   | `ce-trainer-prod`      | `ce-trainer-prod`(既定のサイト) | `v*` タグの push | 載せる(`robots.txt`・`sitemap.xml`) |

本番のプロジェクトにはサイト `ce-trainer-01`(Web アプリの登録のときにできたもの)もありますが、使いません。
独自ドメイン `apps.clinicalengineer.jp` は既定のサイト `ce-trainer-prod` につなぎます。

配るのは Hosting だけです。ログインと記録の保存がまだないので、Firestore・Authentication は使いません
(`firestore.rules` はすべて断る)。

## 最初の 1 回だけの準備

1. **Workload Identity**(鍵を置かずに GitHub Actions から配る)。プロジェクトに書き込める権限で:

   ```sh
   bash scripts/setup-deploy-identity.sh dev    # main からだけ配れる
   bash scripts/setup-deploy-identity.sh prod   # v* タグからだけ配れる
   ```

2. **GitHub の environment**: リポジトリの Settings → Environments に `development` と `production` を作り、
   それぞれに変数 `WIF_PROVIDER`・`DEPLOY_SERVICE_ACCOUNT`(上の出力)を入れる。
   `production` には承認者(Required reviewers)を付け、タグの配布を承認してから走らせる。
3. **独自ドメイン**: Firebase コンソールの Hosting(`ce-trainer-prod` サイト)で `apps.clinicalengineer.jp` を足し、
   表示された DNS のレコードを clinicalengineer.jp の DNS に入れる。証明書が出るまで数時間かかる。
4. **ブランチの保護**: `main` に CI(`CI / check`)の合格を必須にする。
5. **CLA Assistant** を入れる(外部の PR を取り込む前に)。

## 毎回の手順

1. `main` で CI が通っていることと、テスト系(`ce-trainer-dev-6e2b8.web.app`)で全部の症例が開けることを確かめる。
2. `CHANGELOG.md` に版の節を書き、ルートと `apps/web` の `package.json`(と `package-lock.json`)の版を上げる。
   コアの動きを変えたら `Cargo.toml` のエンジンの版も上げる([docs/specs/replay.md](../specs/replay.md))。
3. PR を `main` にマージする。
4. タグを打って push する: `git tag v0.1.0 && git push origin v0.1.0`。
   タグと `package.json` の版が違うと配布は止まる。
5. `production` の承認 → 配布が終わったら、本番で 1 症例を始めから結果まで通す。

## 公開の前の確かめ(0.1.0)

- [ ] **臨床の監修**: 監修者が症例(`scenarios/pacemaker/`)とモデル([docs/models/pacemaker.md](../models/pacemaker.md))を確かめ、
      直す点を反映した(2026-12-11 オーナー決定: 監修の後に一般公開)。
- [ ] 監修者の名前を出すかを決め、出すなら「このサイトについて」に書く。
- [ ] 利用条件・個人情報の取り扱い(「このサイトについて」)の文を確かめた。
- [ ] Workload Identity・environment の変数・独自ドメインの準備ができた。
- [ ] テスト系で、パソコンとタブレットの画面で全部の症例が開けた。
- [ ] 臨床工学技士.com からのリンク(`/guide/equipment/pacemaker-programmer/` など)を足す時期を決めた。

## 戻し方

Firebase コンソールの Hosting のリリースの履歴から、前のリリースを「ロールバック」する。
直したら新しい版(`v0.1.1` など)のタグで配り直す。同じタグを打ち直さない。
