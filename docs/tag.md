---
sources:
  - .github/workflows/tag.yml
sources_hash: cc13dfa2ebeb13fb30ad5680ad175f53cf8d070951c1a0f1ff7b7850c24426fe
---

# tag

`master` に push されたら、`VERSION` の版でタグ `vX.Y.Z` を付けるワークフロー。呼ぶ側は、このタグで版を指定する。リリースの進め方は、リポジトリの README の「ブランチとリリース」にある。

## 振る舞い

- `VERSION` が `X.Y.Z` の形でなければ失敗する
- タグが既にあれば何もしない。別のコミットを指していても付け替えない
- タグがあるかは、fetch の深さに依らず、リモートの実際の状態で確かめる
