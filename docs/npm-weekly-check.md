---
sources:
  - .github/actions/npm-weekly-check/action.yml
  - .github/actions/npm-weekly-check/collect.sh
  - .github/actions/npm-weekly-check/find-issue.sh
  - .github/actions/npm-weekly-check/main.mjs
  - .github/actions/npm-weekly-check/report.mjs
  - .github/actions/npm-weekly-check-issue/action.yml
  - .github/actions/npm-weekly-check-issue/create-issue.sh
  - .github/actions/npm-weekly-check-issue/milestone.mjs
sources_hash: d95297997454fdecf2b375f31fb559db1fa16a94f9b9228648c30fac147575ce
---

# npm-weekly-check

呼ぶ側のリポジトリの中の npm プロジェクトごとの依存の古さと脆弱性と、nagiyu-workflows への参照の古さを調べて、報告することがあれば、呼んだリポジトリに Issue を立てる composite action。呼び方と呼ぶ側の前提は、リポジトリの README にある。

## action の分け方

| action | すること |
|---|---|
| `npm-weekly-check` | 既存の Issue を探し、無ければ依存と参照を調べて、Issue のタイトルと本文を出力 (`should-create`、`title`、`body`) に返す。報告することが無ければ、`title` と `body` は空 |
| `npm-weekly-check-issue` | `npm-weekly-check` の `title` と `body` で、ラベル `claude` と次のパッチ版のマイルストーンを付けた Issue を立てる |

## 調べること

- リポジトリの中の、`package-lock.json` のあるディレクトリ (ルートと `infra/` など) を npm プロジェクトとして、それぞれで調べる。`node_modules` の中は見ない。Issue の件数の表は、プロジェクトごとに列を分ける
- npm workspaces のモノレポでは、ワークスペースは `package-lock.json` を持たず、ルートで実行すれば全ワークスペースの依存を含む
- `npm audit` で脆弱性の件数 (Critical / High / Moderate / Low) と、Critical と High のパッケージ名を集める
- `npm outdated` で更新できるパッケージの件数と、major 更新のあるパッケージ名を集める。`@nagiyu/*` は別の節に分け、壊れる更新 (メジャーが違う、または 0.x でマイナーが違う) かを添える
- 呼ぶ側の `.github/workflows/` にある、nagiyu-workflows への `uses:` の参照のうち、nagiyu-workflows の最新のタグより古い `vX.Y.Z` を集める。壊れる更新かを `@nagiyu/*` と同じ決め方で添える。`vX.Y.Z` でない参照 (ブランチや SHA) は数えない
- すべてのプロジェクトを、`node-version-file` (既定 `.nvmrc`) の Node の版で調べる

## Issue の立て方

- 脆弱性、更新できるパッケージ、`@nagiyu/*` の更新、nagiyu-workflows への古い参照のどれかがあるか、取得に失敗したものがある週に、Issue を 1 つ立てる。報告することが無い週は立てず、job のサマリーにそう書く
- `npm audit` や `npm outdated`、nagiyu-workflows のタグの取得に失敗したときも job は失敗にせず、Issue の本文で失敗を知らせる
- 前の週の Issue が open のまま残っていれば、新しく立てずにスキップする。重い処理 (`npm ci` など) の前に判定し、スキップしたときは job のサマリーに既存の Issue の番号を書く
- 自分が立てた Issue は、ラベルではなく、`github-actions[bot]` が作った Issue の本文にある隠しマーカーで見分ける。Issue を閉じれば、次の週に新しく立つ
- Issue にラベル `claude` を付けて、Issue の窓口を呼ぶ。呼ぶ側にラベルが無ければ作る
- Issue に、次のパッチ版のマイルストーンを付ける。開いているマイルストーンのうち、名前が `vX.Y.Z` の形で、`Z` が 0 でないものの中で、版がいちばん大きいものを選ぶ。当たるものが無ければ (版を持たないリポジトリなど) 付けない。マイルストーンの取得に失敗したときは、Issue を立てずに job を失敗にする
- Issue のタイトルは `[NPM管理] YYYY年第WW週 パッケージ管理レポート (YYYY-MM-DD)`。日付と週番号は JST で決める

## 理由

- action を 2 つに分けるのは、Issue を書き込む権限を、依存を入れて調べる job から切り離すためである
- マイルストーンを付けるのは、マイルストーンの無い Issue が、そのリポジトリのリリースを止めるためである。npm チェックの Issue の版は、次のパッチ版と機械的に決まるので、起票のときに付ける
- 次のパッチ版は、master の版を読まずに、マイルストーンの並びから選ぶ。版をどのファイルに持つかはリポジトリごとに違い (複数のパッケージの `version` で持つものもある)、マイルストーンは master の版から決まる並び (次のメジャー版、次のマイナー版 3 つ、次のパッチ版) で置いてあるためである。並びの中で `Z` が 0 でないのは次のパッチ版だけで、出した版より小さいパッチ版が Issue 付きで残っていても、版のいちばん大きいものを選べば外れない
- マイルストーンの取得に失敗したときに付けずに立てないのは、リリースを止める Issue を黙って作らないためである
- `npm ci` は `--ignore-scripts` で実行する。呼ぶ側の lifecycle script を、この action の環境で走らせないためである
