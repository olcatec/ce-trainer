# Firebase(お問い合わせ・アンケート)

状態: 0.3.0 に合わせた版

お問い合わせとアンケートは、ログインなしで画面から Firestore に直接書きます(2026-12-11 オーナー決定)。
ボットの書き込みは App Check(reCAPTCHA Enterprise・スコア型)で断ります。

## 構成

|                        | テスト系                                                   | 本番                                        |
| ---------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| プロジェクト           | `ce-trainer-dev-6e2b8`                                     | `ce-trainer-prod`                           |
| Firestore              | `(default)`・asia-northeast1                               | `(default)`・asia-northeast1                |
| Web アプリ             | `1:219341425616:web:0cfb4709b3afb5bbd2c7d5`                | `1:559069394822:web:e35dbc9ddfd34912d8de07` |
| reCAPTCHA のサイトキー | `6Lc4mkQuAAAAABpKoY-F7dhrJcIiPhdp8w_v0TXb`(localhost も可) | `6Le1eUQuAAAAAF3lrNnbQIam0j5YqynPjgVWf7di`  |
| App Check の強制       | Firestore で強制                                           | Firestore で強制                            |
| お問い合わせの通知     | なし                                                       | 関数 `notifyinquiry` → Google Chat          |

画面がどちらに書くかは、ホスト名で決めます(`apps/web/src/firebase/config.ts`)。本番のホスト以外(手元・テスト系)はテスト系に書きます。

## コレクション

| コレクション | 書く人           | 中身                                                                            |
| ------------ | ---------------- | ------------------------------------------------------------------------------- |
| `inquiries`  | 誰でも(作るだけ) | 種類・お名前(任意)・メール・内容・送ったページ・版・時刻                        |
| `surveys`    | 誰でも(作るだけ) | 5 段階 3 問・職種と経験・自由記述・症例の番号・ランダムか・結果の概要・版・時刻 |

読む・変える・消すのは運営だけ(Firebase コンソール)。項目と長さは `firestore.rules` と `apps/web/src/feedback/limits.ts` で同じ値にしています。

新しいアプリのリクエストもお問い合わせと同じ `inquiries` に保存し、同じ Google Chat に通知します。`category` は `request`、`page` は `/request/` です。フォームには、開発したアプリを無料で公開し、ソースコードもオープンソースとして公開することを明記しています。

リクエストはメールアドレスと希望するアプリや機能の入力が必須です。空白だけの本文は送れません。個人情報の取り扱いへの同意も必要です。

発案者名の掲載に同意したリクエストは `page` を `/request/#credit` として区別します。採用した場合は、入力された名前を公開するアプリに発案者として掲載します。空欄なら匿名です。通常のお問い合わせや案内導入前の名前、メールアドレスは掲載しません。

## 手元で試す

App Check があるので、手元(localhost)からはデバッグ トークンが要ります。

1. Firebase コンソール → App Check → アプリ → 「デバッグ トークンを管理」でトークンを作る(テスト系のプロジェクト)。
2. ブラウザのコンソールで `localStorage.setItem('cet:appcheck-debug', '<トークン>')` を実行して読み込み直す。

トークンは秘密です。リポジトリに書かない。

## 規則の配り方

`firebase deploy --only firestore:rules --project dev|prod`。配った後、テスト系で書ける形と断る形を確かめる
(App Check を強制しているので、確かめるときは一時的に強制を外すか、デバッグ トークンを使う)。

## お問い合わせの通知(本番)

`apps/functions` の `notifyinquiry`(Firestore の作成で動く・asia-northeast1)。Webhook の URL は Secret Manager の
`CHAT_WEBHOOK_URL`。配るのは `firebase deploy --only functions --project prod`。
