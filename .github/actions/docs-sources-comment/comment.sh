#!/usr/bin/env bash
# docs-sources の結果 (base64) を、PR のコメントとして作る、または更新する
set -euo pipefail

MARKER='<!-- nagiyu-workflows:docs-sources -->'
export MARKER
body_file="${RUNNER_TEMP:-/tmp}/docs-sources-comment.md"
printf '%s' "$DOCS_SOURCES_COMMENT_BODY_B64" | base64 -d > "$body_file"

# 他人が同じマーカーを書いても乗っ取られないよう、github-actions[bot] のコメントだけを対象にする。
# --paginate は 1 ページごとに jq が走るので、最初の 1 件だけ使う
existing=$(gh api --paginate "repos/${GH_REPO}/issues/${DOCS_SOURCES_COMMENT_PR_NUMBER}/comments" \
  --jq '.[] | select(.user.login == "github-actions[bot]" and (.body | contains(env.MARKER))) | .id' \
  | head -n 1)

if [ -n "$existing" ]; then
  gh api --method PATCH "repos/${GH_REPO}/issues/comments/${existing}" \
    -F body=@"$body_file" > /dev/null
  echo "コメントを更新した: ${existing}"
else
  gh api --method POST "repos/${GH_REPO}/issues/${DOCS_SOURCES_COMMENT_PR_NUMBER}/comments" \
    -F body=@"$body_file" > /dev/null
  echo "コメントを作成した"
fi
