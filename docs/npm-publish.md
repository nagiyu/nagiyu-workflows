---
sources:
  - .github/workflows/npm-publish.yml
sources_hash: 7b92ec870e20e63d583e3ce167f49c2fbbad318e9be1dc0618ac17711398cd6d
---

# npm-publish

呼ぶ側のリポジトリの `package.json` を対象に、npmjs.com へ publish する reusable workflow。呼び方と呼ぶ側の前提は、リポジトリの README にある。

## 振る舞い

- `working-directory` の `package.json` の `name@version` が未公開なら `npm publish --access public` する。`npm ci`・版の確かめ・`npm publish` は、すべて `working-directory` で動かす
- 初回以外はトークンを使わず、trusted publishing (OIDC) で出し、provenance が付く。`NPM_TOKEN` を渡したときも npm CLI はまず OIDC を試し、使えなければトークンを使う
- 版がプレリリース (`0.2.0-next.0` のように `-` を含む) なら dist-tag `next` に出し、`latest` は動かさない。それ以外は `latest` に出す
- 公開済みなら何もしない
- 未公開かどうかを確かめる `npm view` が、E404 以外のエラー (ネットワークなど) で失敗したときは、publish もスキップもせずに job を失敗させる
- ビルドはしない。ビルドは、呼ぶ側の `package.json` の lifecycle script (`prepack` など。`npm publish` が実行する) に任せる

## 理由

- 呼ぶ側は、`NPM_TOKEN` を `secrets: inherit` にせず、明示で渡す。ほかの secret を渡さないためである。secret が無ければ空で渡り、OIDC で出るので、初回の publish のあとも呼ぶ側の書き方を変えずに済む
- `npm view` の失敗を未公開とみなさないのは、取得の失敗で、公開済みの版を出し直そうとしたり、未公開の版を出し損ねたりしないためである
