<!-- nagiyu-template から作ったリポジトリの README の雛形。リポジトリ名と説明を書き換えて使う -->

# リポジトリ名

<!-- このリポジトリが何かを書く -->

運用ルール・skill・agent・docs の正本は [nagiyu-platform](https://github.com/nagiyu/nagiyu-platform) にある。

## 作った直後にやること

<!-- やり終えたら、この節は消す -->

### GitHub の設定

- Settings → General
  - Default branch を `develop` にする
  - Pull Requests → Automatically delete head branches を ON にする
- Settings → Rules → Rulesets で、ブランチの保護を設定する

### ファイル

- `README.md` の、リポジトリ名と説明を書き換える
- `CLAUDE.md` の「このリポジトリ固有のこと」を埋める
- `CODEOWNERS` を見直す
- 必要に応じて、`.github/pull_request_template.md` にそのリポジトリ向けの項目を足す

## ブランチとリリース

- 既定のブランチは `develop`。作業ブランチから `develop` へ PR で入れる
- リリースがあるリポジトリは、`develop` から `release/vX.Y.Z` を切って版を上げ、`master` へ PR を出す。`master` に入ったら、版が変わったものをリリースする
- 考え方は nagiyu-platform の [ブランチの規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/branching.md) と同じ

## ライセンス

MIT と Apache-2.0 のどちらかを選んで使える (`MIT OR Apache-2.0`)。

- [MIT License](./MIT_LICENSE)
- [Apache License 2.0](./Apache_LICENSE)
