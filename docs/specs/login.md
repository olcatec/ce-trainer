# ログイン(MANAMED ID)と練習の記録

状態: 実装済み・MANAMED のアプリは 2026-12-11 に運営が登録(テスト系: 組織 オルカテック・本番: まなメド公式。どちらも公開・openid だけ)。**実際のログインの確かめ待ち**

遊ぶだけならログインは要りません。ログインすると、終えた練習の結果の概要を記録し、「記録」のページで見られます(2026-12-11 オーナー決定)。

## 受け取る情報

このサイト用の番号(ID・pairwise の `sub`)だけです。scope は `openid` だけを求めます。
氏名・メールアドレス・職種は受け取りません。

## 流れ

MANAMED ID は OpenID Connect のプロバイダです。このサイトは、秘密を持たないクライアント(認可コード + PKCE・認証方式 `none`)としてつなぎます
(`apps/web/src/auth/oidc.ts`)。

```
1. サイト   code_verifier・state・nonce を作り、戻り先と一緒に sessionStorage に置く
2. サイト → MANAMED   /auth/authorize?response_type=code&client_id=…&redirect_uri=…/auth/callback/
                       &scope=openid&state=…&nonce=…&code_challenge=…&code_challenge_method=S256
3. MANAMED  ログインと同意の画面
4. MANAMED → サイト   /auth/callback/?code=…&state=…(&iss=…)
5. サイト   state と iss を確かめる
6. サイト → MANAMED   POST /oauth/token(code・code_verifier・client_id・redirect_uri)→ id_token
7. サイト → MANAMED   POST /oauth/revoke(refresh token をすぐ撤回する)
8. サイト → Firebase   signInWithCredential(OAuthProvider('oidc.manamed').credential({ idToken, rawNonce }))
               (2 で送る nonce は SHA-256(rawNonce) の 16 進。Firebase は id_token の nonce がそのハッシュかを確かめる)
9. サイト   戻り先(同じサイトのパスだけ)へ移る
```

以後のログインの状態は Firebase Authentication(Identity Platform)が IndexedDB に持ちます。MANAMED の token はサイトに残しません。
ページを開くたびに Auth の SDK を読まないよう、ログイン中かを `localStorage` の `cet:signed-in` でも持ちます(ヘッダーの表示だけに使う)。

## 速さ

ログインにかかる時間のほとんどは、関数の起動(MANAMED の側)と、App Check(reCAPTCHA Enterprise)の準備です(2026-12-12 に測った)。
App Check の準備は、パソコンで 1 秒強、スマホで 3〜4 秒かかります。このサイトの側では、次のようにしています。

- **ログインは App Check を待たない。** App Check が必須なのは Firestore だけで、ログイン(Authentication)は必須にしていない。
  ただし、App Check を始めた後のログインの通信は、トークンが取れるまで待つ。そこで、アプリと App Check を別々に始める
  (`firebase/app.ts` の `getFirebaseApp` と `ensureAppCheck`)。ログイン(`auth/session.ts`)はアプリだけを使い、
  Firestore(`firebase/client.ts` の `getDb`)が App Check を始める。
- **ヘッダーのログインから戻ったとき**(預かった結果が無い)は、App Check を始めずにログインし、すぐ元のページへ戻る。
- **結果の画面からログインするとき**は、戻ったページで結果を記録するのに App Check が要る。
  ログインを促す欄(`LoginPrompt.vue`)を出している間に、App Check のトークンを取っておく(`warmAppCheck`)。
  トークンは IndexedDB に残るので、戻ったページは reCAPTCHA を待たずに使える。
  戻ったページは、code を token にかえるのと並べて、記録に使う部品の JS も読み込み始める(`preloadSavePending`)。
  App Check はログインが済んでから始める(先に始めると、トークンを取り終える前のログインの通信がそれを待つ)。
  預かった結果は 30 分より古ければ無いものとして扱い、App Check も始めない。
- ログインしていない人が結果の画面を開くたびに reCAPTCHA を読み、App Check のトークンを取る(reCAPTCHA Enterprise の評価 1 回)。
- ログインの後すぐ Firestore を使うページ(記録・結果)は、ログインの状態を確かめる間に App Check の準備を並べて始める(`preloadDb`)。
- MANAMED の refresh token の撤回は、ページを離れても送り切る(`keepalive`)。

**Authentication に App Check の強制を入れるときは、この作りを見直す**(強制すると、ログインの通信にもトークンが要る)。

## 設定

| 項目                     | テスト系                                                                                      | 本番                                              |
| ------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Firebase のプロジェクト  | `ce-trainer-dev-6e2b8`(Identity Platform)                                                     | `ce-trainer-prod`(Identity Platform)              |
| issuer                   | `https://manamed-test-user.web.app`                                                           | `https://manamed.jp`                              |
| client_id                | `apps/web/src/auth/config.ts`(登録後に入れる)                                                 | 同じ                                              |
| redirect URI             | `https://ce-trainer-dev-6e2b8.web.app/auth/callback/`・`http://localhost:9000/auth/callback/` | `https://apps.clinicalengineer.jp/auth/callback/` |
| allowedOrigins(CORS)     | `https://ce-trainer-dev-6e2b8.web.app`・`http://localhost:9000`                               | `https://apps.clinicalengineer.jp`                |
| Firebase のプロバイダ ID | `oidc.manamed`(issuer と client_id を登録)                                                    | 同じ                                              |

