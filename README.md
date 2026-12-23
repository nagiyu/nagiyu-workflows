# nagiyu-workflows

nagiyu の各リポジトリが共通で使う reusable workflow と composite action を置くリポジトリ。

運用ルール・skill・agent・docs の正本は [nagiyu-platform](https://github.com/nagiyu/nagiyu-platform) にある。

この README は、呼ぶ側の書き方の例と、呼ぶ側の前提を書く。各部品の振る舞いと理由は、`docs/` の文書 (公開先は下の「docs のサイト」) にある。

## npm-publish.yml

呼ぶ側リポジトリの `package.json` を対象に、npmjs.com へ publish する。既定ではルートのパッケージを出す。振る舞いと理由は [docs/npm-publish.md](docs/npm-publish.md) にある。

| input | 既定 | 意味 |
|---|---|---|
| `working-directory` | `.` | 出すパッケージのディレクトリ。呼ぶ側のリポジトリのルートからの相対パスで書く (例: `packages/toolchain`)。`npm ci`・版の確かめ・`npm publish` をすべてこのディレクトリで動かす |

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
    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.11.0
    secrets:
      NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

`secrets:` は常にこの形で書いておく。呼ぶ側に `NPM_TOKEN` の secret が無ければ空で渡るので、そのときは trusted publishing (OIDC) で出る。`secrets: inherit` にはしない。

版は `@vX.Y.Z` のタグで指定する。

ルート以外のディレクトリのパッケージを出すときは、`with:` で指定する。

```yaml
jobs:
  publish:
    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.11.0
    with:
      working-directory: packages/toolchain
    secrets:
      NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

### 呼ぶ側の前提

- `permissions` に `contents: read` と `id-token: write` を与える。呼ばれる側にも書いてあるが、呼ぶ側でも与えないと OIDC トークンが取れない
- npmjs.com の Trusted Publisher に、呼ぶ側のリポジトリと、呼ぶ側のワークフローのファイル名 (例の `publish.yml`) を登録する。このリポジトリの `npm-publish.yml` ではない
- Trusted Publisher の allowed actions に `npm publish` を付ける。付けないと publish が 403 で失敗する
- `package.json` の `repository.url` が、呼ぶ側のリポジトリと完全に一致していること (例: `git+https://github.com/nagiyu/<リポジトリ名>.git`)。provenance の照合に使われ、食い違うと publish が失敗する。ルート以外のディレクトリのパッケージでも、URL はリポジトリのものを書く
- `working-directory` で `npm ci` が通ること。そのディレクトリに `package-lock.json` を置くか、ルートの npm workspaces に含める
- ビルドは `package.json` の lifecycle script (`prepack` など。`npm publish` が実行する) で行う。この workflow はビルドしない
- Node 26 / npm 11 で動くこと

### 初回の publish

まだ無いパッケージには、npmjs.com で Trusted Publisher を登録できない。初回だけ、一時的なトークンで出してから登録する。

1. npmjs.com で publish できる一時的なトークン (granular access token。期限は短くする) を作り、呼ぶ側のリポジトリの secret `NPM_TOKEN` に置く
2. `master` に入れて publish する
3. npmjs.com でそのパッケージの Trusted Publisher に、呼ぶ側のリポジトリと、呼ぶ側のワークフローのファイル名を登録し、allowed actions に `npm publish` を付ける
4. secret `NPM_TOKEN` とトークンを消す

呼ぶ側の `publish.yml` は書き換えない。secret が無くなれば、以降は OIDC で出る。

## docs-sources (composite action)

呼ぶ側の docs の配置とリンクと、文書が出典のコードに追従しているかを検査し、結果を PR のコメントに書く。検査することと理由は [docs/docs-sources.md](docs/docs-sources.md) にある。

action は、検査する `docs-sources` と、PR にコメントを書く `docs-sources-comment` の 2 つに分かれている。

v0.5.0 までは reusable workflow (`.github/workflows/docs-sources.yml`) だった。それより後の版に上げるときは、下の例のとおりに書き換える。v0.8.0 より後の版に上げるときは、`<docs-dir>/layout.json` を置く (下の「配置の定義」)。

呼ぶ側の `.github/workflows/docs-sources.yml` の例:

```yaml
name: docs-sources
on:
  pull_request:
    branches: [develop, master]
permissions:
  contents: read
  pull-requests: write
jobs:
  check:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    outputs:
      body: ${{ steps.check.outputs.body }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/docs-sources@v0.11.0

  comment:
    runs-on: ubuntu-latest
    needs: check
    # 検査が落ちたときもコメントする
    if: ${{ always() && needs.check.outputs.body != '' }}
    permissions:
      pull-requests: write
    steps:
      - uses: nagiyu/nagiyu-workflows/.github/actions/docs-sources-comment@v0.11.0
        with:
          body: ${{ needs.check.outputs.body }}
```

`integration` ブランチを使うリポジトリは、`branches` に `'integration/**'` を足す。docs が `docs` 以外にあるときは、`docs-sources` に `with:` で `docs-dir` を渡す。

```yaml
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/docs-sources@v0.11.0
        with:
          docs-dir: packages/foo/docs
```

同じ PR の古い run を打ち切りたいときは、呼ぶ側で `concurrency` を付ける。

### 呼ぶ側の前提

- 検査の job に `contents: read`、コメントの job に `pull-requests: write` を与える
- 検査の job で、先に呼ぶ側のリポジトリを checkout する。`docs-sources` は setup-node を使わず、ランナーの Node で動く
- fork からの PR ではトークンが読み取り専用になり、コメントは書けない。コメントの失敗では検査の結果を変えないので、検査そのものは通る

### 配置の定義 (layout.json)

`<docs-dir>/layout.json` に、文書を置ける場所を `docs-dir` からの相対パスのパターンで並べる。

```json
{
  "patterns": [
    "README.md",
    "requirements/<name>.md",
    "specs/<name>.md"
  ]
}
```

| キー | 必須 | 意味 |
|---|---|---|
| `patterns` | ○ | 文書を置ける場所。`<name>` のような `<小文字>` は、`/` を含まない 1 文字以上に当たる。それ以外の文字は、そのまま当てる |
| `placeholders` | | プレースホルダの名前から、リポジトリのルートからの相対パスのディレクトリへの対応。`{"service": "services"}` なら、`<service>` に当たった名前のディレクトリが `services/` の下に無い文書を落とす |
| `template` | | 雛形の場所 (`services/_template` など)。`placeholders` のディレクトリにこの名前が無くても落とさない。雛形の文書は、配置とリンクだけを検査し、frontmatter は書き方の見本として検査しない |

ほかのキー (`labels` など) は、検査では読まない。

### 文書の frontmatter

```yaml
---
sources:
  - src/api/client.ts
  - src/api/types.ts
sources_hash: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
---
```

出典が無い文書は `sources: []` だけを書く (`sources_hash` は書けない)。

### sources_hash の更新

`sources` のコードを変えたり、`sources` を足したりしたら、push の前に、文書の本文が今のコードと合っているかを見直し、必要なら直したうえで、手元でハッシュを計算して `sources_hash` に書く。確かめずに値だけ書き換えると、検査が意味を失う。

計算は、リポジトリのルートで `sources` のパスを引数に渡す。パスの順は問わない。action と同じ値が出る。

```sh
node -e "const c=require('node:crypto'),f=require('node:fs');const h=c.createHash('sha256');for(const p of process.argv.slice(1).sort())h.update(p+'\n'+f.readFileSync(p,'utf8').replace(/\r\n/g,'\n'));console.log(h.digest('hex'))" src/api/client.ts src/api/types.ts
```

エラーと PR のコメントに出る「今のコードのハッシュ」は、検査が落ちたときの確かめに使う。

## npm-weekly-check (composite action)

呼ぶ側のリポジトリの中の npm プロジェクトごとの依存の古さと脆弱性と、このリポジトリへの参照の古さと、CI の共通のイメージ (`ghcr.io/nagiyu/nagiyu-platform/ci`) のタグの古さを調べて、報告することがあれば、呼んだリポジトリに Issue を立てる。

調べることと Issue の立て方、理由は [docs/npm-weekly-check.md](docs/npm-weekly-check.md) にある。

action は、調べる `npm-weekly-check` と、Issue を立てる `npm-weekly-check-issue` の 2 つに分かれている。

v0.5.0 までは reusable workflow (`.github/workflows/npm-weekly-check.yml`) だった。それより後の版に上げるときは、下の例のとおりに書き換える。

呼ぶ側の `.github/workflows/npm-weekly-check.yml` の例:

```yaml
name: npm-weekly-check
on:
  schedule:
    # 毎週土曜日 3:17 JST (金曜日 18:17 UTC)
    - cron: '17 18 * * 5'
  workflow_dispatch:
permissions:
  contents: read
  issues: write
jobs:
  check:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      issues: read
    outputs:
      title: ${{ steps.check.outputs.title }}
      body: ${{ steps.check.outputs.body }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check@v0.11.0

  issue:
    runs-on: ubuntu-latest
    needs: check
    if: ${{ needs.check.outputs.title != '' }}
    permissions:
      issues: write
    steps:
      - uses: nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check-issue@v0.11.0
        with:
          title: ${{ needs.check.outputs.title }}
          body: ${{ needs.check.outputs.body }}
```

schedule の workflow は、リポジトリの既定のブランチ (develop) の内容で動く。

Node の版を書いたファイルが `.nvmrc` 以外のときは、`npm-weekly-check` に `with:` で渡す。

```yaml
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check@v0.11.0
        with:
          node-version-file: .node-version
```

### 呼ぶ側の前提

- 調べる job に `contents: read` と、既存の Issue を探すための `issues: read`、Issue を立てる job に `issues: write` を与える。Issue を立てる job は、マイルストーンの読み取りと付与にも `issues: write` を使う
- 調べる job で、先に呼ぶ側のリポジトリを checkout する
- 調べたい npm プロジェクトは、それぞれ `package.json` と `package-lock.json` を持つ
- Node の版を書いたファイルがある。既定は `.nvmrc`。すべてのプロジェクトを、この版で調べる
- 調べる job から `ghcr.io` へ匿名で通信できる。CI の共通のイメージのタグの一覧を GHCR から取る。届かなければ、取得失敗を知らせる Issue が立つ (前の週の Issue が open のまま残っていれば立たない)

## weekly-exploratory-test (composite action)

探索的テスト (サービスをローカルで起動し、ブラウザで触って不具合を拾う) の Issue を、呼んだリポジトリに週 1 本立てる。サービスごとに違うこと (起動の手順と勘所、偽のサーバー) は、呼ぶ側の `.claude/skills/exploratory-test/SKILL.md` に持つ。Issue の立て方と理由は [docs/weekly-exploratory-test.md](docs/weekly-exploratory-test.md) にある。

action は、探す `weekly-exploratory-test` と、Issue を立てる `weekly-exploratory-test-issue` の 2 つに分かれている。

呼ぶ側の `.github/workflows/weekly-exploratory-test.yml` の例:

```yaml
name: weekly-exploratory-test
on:
  schedule:
    # 毎週土曜日 3:17 JST (金曜日 18:17 UTC)
    - cron: '17 18 * * 5'
  workflow_dispatch:
permissions:
  contents: read
  issues: write
jobs:
  check:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      issues: read
    outputs:
      title: ${{ steps.check.outputs.title }}
      body: ${{ steps.check.outputs.body }}
    steps:
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/weekly-exploratory-test@v0.11.0

  issue:
    runs-on: ubuntu-latest
    needs: check
    if: ${{ needs.check.outputs.title != '' }}
    permissions:
      issues: write
    steps:
      - uses: nagiyu/nagiyu-workflows/.github/actions/weekly-exploratory-test-issue@v0.11.0
        with:
          title: ${{ needs.check.outputs.title }}
          body: ${{ needs.check.outputs.body }}
```

### 呼ぶ側の前提

- 探す job に、既存の Issue を探すための `issues: read` と、探索するブランチを選ぶ (ブランチの一覧と develop との比較を読む) ための `contents: read`、Issue を立てる job に `issues: write` を与える。checkout は要らない
- 探索の手順を、`.claude/skills/exploratory-test/SKILL.md` に置く

## node-version (composite action)

Node のメジャー版が、基準のファイル (`.node-version`)・Dockerfile のベースイメージ・CDK の Lambda のランタイムの指定でそろっているかを検査し、食い違えば失敗する。検査することと理由は [docs/node-version.md](docs/node-version.md) にある。

呼ぶ側の `.github/workflows/node-version.yml` の例:

```yaml
name: node-version
on:
  pull_request:
    branches: [develop, master]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: nagiyu/nagiyu-workflows/.github/actions/node-version@v0.11.0
```

基準のファイルが `.node-version` 以外のときや、検査をリポジトリの一部に絞るときは、`with:` で渡す。

```yaml
      - uses: nagiyu/nagiyu-workflows/.github/actions/node-version@v0.11.0
        with:
          node-version-file: .nvmrc
          directory: infra
```

### 呼ぶ側の前提

- 先に呼ぶ側のリポジトリを checkout する。`node-version` は setup-node を使わず、ランナーの Node と `git` で動く

## サービスのデプロイの部品 (composite action)

サービスのデプロイと検査で使う composite action (`build-docker-image`、`push-ecr-image`、`health-check`、`get-stack-output`) を、`.github/actions/<名前>` に置く。呼ぶ側は、自分のワークフローのステップから、このリポジトリのタグを付けて呼ぶ。それぞれの振る舞いは [docs/deploy-actions.md](docs/deploy-actions.md) にある。

入力と出力は、各フォルダの `action.yml` にある。

呼ぶ側のステップの例:

```yaml
      - name: Get repository URI
        id: ecr
        uses: nagiyu/nagiyu-workflows/.github/actions/get-stack-output@v0.11.0
        with:
          stack-name: my-service-ecr-dev
          output-key: RepositoryUri

      - name: Build and push image
        uses: nagiyu/nagiyu-workflows/.github/actions/push-ecr-image@v0.11.0
        with:
          repository-uri: ${{ steps.ecr.outputs.value }}
          dockerfile: web/Dockerfile
          tags: |
            ${{ github.sha }}
            latest

      - name: Health check
        uses: nagiyu/nagiyu-workflows/.github/actions/health-check@v0.11.0
        with:
          base-url: https://example.nagiyu.com
```

### 呼ぶ側の前提

- イメージのビルドのコンテキストは、作業ディレクトリ (呼ぶ側のリポジトリのルート) になる。`dockerfile` もそこからの相対で書く
- `build-docker-image` と `push-ecr-image` は、ランナーの `aws` と `docker` を使う。AWS の認証情報は、呼ぶ側が先に用意する (`aws-actions/configure-aws-credentials` など)。public ECR のログインには `ecr-public:GetAuthorizationToken` と `sts:GetServiceBearerToken` が要るが、無くてもビルドは続く
- `get-stack-output` は `cloudformation:DescribeStacks` を使う

## dev のロック (composite action)

サービスのデプロイのワークフローから呼び、dev 環境をブランチ単位のロックで排他する。振る舞いと理由は [docs/dev-lock.md](docs/dev-lock.md) にある。

| action | すること |
|---|---|
| `dev-lock-pr` | デプロイの対象の PR を引く。push では先頭のコミットをマージコミットに持つ PR を探し、無ければ `found` を `false` にして成功で終わる。手動実行では入力の PR 番号を使う |
| `dev-lock` | ロックを取る。ほかのブランチのロックがあれば、どのブランチのどの PR が持っているかを出し、`deploy` を `false` にして成功で終わる。develop で走るときは、先にマージ元のロックをすべて消す。`hold-only` では、デプロイせずに自分の PR のロックを持ち越しに付け替える |
| `dev-lock-current` | dev に載せたブランチとコミットを `{リポジトリ名}/current` に書く |

入力と出力は、各フォルダの `action.yml` にある。

呼ぶ側の `.github/workflows/deploy-dev.yml` の例:

```yaml
name: deploy-dev
on:
  push:
    branches: [develop, 'integration/**']
  workflow_dispatch:
    inputs:
      pr-number:
        description: デプロイの対象の PR 番号
        required: true
      hold:
        description: ロックを持ち越しにする
        type: boolean
        default: false
      hold-only:
        description: デプロイせずに、ロックを持ち越しに付け替えるだけにする
        type: boolean
        default: false
permissions:
  contents: read
  pull-requests: read
  id-token: write
# ロックの判定と書き込みを、リポジトリの中で直列にする
concurrency:
  group: deploy-dev
  cancel-in-progress: false
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - id: pr
        uses: nagiyu/nagiyu-workflows/.github/actions/dev-lock-pr@v0.11.0
        with:
          pr-number: ${{ inputs.pr-number }}

      - if: ${{ steps.pr.outputs.found == 'true' }}
        uses: actions/checkout@v7
        with:
          persist-credentials: false

      # (AWS の認証情報を用意する手順)

      - id: lock
        if: ${{ steps.pr.outputs.found == 'true' }}
        uses: nagiyu/nagiyu-workflows/.github/actions/dev-lock@v0.11.0
        with:
          bucket: <ロックのバケット>
          pr-number: ${{ steps.pr.outputs.pr-number }}
          hold: ${{ inputs.hold || false }}
          hold-only: ${{ inputs.hold-only || false }}
          merged-from: ${{ steps.pr.outputs.head-ref }}

      # (デプロイの手順。どの step にも if: ${{ steps.lock.outputs.deploy == 'true' }} を付ける)

      - if: ${{ steps.lock.outputs.deploy == 'true' }}
        uses: nagiyu/nagiyu-workflows/.github/actions/dev-lock-current@v0.11.0
        with:
          bucket: <ロックのバケット>
```

### 呼ぶ側の前提

- `concurrency` で、ロックを取ってから載っているものを書くまでを、リポジトリの中で直列にする。`dev-lock` は、自分では排他しない
- `dev-lock-pr` には `pull-requests: read` を与える。checkout は要らない
- `dev-lock` と `dev-lock-current` は、ランナーの `aws` を使う。AWS の認証情報は、呼ぶ側が先に用意する。ロックのバケットへの `s3:ListBucket`・`s3:PutObject`・`s3:DeleteObject` が要る
- `merged-from` は、常に `dev-lock-pr` の `head-ref` を渡してよい。マージ元のロックを消すのは、develop で走るときだけである
- デプロイの手順と `dev-lock-current` は、`dev-lock` の `deploy` が `true` のときだけ走らせる。ほかのブランチのロックで止まったときも、`hold-only` のときも、`dev-lock` は成功で終わり、`deploy` を `false` で返す

## スクリプトの確かめ方

action のスクリプトの単体テストは `test/` にあり、依存なしで動く。

```sh
node --test test/*.test.mjs
```

CI (`.github/workflows/ci.yml`) は、単体テストに加えて、`docs-sources`・`npm-weekly-check`・`node-version` を `test/fixtures/` の見本に対して動かし、`weekly-exploratory-test` をこのリポジトリに対して動かす (Issue は立てない)。dev のロックの部品は、PR を引く部分をその PR に対して動かし、S3 の代わりに偽の `aws` (`test/fixtures/dev-lock/bin/aws`) を使って動かす。

## docs のサイト

`docs/` の文書を、VitePress のサイト (`docs-site/`) で、このリポジトリの GitHub Pages に公開する。公開先は `https://nagiyu.github.io/nagiyu-workflows/`。サイトの形は、nagiyu-package-template と同じである。

- PR では、`.github/workflows/ci.yml` の `docs-site` ジョブが、サイトの lint・整形・テスト・型・ビルドを確かめる。文書が `docs/layout.json` の配置に当たらないと、ビルドが落ちる
- PR では、`.github/workflows/docs-sources.yml` が、このリポジトリの docs を `docs-sources` で検査する。呼ぶ側と違い、タグではなく PR の中の action を呼ぶ
- `develop` への push で、`.github/workflows/docs-pages-deploy.yml` が公開する
- `docs-site/` は、ルートとは別の npm プロジェクトである。手元で見るときは、`docs-site/` で `npm ci` と `npm run dev` を実行する

## tag.yml

`master` に push されたら、`VERSION` の版でタグ `vX.Y.Z` を付ける。振る舞いは [docs/tag.md](docs/tag.md) にある。

## ブランチとリリース

ブランチの扱いとリリースの流れ (版の `integration/vX.Y.Z` → `develop` → `master`) は、nagiyu-platform の [ブランチの規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/branching.md) と [リリースの規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/release.md) に従う。このリポジトリで違う点は次のとおり。

- 版は `VERSION` に持つ。リリースのときに、版の integration の上で上げる。あわせて、この README の呼ぶ側の例の `uses:` の版も、すべて同じ版に上げる
- `master` に入ると、[tag.yml](#tagyml) がタグ `vX.Y.Z` を付ける。呼ぶ側は、このタグで版を指定する

## ライセンス

MIT と Apache-2.0 のどちらかを選んで使える (`MIT OR Apache-2.0`)。

- [MIT License](./MIT_LICENSE)
- [Apache License 2.0](./Apache_LICENSE)
