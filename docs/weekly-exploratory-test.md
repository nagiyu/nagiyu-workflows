---
sources:
  - .github/actions/weekly-exploratory-test/action.yml
  - .github/actions/weekly-exploratory-test/find-issue.sh
  - .github/actions/weekly-exploratory-test/main.mjs
  - .github/actions/weekly-exploratory-test/report.mjs
  - .github/actions/weekly-exploratory-test-issue/action.yml
  - .github/actions/weekly-exploratory-test-issue/create-issue.sh
sources_hash: eeba00d0edc981baa4c60f55acac93f41f7731878109a4aacbb7471af9652479
---

# weekly-exploratory-test

探索的テスト (サービスをローカルで起動し、ブラウザで触って不具合を拾う) の Issue を、呼んだリポジトリに週 1 本立てる composite action。呼び方と呼ぶ側の前提は、リポジトリの README にある。

## action の分け方

`npm-weekly-check` と同じく 2 つに分かれている。

| action | すること |
|---|---|
| `weekly-exploratory-test` | 既存の Issue を探し、無ければ探索するブランチを選んで、Issue のタイトルと本文を出力 (`should-create`、`title`、`body`、`branch`) に返す。スキップしたときは、`title` と `body` と `branch` は空 |
| `weekly-exploratory-test-issue` | `weekly-exploratory-test` の `title` と `body` で、ラベル `claude` を付けた Issue を立てる |

## 探索するブランチ

- 呼ぶ側のブランチのうち、名前が `integration/vX.Y.Z` の形で、develop に無いコミットを持つ (中身のある) もののうち、版がいちばん小さいものを選ぶ。無ければ develop を選ぶ
- `integration/{issue-number}-{slug}` のような、版の形でない integration は対象にしない
- 選んだブランチを、Issue の本文に書く
- ブランチの一覧や develop との比較の取得に失敗したときは、develop を選んだと誤認しないよう、Issue を立てずに job を失敗にする

## Issue の立て方

- 前の週の Issue が open のまま残っていれば、新しく立てずにスキップし、job のサマリーに既存の Issue の番号を書く
- 自分が立てた Issue は、`github-actions[bot]` が作った Issue の本文にある隠しマーカーで見分ける。Issue を閉じれば、次の週に新しく立つ
- Issue にラベル `claude` だけを付けて、Issue の窓口を呼ぶ。呼ぶ側にラベルが無ければ作る
- Issue のタイトルは `[Exploratory] 探索的テスト (YYYY-MM-DD)`。日付は JST で決める
- 本文は、呼ぶ側の `exploratory-test` スキルと、nagiyu-platform の `exploratory-test` スキル (指針と起票の基準) に従って進めるよう書く。どちらも絶対 URL で指す

## 理由

- 探索の対象を integration にするのは、integration を版単位にすると、develop は出した版とほぼ同じになり、出す前の資材が integration にあるためである。integration は develop を含むので、develop を見ていたときの確認の意味は失われない
- 中身のあるもののうち版がいちばん小さいものを選ぶのは、次に出す版の資材を先に確かめるためである
- 本文はサービスに依らないので action の中に持ち、サービスごとに違うこと (起動の手順と勘所、偽のサーバー) は、呼ぶ側の `.claude/skills/exploratory-test/SKILL.md` に持つ
- 起票の基準は本文に書き写さない。正本は nagiyu-platform のスキルにあり、写すと古くなるためである
