# ce-trainer

臨床工学技士のための学習シミュレータ集です。実機や患者に触れずに、手技の判断を繰り返し練習できます。

> **教育用です。医療機器ではありません。** 診療の判断には使わないでください。
> 特定のメーカー・製品の画面や動作を模したものではありません。

_Learning simulators for clinical engineers (Japan): a pacemaker programmer, a mechanical ventilator and coronary angiography with IVUS/OCT. Simulation cores are written in Rust and compiled to WebAssembly; the site is Astro with Vue 3 islands. For education only — not a medical device. UI and scenarios are in Japanese for now._

## シミュレータ

|                        | 状態     | 練習できること                                                                                                                 |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| ペースメーカーマスター | 公開中   | 心内心電図とマーカーから調律と問題点を見分ける・閾値と波高のテスト・設定の変更(症例 29 本)                                     |
| 人工呼吸器マスター     | 監修待ち | 波形・測定値・血液ガス・機器の点検から問題を見分け、換気設定を変える(症例 24 本・基礎の課題 22 本。監修の後まで本番に出さない) |
| アンギオ(IVUS・OCT)    | 予定     | 狭窄の区域の判定・計測・治療計画                                                                                               |

## 構成

```
crates/      シミュレーションのコア(Rust → WebAssembly)
apps/web/    画面(Astro・Vue 3・TypeScript・Tailwind)
scenarios/   シナリオ(YAML)
docs/        設計・モデルの式と出典・仕様
```

設計の考え方は [docs/architecture/foundations.md](docs/architecture/foundations.md) にあります。

## 開発

必要なもの: Node.js 24・Rust(stable・`wasm32-unknown-unknown` ターゲット)。

```sh
npm install
npm run dev        # 画面を開発サーバーで開く
npm run build      # 画面をビルドする
npm run lint
npm test
```

コアのテストは `cargo test`、WebAssembly のビルドは `npm run build:wasm` です。

## リリース

テスト系と本番(https://apps.clinicalengineer.jp)へは Cloud Build で配ります(構成はこれから)。手順は [docs/operations/release.md](docs/operations/release.md)、変更は [CHANGELOG.md](CHANGELOG.md) にあります。

## 貢献

[CONTRIBUTING.md](CONTRIBUTING.md) を読んでください。モデルの誤りの指摘(出典つき)を特に歓迎します。

## ライセンス

- コード: [GNU AGPL-3.0](LICENSE)
- シナリオ・教材・文書(`scenarios/`・`docs/`): [CC BY-SA 4.0](LICENSE-CONTENT)
- 臨床工学技士.com のロゴ(`apps/web/public/images/brand/`)は株式会社オルカテックが運営するサイトのロゴで、上のライセンスの対象外です。このサイトから臨床工学技士.com へのリンクのためだけに置いています。
