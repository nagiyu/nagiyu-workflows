---
sources:
  - .github/actions/build-docker-image/action.yml
  - .github/actions/build-docker-image/docker-build-with-retry.sh
  - .github/actions/build-docker-image/public-ecr-login.sh
  - .github/actions/push-ecr-image/action.yml
  - .github/actions/health-check/action.yml
  - .github/actions/health-check/health-check.sh
  - .github/actions/get-stack-output/action.yml
  - .github/actions/get-stack-output/get-stack-output.sh
sources_hash: a15a2265ece381a7ee37c530e1aa44a9a301c028cb7b20b0b5340885ebdb33c8
---

# サービスのデプロイの部品

サービスのデプロイと検査で使う composite action。呼び方と呼ぶ側の前提は、リポジトリの README にあり、入力と出力は各フォルダの `action.yml` にある。

## 振る舞い

| action | すること |
|---|---|
| `build-docker-image` | public ECR にログインし (失敗したら警告を出して匿名で続ける)、イメージをビルドする。レート制限 (`toomanyrequests`) で失敗したら、60 秒待って 5 回まで再試行する |
| `push-ecr-image` | private ECR にログインし、`build-docker-image` と同じ手順でビルドして、`tags` のすべてのタグで push する。出力 `image-uri` は 1 つ目のタグのイメージ |
| `health-check` | `base-url` と `path` (既定 `/api/health`) をつないだ URL が 200 を返すまで再試行する。返らなければ失敗する |
| `get-stack-output` | CloudFormation のスタックの出力を、出力 `value` に返す。スタックやキーが無く値が取れなければ失敗する |

イメージのビルドのコンテキストは、作業ディレクトリ (呼ぶ側のリポジトリのルート) になる。

## 理由

- スクリプトは action のフォルダに置く。呼ぶ側がタグを付けて呼べば、呼んだ版のスクリプトが使われるためである
