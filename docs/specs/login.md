# ログイン(まなメド ID)

状態: 案・**未検証**(テスト用の環境で通ることを確かめてから実装する)

遊ぶだけならログインは要りません。記録の保存とランキングへの参加にだけ、まなメド ID でのログインを使います。

## 受け取る情報

アプリごとに別の番号(ID)だけです。scope は `openid` だけを求めます。
氏名・メールアドレス・職種は受け取りません。表示名は、アプリの中で決めるニックネームです。

## 流れ

まなメド ID は OpenID Connect のプロバイダです。このアプリは、秘密を持たないクライアント(認可コード + PKCE)としてつなぎます。

```
1. アプリ   code_verifier・state・nonce を作り、sessionStorage に置く
2. アプリ → まなメド   /auth/authorize?response_type=code&client_id=…&redirect_uri=…/auth/callback
                        &scope=openid&state=…&nonce=…&code_challenge=…&code_challenge_method=S256
3. まなメド  ログインと同意の画面
4. まなメド → アプリ   /auth/callback?code=…&state=…&iss=…
5. アプリ   state と iss を確かめる
6. アプリ → まなメド   POST /oauth/token(code・code_verifier・client_id・redirect_uri)→ id_token
7. アプリ → Firebase   signInWithCredential(OAuthProvider('oidc.manamed').credential({ idToken }))
8. アプリ → まなメド   POST /oauth/revoke(受け取った token を捨てる)
```

以後のセッションは Firebase Authentication が持ちます。まなメドの token はアプリに残しません。

## 設定

| 項目                     | 値                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| issuer                   | 環境変数 `QCLI_MANAMED_ISSUER`                                                                 |
| client_id                | 環境変数 `QCLI_MANAMED_CLIENT_ID`                                                              |
| redirect URI             | `https://apps.clinicalengineer.jp/auth/callback`(開発は `http://localhost:9000/auth/callback`) |
| Firebase のプロバイダ ID | `oidc.manamed`(issuer と client_id を登録する)                                                 |

Service Worker は `/auth/callback` と `/__/auth/` を横取りしないようにします。

## Firebase のプロジェクト

| 環境     | プロジェクト      | `.firebaserc` の別名 | まなメド ID の issuer               |
| -------- | ----------------- | -------------------- | ----------------------------------- |
| テスト系 | `ce-trainer`      | `dev`                | `https://manamed-test-user.web.app` |
| 本番     | `ce-trainer-prod` | `prod`               | `https://manamed.jp`                |

ログインを確かめる前に、プロジェクトごとに次の準備が要ります。

1. Authentication を Identity Platform に上げる(OIDC のプロバイダに必要)。
2. Web アプリを登録する(アプリの設定の値を得る)。
3. まなメドの開発者コンソールでアプリを登録する(秘密なし・redirect URI・許可するオリジン・scope は `openid` だけ)。
4. Authentication に OIDC のプロバイダ `oidc.manamed` を足す(上の issuer と、3 の client_id)。

## 確かめること

- [ ] 上の 7 が通る(Firebase が、まなメドの発行した id_token を受け入れる)。
- [ ] ログアウトして入り直すと、同じ利用者になる。
- [ ] 同意を断ると、エラーの画面ではなく元の画面へ戻る。
- [ ] state が違う・code を使い回した、のときに断る。

7 が通らない場合は、サーバーの関数が code を受けてカスタムトークンを出す形に変えます。

## 記録を消す

受け取るのは ID だけなので、まなメドを退会してもアプリの記録は残ります。アプリの中に「記録を消す」を用意します。
