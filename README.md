# nagiyu-workflows

nagiyu の共通パッケージが npm へ publish するための reusable workflow を置くリポジトリ。

運用ルール・skill・agent・docs の正本は [nagiyu-platform](https://github.com/nagiyu/nagiyu-platform) にある。

## npm-publish.yml

呼ぶ側リポジトリのルートの `package.json` を対象に、npmjs.com へ publish する。1 パッケージ 1 リポジトリの前提で、input はない。

呼ぶ側の `.github/workflows/publish.yml` の例:

```yaml
name: publish
on:
  push:
    branches: [master]
permissions:
  contents: read
  id-token: write
jobs:
  publish:
    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.1.0
```

版は `@vX.Y.Z` のタグで指定する。

### 振る舞い

- `package.json` の `name@version` が未公開なら `npm publish --access public` する。トークンは使わず、trusted publishing で provenance が付く
- 公開済みなら何もしない
- 未公開かどうかを確かめる `npm view` が、E404 以外のエラー (ネットワークなど) で失敗したときは、publish もスキップもせずに job を失敗させる

### 呼ぶ側の前提

- `permissions` に `contents: read` と `id-token: write` を与える。呼ばれる側にも書いてあるが、呼ぶ側でも与えないと OIDC トークンが取れない
- npmjs.com の Trusted Publisher に、呼ぶ側のリポジトリと、呼ぶ側のワークフローのファイル名 (例の `publish.yml`) を登録する。このリポジトリの `npm-publish.yml` ではない
- `package.json` の `repository` が、呼ぶ側のリポジトリと一致していること (provenance の照合に要る)
- ビルドは `package.json` の lifecycle script (`prepack` など。`npm publish` が実行する) で行う。この workflow はビルドしない
- Node 24 / npm 11 で動くこと

## tag.yml

`master` に push されたら、`VERSION` の版でタグ `vX.Y.Z` を付ける。タグが既にあれば何もしない (別のコミットを指していても付け替えない)。

## ブランチとリリース

- 既定のブランチは `develop`。作業ブランチから `develop` へ PR で入れて溜める
- リリースするときは、`develop` から `release/vX.Y.Z` を切って `VERSION` を上げ、`master` へ PR を出す。`master` に入るとタグ `vX.Y.Z` が付く
- 考え方は nagiyu-platform の [ブランチの規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/branching.md) と同じ

## ライセンス

MIT と Apache-2.0 のどちらかを選んで使える (`MIT OR Apache-2.0`)。

- [MIT License](./MIT_LICENSE)
- [Apache License 2.0](./Apache_LICENSE)
