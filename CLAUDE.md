# CLAUDE.md

## 運用ルール

運用ルール・skill・agent・docs は [nagiyu-platform](https://github.com/nagiyu/nagiyu-platform) にある。
このリポジトリだけでセッションが始まったら、nagiyu-platform を add_repo で足して、その CLAUDE.md を読むこと。

## このリポジトリ固有のこと

- 版は `VERSION` で持つ。`master` に入るとタグ `vX.Y.Z` が付き、呼ぶ側はそのタグで指定する
- リリースで版の integration の上で `VERSION` を上げるときは、README の呼ぶ側の例の `uses:` の版も、すべて同じ版に上げる。呼ぶ側は例を写して取り込むため、古い版が残ると古い版を写される
- reusable workflow の手順はインラインで書く。自リポジトリの action を参照で呼ぶと、版の付け替えのたびに参照の書き換えが要る
- スクリプトやテンプレートを伴うものは、composite action として置き、`test/` の単体テストと `ci.yml` の見本で確かめる
- どのワークフローにも `permissions` を明示する
