---
sources:
  - .github/actions/weekly-exploratory-test/action.yml
  - .github/actions/weekly-exploratory-test/find-issue.sh
  - .github/actions/weekly-exploratory-test/main.mjs
  - .github/actions/weekly-exploratory-test/report.mjs
  - .github/actions/weekly-exploratory-test-issue/action.yml
  - .github/actions/weekly-exploratory-test-issue/create-issue.sh
sources_hash: 08f824e31ecf8ea289e5815c4b337ed855d3ae02adbf484e0f42175cef4c547d
---

# weekly-exploratory-test

探索的テスト (サービスをローカルで起動し、ブラウザで触って不具合を拾う) の Issue を、呼んだリポジトリに週 1 本立てる composite action。呼び方と呼ぶ側の前提は、リポジトリの README にある。

## action の分け方

`npm-weekly-check` と同じく 2 つに分かれている。

| action | すること |
|---|---|
| `weekly-exploratory-test` | 既存の Issue を探し、無ければ Issue のタイトルと本文を出力 (`should-create`、`title`、`body`) に返す。スキップしたときは、`title` と `body` は空 |
| `weekly-exploratory-test-issue` | `weekly-exploratory-test` の `title` と `body` で、ラベル `claude` を付けた Issue を立てる |

## Issue の立て方

- 前の週の Issue が open のまま残っていれば、新しく立てずにスキップし、job のサマリーに既存の Issue の番号を書く
- 自分が立てた Issue は、`github-actions[bot]` が作った Issue の本文にある隠しマーカーで見分ける。Issue を閉じれば、次の週に新しく立つ
- Issue にラベル `claude` だけを付けて、Issue の窓口を呼ぶ。呼ぶ側にラベルが無ければ作る
- Issue のタイトルは `[Exploratory] 探索的テスト (YYYY-MM-DD)`。日付は JST で決める
- 本文は、呼ぶ側の `exploratory-test` スキルと、nagiyu-platform の `exploratory-test` スキル (指針と起票の基準) に従って進めるよう書く。どちらも絶対 URL で指す

## 理由

- 本文はサービスに依らないので action の中に持ち、サービスごとに違うこと (起動の手順と勘所、偽のサーバー) は、呼ぶ側の `.claude/skills/exploratory-test/SKILL.md` に持つ
- 起票の基準は本文に書き写さない。正本は nagiyu-platform のスキルにあり、写すと古くなるためである
