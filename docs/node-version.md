---
sources:
  - .github/actions/node-version/action.yml
  - .github/actions/node-version/check-node-version.mjs
  - .github/actions/node-version/main.mjs
sources_hash: 68c6dcb1a8928c035bbc1bb7c17e2c80ac71372944d54bd9d84d049d3565c957
---

# node-version

Node のメジャー版が、基準のファイル (`.node-version`)・Dockerfile のベースイメージ・CDK の Lambda のランタイムの指定でそろっているかを検査し、食い違えば失敗する composite action。呼び方と呼ぶ側の前提は、リポジトリの README にある。

## 検査すること

`directory` の配下で git に入っているファイルを、次のとおり検査する。

- 基準は `node-version-file` のメジャー版 (`26`、`v26.13.0` などの形)
- `Dockerfile` という名前のファイルの `FROM` のタグ。読めるのは `node`、`public.ecr.aws/lambda/nodejs`、`mcr.microsoft.com/devcontainers/javascript-node` のイメージ。前のステージを指す `FROM` は見ない
- Node を持たないイメージに Node を入れ直す Dockerfile は、同じファイルの `ARG NODE_VERSION=<版>` で検査する。この `ARG` が無く、版を読めないイメージの `FROM` は落ちる
- `.ts`・`.js` などのコード (`.d.ts` を除く) にある `Runtime.NODEJS_26_X` の形と、文字列 `'nodejs26.x'` の形。`Runtime.NODEJS_LATEST` のようにメジャー版を書かない指定は落ちる
- 検査の対象が 1 つも無ければ落ちる

## 理由

- 版はそれぞれ別のファイルに書かれ、片方だけ上げても気づけないため、そろっているかを PR で確かめる
