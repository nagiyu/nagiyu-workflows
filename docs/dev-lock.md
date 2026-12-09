---
sources:
  - .github/actions/dev-lock-pr/action.yml
  - .github/actions/dev-lock-pr/find-pr.mjs
  - .github/actions/dev-lock-pr/main.mjs
  - .github/actions/dev-lock/action.yml
  - .github/actions/dev-lock/dev-lock.mjs
  - .github/actions/dev-lock/main.mjs
  - .github/actions/dev-lock/s3.mjs
  - .github/actions/dev-lock-current/action.yml
  - .github/actions/dev-lock-current/current.mjs
  - .github/actions/dev-lock-current/main.mjs
sources_hash: 4ca26751339030ef84b3099f8335ce60311888c3c51ad963978c95acb88d4ff8
---

# dev のロック

サービスのデプロイのワークフローから呼び、dev 環境をブランチ単位のロックで排他する composite action。呼び方と呼ぶ側の前提は、リポジトリの README にある。

## action の分け方

| action | すること |
|---|---|
| `dev-lock-pr` | デプロイの対象の PR を引き、`found`・`pr-number`・`head-ref` (マージ元のブランチ) を返す |
| `dev-lock` | マージ元のロックを片付け、ロックを取る。取れたかどうかを、後続のデプロイを進めるか (`deploy`) として返す。`hold-only` では、ロックを持ち越しに付け替えるだけにする |
| `dev-lock-current` | dev に載っているブランチとコミットを書く |

## キー

バケットの中のキーは、次のとおりである。

| キー | 意味 |
|---|---|
| `{リポジトリ名}/{ブランチ名}/pr-{PR 番号}` | ロック。オブジェクトの中身は空 |
| `{リポジトリ名}/{ブランチ名}/pr-{PR 番号}.hold` | 持ち越すロック |
| `{リポジトリ名}/current` | dev に載っているもの。`{"branch": …, "commit": …}` の JSON |

ブランチ名は `/` を含みうるので、キーの末尾の `pr-{PR 番号}` (と `.hold`) より前を、すべてブランチ名として読む。

## 振る舞い

### PR を引く (`dev-lock-pr`)

- `pr-number` を渡したときは、探さずにその PR を使う。手動実行のための入力である
- push では、push の先のブランチを base に持つ閉じた PR を、更新の新しい順に 100 件読み、`merge_commit_sha` が push の先頭のコミットに一致するマージ済みの PR を選ぶ
- 引けなければ、`found` を `false` にして成功で終わる。呼ぶ側は、それでデプロイを飛ばす
- push 以外のきっかけで `pr-number` が無ければ、失敗する

### ロックを取る (`dev-lock`)

1. develop で走り、`merged-from` を渡されたら、そのブランチのロックを、持ち越しを含めてすべて消す
2. ほかのブランチのロックがあれば、それぞれのブランチと PR 番号と持ち越しかどうかを、警告の注記と job のサマリーに出し、`deploy` を `false` にして成功で終わる。バケットには何も書かない
3. 無ければ、自分のロックを置く。同じブランチのロックは、ほかの PR のものでも妨げない
    - `hold` が `true` なら、`pr-{PR 番号}.hold` を置き、同じ PR の `pr-{PR 番号}` を消す
    - `hold` が `false` で、同じ PR の持ち越しのロックがあれば、それを残し、新しくは置かない
4. `deploy` を `true` にし、自分のロックのキーを `key` に返す

S3 を読めないなどの失敗は、失敗で終わる。

### 持ち越しに付け替えるだけにする (`dev-lock` の `hold-only`)

`hold-only` が `true` なら、上の手順の代わりに、次だけを行い、`deploy` を `false` にして終わる。マージ元の片付けと、ほかのブランチのロックの判定はしない。

- 同じ PR の `pr-{PR 番号}` があれば、`pr-{PR 番号}.hold` を置き、`pr-{PR 番号}` を消す
- すでに `pr-{PR 番号}.hold` があれば、そのままにする (`pr-{PR 番号}` も残っていれば消す)
- どちらも無ければ、失敗する。バケットには何も書かない

判定と書き込みは、呼ぶ側の `concurrency` で直列になっている前提で、排他の仕組みを持たない。

### 載っているものを書く (`dev-lock-current`)

`{リポジトリ名}/current` を、ブランチとコミットで上書きする。

## 理由

- PR を `merge_commit_sha` で引くのは、マージの 3 方式のどれでも、マージで base に載ったコミットを指すためである。merge ではマージコミット、squash ではまとめたコミット、rebase では載せ直した最後のコミットになり、いずれも push の先頭のコミットに当たる
- PR を引けないときに失敗にしないのは、PR を通らない push (ブランチの作成など) でデプロイを止めずに済ませるためである
- ほかのブランチのロックで止まったときに失敗にしないのは、決まりどおりに何もしなかった run を、赤で見せないためである。失敗にすると、失敗の通知が人に飛び、本当の失敗の通知が埋もれる。止まったかどうかは、run の色ではなく、`{リポジトリ名}/current` に自分の資材が載っているかで分かる
- `hold-only` を持つのは、持ち越しへの付け替えが S3 のキー 1 つの付け替えで済み、ビルドし直して dev に載せ直す必要が無いためである
- `hold-only` で、自分の PR のロックが無いときに失敗するのは、ロックが無ければ、dev に自分の資材が載っている保証が無いためである。そのまま持ち越しを置くと、載っていない資材の確認のために、ほかのブランチのデプロイを止めることになる
- マージ元の片付けを、ロックの判定より前に行うのは、マージ元の integration のロックが、develop のデプロイを妨げないようにするためである
- 持ち越しのロックを、`hold` を渡さない実行で外さないのは、持ち越しを外すのが、ロックを消す側の判断だからである
- ロックを消す action を持たないのは、消すのがワークフローではなく、PR を出した側だからである
- S3 は、ランナーの `aws` で呼ぶ。`dev-lock-current` は、`dev-lock` の `s3.mjs` を使う。同じタグの中にあるので、版がずれない
