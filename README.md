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
    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.2.0
    secrets:
      NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

`secrets:` は常にこの形で書いておく。呼ぶ側に `NPM_TOKEN` の secret が無ければ空で渡るので、そのときは trusted publishing (OIDC) で出る。`secrets: inherit` にせず明示で渡すのは、他の secret を渡さないため。

版は `@vX.Y.Z` のタグで指定する。

### 振る舞い

- `package.json` の `name@version` が未公開なら `npm publish --access public` する。初回以外はトークンを使わず、trusted publishing で provenance が付く。`NPM_TOKEN` を渡したときも npm CLI はまず OIDC を試し、使えなければトークンを使う
- 版がプレリリース (`0.2.0-next.0` のように `-` を含む) なら dist-tag `next` に出し、`latest` は動かさない。それ以外は `latest` に出す
- 公開済みなら何もしない
- 未公開かどうかを確かめる `npm view` が、E404 以外のエラー (ネットワークなど) で失敗したときは、publish もスキップもせずに job を失敗させる

### 呼ぶ側の前提

- `permissions` に `contents: read` と `id-token: write` を与える。呼ばれる側にも書いてあるが、呼ぶ側でも与えないと OIDC トークンが取れない
- npmjs.com の Trusted Publisher に、呼ぶ側のリポジトリと、呼ぶ側のワークフローのファイル名 (例の `publish.yml`) を登録する。このリポジトリの `npm-publish.yml` ではない
- Trusted Publisher の allowed actions に `npm publish` を付ける。付けないと publish が 403 で失敗する
- `package.json` の `repository.url` が、呼ぶ側のリポジトリと完全に一致していること (例: `git+https://github.com/nagiyu/<リポジトリ名>.git`)。provenance の照合に使われ、食い違うと publish が失敗する
- ビルドは `package.json` の lifecycle script (`prepack` など。`npm publish` が実行する) で行う。この workflow はビルドしない
- Node 26 / npm 11 で動くこと

### 初回の publish

まだ無いパッケージには、npmjs.com で Trusted Publisher を登録できない。初回だけ、一時的なトークンで出してから登録する。

1. npmjs.com で publish できる一時的なトークン (granular access token。期限は短くする) を作り、呼ぶ側のリポジトリの secret `NPM_TOKEN` に置く
2. `master` に入れて publish する
3. npmjs.com でそのパッケージの Trusted Publisher に、呼ぶ側のリポジトリと、呼ぶ側のワークフローのファイル名を登録し、allowed actions に `npm publish` を付ける
4. secret `NPM_TOKEN` とトークンを消す

呼ぶ側の `publish.yml` は書き換えない。secret が無くなれば、以降は OIDC で出る。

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
