# nagiyu-workflows

nagiyu の各リポジトリが共通で使う reusable workflow と composite action を置くリポジトリ。

運用ルール・skill・agent・docs の正本は [nagiyu-platform](https://github.com/nagiyu/nagiyu-platform) にある。

## npm-publish.yml

呼ぶ側リポジトリの `package.json` を対象に、npmjs.com へ publish する。既定ではルートのパッケージを出す。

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
    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.9.0
    secrets:
      NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

`secrets:` は常にこの形で書いておく。呼ぶ側に `NPM_TOKEN` の secret が無ければ空で渡るので、そのときは trusted publishing (OIDC) で出る。`secrets: inherit` にせず明示で渡すのは、他の secret を渡さないため。

版は `@vX.Y.Z` のタグで指定する。

ルート以外のディレクトリのパッケージを出すときは、`with:` で指定する。

```yaml
jobs:
  publish:
    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.9.0
    with:
      working-directory: packages/toolchain
    secrets:
      NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

### 振る舞い

- `working-directory` の `package.json` の `name@version` が未公開なら `npm publish --access public` する。初回以外はトークンを使わず、trusted publishing で provenance が付く。`NPM_TOKEN` を渡したときも npm CLI はまず OIDC を試し、使えなければトークンを使う
- 版がプレリリース (`0.2.0-next.0` のように `-` を含む) なら dist-tag `next` に出し、`latest` は動かさない。それ以外は `latest` に出す
- 公開済みなら何もしない
- 未公開かどうかを確かめる `npm view` が、E404 以外のエラー (ネットワークなど) で失敗したときは、publish もスキップもせずに job を失敗させる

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

呼ぶ側の docs の配置とリンクと、文書が出典のコードに追従しているかを検査する。文書はコードの写しになりうるため、frontmatter の `sources` に挙げたファイルのハッシュで、文書を書いたときからコードが変わっていないかを確かめる。PR にはコメントを 1 つだけ持ち、毎回書き換える。

action は 2 つに分かれている。書き込みの権限を、検査の job から切り離すため。

| action | すること |
|---|---|
| `docs-sources` | 作業ディレクトリ (呼ぶ側のリポジトリのルート) の docs を検査し、問題があれば失敗する。失敗しても、出力 `body` (PR のコメントの本文) は返す |
| `docs-sources-comment` | `docs-sources` の `body` を、PR のコメントとして作るか書き換える。PR 以外のイベントでは何もしない |

v0.5.0 までは reusable workflow (`.github/workflows/docs-sources.yml`) だった。それより後の版に上げるときは、下の例のとおりに書き換える。v0.8.0 より後の版に上げるときは、`<docs-dir>/layout.json` を置く (下の「配置の定義」)。

`docs-dir` 配下を再帰的にたどり、すべての `.md` を次のとおり検査する。

- `<docs-dir>/layout.json` が必須。文書は、その `patterns` のどれかに当たる場所に置く
- 相対リンク (画像を含む) は、リンク先が実在し、`docs-dir` の中にある。`/` で始まるリンクは、リポジトリのルートから解決する。外部の URL、`#` だけのアンカー、コードブロックとコード表記の中は見ない
- frontmatter が必須。使えるキーは `sources`、`sources_hash`、`unimplemented` だけ
- `sources` は必須の配列。出典が無い文書は `sources: []` と書く
- `sources` が空でなければ `sources_hash` が必須。空なら `sources_hash` は書けない
- `sources` のパスはリポジトリのルートからの相対で、実在するファイルだけを書く。glob (`*?{}`) は書けない
- `sources_hash` が、今のコードから計算したハッシュと一致する
- `unimplemented` は `true` のときだけ書ける。PR の向き先が `develop` か `master` のときは `unimplemented: true` もエラーにする

`docs-dir` の外へのリンクを落とすのは、docs だけを公開する先でリンクが壊れないようにするため。docs の外のファイルは、パスをコード表記で書く。`layout.json` の形とハッシュの計算は nagiyu-platform と同じなので、文書をリポジトリ間で移しても値はそのまま通る。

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
        uses: nagiyu/nagiyu-workflows/.github/actions/docs-sources@v0.9.0

  comment:
    runs-on: ubuntu-latest
    needs: check
    # 検査が落ちたときもコメントする
    if: ${{ always() && needs.check.outputs.body != '' }}
    permissions:
      pull-requests: write
    steps:
      - uses: nagiyu/nagiyu-workflows/.github/actions/docs-sources-comment@v0.9.0
        with:
          body: ${{ needs.check.outputs.body }}
```

`integration` ブランチを使うリポジトリは、`branches` に `'integration/**'` を足す。docs が `docs` 以外にあるときは、`docs-sources` に `with:` で `docs-dir` を渡す。

```yaml
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/docs-sources@v0.9.0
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

`sources` のコードを変えたり、`sources` を足したりすると、検査が落ちる。エラーと PR のコメントに「今のコードのハッシュ」が出るので、文書の本文が今のコードと合っているかを見直し、必要なら直したうえで、その値を `sources_hash` に書く。確かめずに値だけ書き換えると、検査が意味を失う。

手元で計算するときは、リポジトリのルートで `sources` のパスを引数に渡す。パスの順は問わない。action と同じ値が出る。

```sh
node -e "const c=require('node:crypto'),f=require('node:fs');const h=c.createHash('sha256');for(const p of process.argv.slice(1).sort())h.update(p+'\n'+f.readFileSync(p,'utf8').replace(/\r\n/g,'\n'));console.log(h.digest('hex'))" src/api/client.ts src/api/types.ts
```

## npm-weekly-check (composite action)

呼ぶ側のリポジトリの中の npm プロジェクトごとの依存の古さと脆弱性と、このリポジトリへの参照の古さを調べて、報告することがあれば、呼んだリポジトリに Issue を立てる。

action は 2 つに分かれている。書き込みの権限を、依存を入れて調べる job から切り離すため。

| action | すること |
|---|---|
| `npm-weekly-check` | 既存の Issue を探し、無ければ依存と参照を調べて、Issue のタイトルと本文を出力 (`should-create`、`title`、`body`) に返す。報告することが無ければ、`title` と `body` は空 |
| `npm-weekly-check-issue` | `npm-weekly-check` の `title` と `body` で、ラベル `claude` を付けた Issue を立てる |

v0.5.0 までは reusable workflow (`.github/workflows/npm-weekly-check.yml`) だった。それより後の版に上げるときは、下の例のとおりに書き換える。

- リポジトリの中の、`package-lock.json` のあるディレクトリ (ルートと `infra/` など) を npm プロジェクトとして、それぞれで調べる。`node_modules` の中は見ない。Issue の件数の表は、プロジェクトごとに列を分ける
- `npm audit` で脆弱性の件数 (Critical / High / Moderate / Low) と、Critical と High のパッケージ名を集める
- `npm outdated` で更新できるパッケージの件数と、major 更新のあるパッケージ名を集める。`@nagiyu/*` は別の節に分け、壊れる更新 (メジャーが違う、または 0.x でマイナーが違う) かを添える
- 呼ぶ側の `.github/workflows/` にある、このリポジトリへの `uses:` の参照のうち、このリポジトリの最新のタグより古い `vX.Y.Z` を集める。壊れる更新かを `@nagiyu/*` と同じ決め方で添える。`vX.Y.Z` でない参照 (ブランチや SHA) は数えない
- 脆弱性、更新できるパッケージ、`@nagiyu/*` の更新、このリポジトリへの古い参照のどれかがあるか、取得に失敗したものがある週に、Issue を 1 つ立てる。報告することが無い週は立てず、job のサマリーにそう書く
- `npm audit` や `npm outdated`、このリポジトリのタグの取得に失敗したときも job は失敗にせず、Issue の本文で失敗を知らせる
- 前の週の Issue が open のまま残っていれば、新しく立てずにスキップする。重い処理 (`npm ci` など) の前に判定し、スキップしたときは job のサマリーに既存の Issue の番号を書く
- Issue にラベル `claude` を付けて、Issue の窓口を呼ぶ。呼ぶ側にラベルが無ければ作る
- 自分が立てた Issue は、ラベルではなく、`github-actions[bot]` が作った Issue の本文にある隠しマーカーで見分ける。Issue を閉じれば、次の週に新しく立つ
- Issue のタイトルは `[NPM管理] YYYY年第WW週 パッケージ管理レポート (YYYY-MM-DD)`。日付と週番号は JST で決める
- `npm ci` は `--ignore-scripts` で実行する。呼ぶ側の lifecycle script を、この action の環境で走らせないため
- npm workspaces のモノレポでは、ワークスペースは `package-lock.json` を持たず、ルートで実行すれば全ワークスペースの依存を含む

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
        uses: nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check@v0.9.0

  issue:
    runs-on: ubuntu-latest
    needs: check
    if: ${{ needs.check.outputs.title != '' }}
    permissions:
      issues: write
    steps:
      - uses: nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check-issue@v0.9.0
        with:
          title: ${{ needs.check.outputs.title }}
          body: ${{ needs.check.outputs.body }}
```

schedule の workflow は、リポジトリの既定のブランチ (develop) の内容で動く。

Node の版を書いたファイルが `.nvmrc` 以外のときは、`npm-weekly-check` に `with:` で渡す。

```yaml
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check@v0.9.0
        with:
          node-version-file: .node-version
```

### 呼ぶ側の前提

- 調べる job に `contents: read` と、既存の Issue を探すための `issues: read`、Issue を立てる job に `issues: write` を与える
- 調べる job で、先に呼ぶ側のリポジトリを checkout する
- 調べたい npm プロジェクトは、それぞれ `package.json` と `package-lock.json` を持つ
- Node の版を書いたファイルがある。既定は `.nvmrc`。すべてのプロジェクトを、この版で調べる

## weekly-exploratory-test (composite action)

探索的テスト (サービスをローカルで起動し、ブラウザで触って不具合を拾う) の Issue を、呼んだリポジトリに週 1 本立てる。本文はサービスに依らないので action の中に持ち、サービスごとに違うこと (起動の手順と勘所、偽のサーバー) は、呼ぶ側の `.claude/skills/exploratory-test/SKILL.md` に持つ。

action は、`npm-weekly-check` と同じく 2 つに分かれている。

| action | すること |
|---|---|
| `weekly-exploratory-test` | 既存の Issue を探し、無ければ Issue のタイトルと本文を出力 (`should-create`、`title`、`body`) に返す。スキップしたときは、`title` と `body` は空 |
| `weekly-exploratory-test-issue` | `weekly-exploratory-test` の `title` と `body` で、ラベル `claude` を付けた Issue を立てる |

- 前の週の Issue が open のまま残っていれば、新しく立てずにスキップし、job のサマリーに既存の Issue の番号を書く
- 自分が立てた Issue は、`github-actions[bot]` が作った Issue の本文にある隠しマーカーで見分ける。Issue を閉じれば、次の週に新しく立つ
- Issue にラベル `claude` だけを付けて、Issue の窓口を呼ぶ。呼ぶ側にラベルが無ければ作る
- Issue のタイトルは `[Exploratory] 探索的テスト (YYYY-MM-DD)`。日付は JST で決める
- 本文は、呼ぶ側の `exploratory-test` スキルと、nagiyu-platform の `exploratory-test` スキル (指針と起票の基準) に従って進めるよう書く。どちらも絶対 URL で指す。起票の基準は本文に書き写さない。正本は nagiyu-platform のスキルにあり、写すと古くなるため

呼ぶ側の `.github/workflows/weekly-exploratory-test.yml` の例:

```yaml
name: weekly-exploratory-test
on:
  schedule:
    # 毎週土曜日 3:17 JST (金曜日 18:17 UTC)
    - cron: '17 18 * * 5'
  workflow_dispatch:
permissions:
  issues: write
jobs:
  check:
    runs-on: ubuntu-latest
    permissions:
      issues: read
    outputs:
      title: ${{ steps.check.outputs.title }}
      body: ${{ steps.check.outputs.body }}
    steps:
      - id: check
        uses: nagiyu/nagiyu-workflows/.github/actions/weekly-exploratory-test@v0.9.0

  issue:
    runs-on: ubuntu-latest
    needs: check
    if: ${{ needs.check.outputs.title != '' }}
    permissions:
      issues: write
    steps:
      - uses: nagiyu/nagiyu-workflows/.github/actions/weekly-exploratory-test-issue@v0.9.0
        with:
          title: ${{ needs.check.outputs.title }}
          body: ${{ needs.check.outputs.body }}
```

### 呼ぶ側の前提

- 探す job に `issues: read`、Issue を立てる job に `issues: write` を与える。checkout は要らない
- 探索の手順を、`.claude/skills/exploratory-test/SKILL.md` に置く

## node-version (composite action)

Node のメジャー版が、基準のファイル (`.node-version`)・Dockerfile のベースイメージ・CDK の Lambda のランタイムの指定でそろっているかを検査し、食い違えば失敗する。版はそれぞれ別のファイルに書かれ、片方だけ上げても気づけないため。

`directory` の配下で git に入っているファイルを、次のとおり検査する。

- 基準は `node-version-file` のメジャー版 (`26`、`v26.13.0` などの形)
- `Dockerfile` という名前のファイルの `FROM` のタグ。読めるのは `node`、`public.ecr.aws/lambda/nodejs`、`mcr.microsoft.com/devcontainers/javascript-node` のイメージ。前のステージを指す `FROM` は見ない
- Node を持たないイメージに Node を入れ直す Dockerfile は、同じファイルの `ARG NODE_VERSION=<版>` で検査する。この `ARG` が無く、版を読めないイメージの `FROM` は落ちる
- `.ts`・`.js` などのコード (`.d.ts` を除く) にある `Runtime.NODEJS_26_X` の形と、文字列 `'nodejs26.x'` の形。`Runtime.NODEJS_LATEST` のようにメジャー版を書かない指定は落ちる
- 検査の対象が 1 つも無ければ落ちる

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
      - uses: nagiyu/nagiyu-workflows/.github/actions/node-version@v0.9.0
```

基準のファイルが `.node-version` 以外のときや、検査をリポジトリの一部に絞るときは、`with:` で渡す。

```yaml
      - uses: nagiyu/nagiyu-workflows/.github/actions/node-version@v0.9.0
        with:
          node-version-file: .nvmrc
          directory: infra
```

### 呼ぶ側の前提

- 先に呼ぶ側のリポジトリを checkout する。`node-version` は setup-node を使わず、ランナーの Node と `git` で動く

## サービスのデプロイの部品 (composite action)

サービスのデプロイと検査で使う composite action を、`.github/actions/<名前>` に置く。呼ぶ側は、自分のワークフローのステップから、このリポジトリのタグを付けて呼ぶ。スクリプトは action のフォルダにあり、呼んだ版のものが使われる。

| action | すること |
|---|---|
| `build-docker-image` | public ECR にログインし (失敗したら警告を出して匿名で続ける)、イメージをビルドする。レート制限 (`toomanyrequests`) で失敗したら、60 秒待って 5 回まで再試行する |
| `push-ecr-image` | private ECR にログインし、`build-docker-image` と同じ手順でビルドして、`tags` のすべてのタグで push する。出力 `image-uri` は 1 つ目のタグのイメージ |
| `health-check` | `base-url` と `path` (既定 `/api/health`) をつないだ URL が 200 を返すまで再試行する。返らなければ失敗する |
| `get-stack-output` | CloudFormation のスタックの出力を、出力 `value` に返す。スタックやキーが無く値が取れなければ失敗する |

入力と出力は、各フォルダの `action.yml` にある。

呼ぶ側のステップの例:

```yaml
      - name: Get repository URI
        id: ecr
        uses: nagiyu/nagiyu-workflows/.github/actions/get-stack-output@v0.9.0
        with:
          stack-name: my-service-ecr-dev
          output-key: RepositoryUri

      - name: Build and push image
        uses: nagiyu/nagiyu-workflows/.github/actions/push-ecr-image@v0.9.0
        with:
          repository-uri: ${{ steps.ecr.outputs.value }}
          dockerfile: web/Dockerfile
          tags: |
            ${{ github.sha }}
            latest

      - name: Health check
        uses: nagiyu/nagiyu-workflows/.github/actions/health-check@v0.9.0
        with:
          base-url: https://example.nagiyu.com
```

### 呼ぶ側の前提

- イメージのビルドのコンテキストは、作業ディレクトリ (呼ぶ側のリポジトリのルート) になる。`dockerfile` もそこからの相対で書く
- `build-docker-image` と `push-ecr-image` は、ランナーの `aws` と `docker` を使う。AWS の認証情報は、呼ぶ側が先に用意する (`aws-actions/configure-aws-credentials` など)。public ECR のログインには `ecr-public:GetAuthorizationToken` と `sts:GetServiceBearerToken` が要るが、無くてもビルドは続く
- `get-stack-output` は `cloudformation:DescribeStacks` を使う

## スクリプトの確かめ方

action のスクリプトの単体テストは `test/` にあり、依存なしで動く。

```sh
node --test test/*.test.mjs
```

CI (`.github/workflows/ci.yml`) は、単体テストに加えて、`docs-sources`・`npm-weekly-check`・`node-version` を `test/fixtures/` の見本に対して動かし、`weekly-exploratory-test` をこのリポジトリに対して動かす (Issue は立てない)。

## docs のサイト

`docs/` の文書を、VitePress のサイト (`docs-site/`) で、このリポジトリの GitHub Pages に公開する。公開先は `https://nagiyu.github.io/nagiyu-workflows/`。サイトの形は、nagiyu-package-template と同じである。

- PR では、`.github/workflows/ci.yml` の `docs-site` ジョブが、サイトの lint・整形・テスト・型・ビルドを確かめる。文書が `docs/layout.json` の配置に当たらないと、ビルドが落ちる
- PR では、`.github/workflows/docs-sources.yml` が、このリポジトリの docs を `docs-sources` で検査する。呼ぶ側と違い、タグではなく PR の中の action を呼ぶ
- `develop` への push で、`.github/workflows/docs-pages-deploy.yml` が公開する
- `docs-site/` は、ルートとは別の npm プロジェクトである。手元で見るときは、`docs-site/` で `npm ci` と `npm run dev` を実行する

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
