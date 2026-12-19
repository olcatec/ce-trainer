# CE学習シミュレータ（ce-trainer）

[CE学習シミュレータを開く](https://apps.clinicalengineer.jp/) · [変更履歴](CHANGELOG.md) · [貢献の手引き](CONTRIBUTING.md)

臨床工学技士や学生が、架空の症例で機器の操作や所見の読み取りを繰り返し練習できる無料の Web アプリです。ログインせずに練習できます。初回の教材保存が完了すると、オフラインでも練習と採点ができます。

> **教育用です。医療機器ではありません。** 診療の判断には使わないでください。特定のメーカー・製品の画面や動作を模したものではありません。

_Open-source learning simulators for clinical engineers and students. Practice pacemaker checks, coronary angiography interpretation and mechanical ventilation in a browser. The interface and learning materials are in Japanese. For education only._

## 公開中のアプリ

| アプリ                                                                | 練習できること                                                                    |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [ペースメーカーマスター](https://apps.clinicalengineer.jp/pacemaker/) | 心電図と心内心電図から調律を読み取り、閾値や波高のテストと設定変更を行います。    |
| [心カテマスター](https://apps.clinicalengineer.jp/cath/)              | C アームの角度を変えて冠動脈造影を観察し、病変の区域・狭窄度・所見を答えます。    |
| [心カテクイック判定](https://apps.clinicalengineer.jp/cath-quick/)    | 2 方向の造影像を見比べ、病変の区域と狭窄度を短時間で判定します。                  |
| [バーチャル冠動脈](https://apps.clinicalengineer.jp/cath/explore/)    | 100万通りの冠動脈走行をシミュレーションし、病変を置いて 3D と造影像を見比べます。 |
| [人工呼吸器マスター](https://apps.clinicalengineer.jp/ventilator/)    | モニタ、波形、検査結果、患者の様子から問題を見つけ、換気設定や回路を調整します。  |

## 手元で動かす

Node.js 24、npm、[rustup](https://rustup.rs/) と [wasm-pack](https://github.com/wasm-bindgen/wasm-pack) を用意してください。`rust-toolchain.toml` で Rust stable と `wasm32-unknown-unknown` ターゲットを指定しています。

```sh
git clone https://github.com/olcatec/ce-trainer.git
cd ce-trainer
npm ci
npm run dev
```

[http://localhost:9000/](http://localhost:9000/) を開きます。起動時にシナリオの検査と WebAssembly のビルドが走ります。Windows でリンカーが日本語のパスを扱えない場合は、環境変数 `CARGO_TARGET_DIR` に英数字の出力先を指定してください。

```sh
npm run build
npm run format:check
npm run lint
npm run typecheck
npm test
cargo test
```

PWA はビルドした配布物で動きます。[オフライン学習の仕様と確認手順](docs/specs/offline-learning.md) も参照してください。

## 構成と配布

| ディレクトリ      | 内容                                         |
| ----------------- | -------------------------------------------- |
| `crates/sim-*`    | シミュレーションのコア（Rust → WebAssembly） |
| `apps/web/`       | UI（Astro、Vue 3、TypeScript、Tailwind CSS） |
| `apps/functions/` | Firebase Functions                           |
| `scenarios/`      | 架空の症例と課題（YAML）                     |
| `docs/`           | 設計、モデルの式と出典、仕様、運用手順       |

[設計の考え方](docs/architecture/foundations.md) と [Firebase Hosting への配布手順](docs/operations/release.md) を公開しています。CI/CD には Google Cloud Build を利用する予定です。

## 報告と貢献

[不具合・医学モデルの指摘・機能提案](https://github.com/olcatec/ce-trainer/issues/new/choose) を歓迎します。医学モデルの指摘には根拠となる資料を添えてください。患者データは匿名化済みでも投稿しないでください。

- [貢献の手引き](CONTRIBUTING.md) と [行動規範](.github/CODE_OF_CONDUCT.md)
- [セキュリティ上の問題を非公開で報告する方法](.github/SECURITY.md)

## ライセンス

- コードは [GNU AGPL-3.0-only](LICENSE) で公開しています。
- シナリオ・教材・文書（`scenarios/`、`docs/`）には [CC BY-SA 4.0](LICENSE-CONTENT) を適用します。
- BodyParts3D を加工した解剖素材には CC BY 4.0 を適用します。[出典と加工内容](apps/web/src/sim/shared/xray/assets/NOTICE.md) を参照してください。
- 臨床工学技士.com のロゴ（`apps/web/public/images/brand/`）は株式会社オルカテックが運営するサイトのロゴで、上のライセンスの対象外です。このサイトから臨床工学技士.com へのリンクのためだけに置いています。
