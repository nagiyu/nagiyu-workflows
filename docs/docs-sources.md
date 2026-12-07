---
sources:
  - .github/actions/docs-sources/action.yml
  - .github/actions/docs-sources/main.mjs
  - .github/actions/docs-sources/docs-sources.mjs
  - .github/actions/docs-sources-comment/action.yml
  - .github/actions/docs-sources-comment/comment.sh
sources_hash: a7ed25b70ebe9ed7ff00188c19c53e1de2f24ff62d509ce964a4ae9e7f2f42e8
---

# docs-sources

呼ぶ側の docs の配置とリンクと、文書が出典のコードに追従しているかを検査する composite action。呼び方、`layout.json` と frontmatter の書き方、`sources_hash` の更新のしかたは、リポジトリの README にある。

## action の分け方

| action | すること |
|---|---|
| `docs-sources` | 作業ディレクトリ (呼ぶ側のリポジトリのルート) の docs を検査し、問題があれば失敗する。失敗しても、出力 `body` (PR のコメントの本文) は返す |
| `docs-sources-comment` | `docs-sources` の `body` を、PR のコメントとして作るか書き換える。PR 以外のイベントでは何もしない |

PR にはコメントを 1 つだけ持ち、毎回書き換える。

## 検査すること

`docs-dir` 配下を再帰的にたどり、すべての `.md` を次のとおり検査する。

- `<docs-dir>/layout.json` が必須。文書は、その `patterns` のどれかに当たる場所に置く
- 相対リンク (画像を含む) は、リンク先が実在し、`docs-dir` の中にある。`/` で始まるリンクは、リポジトリのルートから解決する。外部の URL、`#` だけのアンカー、コードブロックとコード表記の中は見ない
- frontmatter が必須。使えるキーは `sources`、`sources_hash`、`unimplemented` だけ
- `sources` は必須の配列。出典が無い文書は `sources: []` と書く
- `sources` が空でなければ `sources_hash` が必須。空なら `sources_hash` は書けない
- `sources` のパスはリポジトリのルートからの相対で、実在するファイルだけを書く。glob (`*?{}`) は書けない
- `sources_hash` が、今のコードから計算したハッシュと一致する
- `unimplemented` は `true` のときだけ書ける。PR の向き先が `develop` か `master` のときは `unimplemented: true` もエラーにする

## 理由

- 文書はコードの写しになりうるため、frontmatter の `sources` に挙げたファイルのハッシュで、文書を書いたときからコードが変わっていないかを確かめる
- action を 2 つに分けるのは、PR に書き込む権限を、検査の job から切り離すためである
- `docs-dir` の外へのリンクを落とすのは、docs だけを公開する先でリンクが壊れないようにするためである。docs の外のファイルは、パスをコード表記で書く
- `layout.json` の形とハッシュの計算は nagiyu-platform と同じにしている。文書をリポジトリの間で移しても、値がそのまま通るようにするためである
- `docs-sources` は setup-node を使わず、ランナーの Node で動く。依存を足さずに済ませるためである
