#!/usr/bin/env bash
# public ECR にログインする。失敗しても警告だけ出して、匿名 pull で続ける。
#
# 匿名 pull は送信元 IP 単位のクォータで、共有 IP の runner では他者に枠を消費されて
# `Data limit exceeded` になる。認証するとクォータが認証済みアカウント単位になる。
# IAM 権限の反映がデプロイタイミングにより遅れる環境でもビルドを止めないよう、
# ログイン失敗は警告にとどめる。
set -uo pipefail

# ECR Public の認証トークンは us-east-1 でしか取得できない
if ! aws ecr-public get-login-password --region us-east-1 \
  | docker login --username AWS --password-stdin public.ecr.aws; then
  echo "::warning::public ECR へのログインに失敗したため、匿名 pull で続行します"
fi