テスト系の画面(ce-trainer-dev-6e2b8・手元)は MANAMED のテスト系に、本番の画面は本番の MANAMED ID につなぎます。
Identity Platform への引き上げと、承認済みドメイン(本番に `apps.clinicalengineer.jp`・テスト系に `localhost`)は 2026-12-11 に済ませた。

### MANAMED の開発者コンソールで登録するもの(テスト系と本番で 1 つずつ)

- 名前: 臨床工学技士の学習シミュレータ
- 認証方式: `none`(SPA)
- scope: `openid` だけ(利用目的: 練習の記録を本人と結びつけるため)
- redirect URI・allowedOrigins: 上の表
- プライバシーポリシー: `https://apps.clinicalengineer.jp/privacy/`
- 全会員に公開するには、本番のアプリで運営の審査を受ける

### 登録のしかた(2026-12-11)

オーナー指示で、開発者コンソールの関数を通さず、MANAMED の Firestore(データベース `oauth`)に、開発者コンソールでの作成と審査の承認と同じ内容を直接書いた
(oauthDeveloperAgreements・oauthClients・oauthClientReviews・oauthClientAuditLogs)。審査の記録の理由にその旨を書いてある。
Firebase(Identity Platform)には、両プロジェクトに OIDC プロバイダ `oidc.manamed`(issuer・client_id・id_token)を登録した。

### 登録の後にすること

1. `apps/web/src/auth/config.ts` に client_id を入れる。
2. Firebase(Identity Platform)に OIDC プロバイダ `oidc.manamed` を登録する(issuer・client_id。id_token を使う)。
3. テスト系で確かめる:
   - [ ] ログインできる(Firebase が MANAMED の id_token を受け入れる。nonce を含めて)
   - [ ] ログアウトして入り直すと、同じ利用者(同じ uid)になる
   - [ ] 同意を断ると、エラーの画面から元のページへ戻れる
   - [ ] state が違う・code を使い回したときに断る
   - [ ] 練習を終えると記録され、「記録」のページで見て、すべて消せる

8 が通らない場合は、サーバーの関数が code を受けてカスタムトークンを出す形に変えます。

## テスト系だけのログイン(2026-12-11 オーナー決定)

テスト系では、MANAMED ID を使わずに確かめられるよう、Firebase の匿名ログインを使う「テスト用ログイン」を出す(`apps/web/src/auth/testLogin.ts`)。

- 出すのはテスト系のホスト(`ce-trainer-dev-6e2b8.web.app`・`.firebaseapp.com`)と手元だけ。ヘッダーと、結果の画面のログインの欄(「テスト用ログインで記録する」)。
- 匿名ログインを有効にしているのはテスト系の Firebase(Identity Platform)だけ。本番は無効なので、呼ばれても断られる。
- 端末ごとに別の利用者になる。ログアウトすると、その記録には戻れない。
- 自動の確かめでは、App Check のデバッグ トークンを `localStorage` の `cet:appcheck-debug` に入れる(docs/operations/firebase.md)。

## 練習の記録

| 場所                                    | 中身                                                                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users/{uid}`・`users/{uid}/sims/{sim}` | レベル・連続日数・バッジ・症例ごとの星([gamification.md](gamification.md))                                                                                                               |
| `users/{uid}/attempts/{id}`             | 症例の番号・ランダムか・良かった行の数と判定した行の数・所見の正解の数・閾値の判定・心停止・かかった秒数・点・星・項目ごとの ○/×・採点の版([gamification.md](gamification.md))・版・時刻 |

- 結果の画面を開いたとき、ログインしていれば 1 回だけ書く(`apps/web/src/components/pacemaker/useSaveAttempt.ts`)。
- ログインしていなければ、結果の画面でログインを促す(2026-12-11 オーナー依頼。`components/pacemaker/LoginPrompt.vue`)。押すと、その結果の概要を `sessionStorage` の `cet:pending-attempt` に預けてから MANAMED のログインへ進む(戻り先は `/records/?saved=1`)。戻ったログインのページ(`pages/auth/callback.astro`)が、ログインした人の記録に書いてから戻る。預けるのは同じタブで 30 分まで(`records/pendingAttempt.ts`)。書けなければ `saved=0` で戻り、記録のページが知らせる。
- 本人だけが読む・作る・消す。変えるのは不可(`firestore.rules`。検査は `npm run test:rules`)。
- 「記録」のページ(`/records/`)で症例ごとの成績と履歴を見て、すべて消せる。
- 受け取るのは ID だけなので、MANAMED を退会しても記録は残る。消すのは「記録」のページから。ランキングのニックネームと得点も一緒に消える(2027-01-02)。
- 診断・操作の記録(リプレイ)は残さない。リプレイの保存は [replay.md](replay.md) の後の段階。
