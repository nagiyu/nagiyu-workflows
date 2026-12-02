#!/usr/bin/env bash
# npm-weekly-check が作ったタイトルと本文 (base64) で、ラベル claude を付けた Issue を立て、job のサマリーに番号を書く
set -euo pipefail

body_file="${RUNNER_TEMP:-/tmp}/npm-weekly-check-issue.md"
printf '%s' "$NPM_WEEKLY_CHECK_ISSUE_BODY_B64" | base64 -d > "$body_file"

# 呼ぶ側にラベル claude が無ければ作る。同時に作られて既にある (422) ときは、そのまま使う
if ! gh api "repos/${GH_REPO}/labels/claude" --silent 2>/dev/null; then
  if ! out=$(gh api --method POST "repos/${GH_REPO}/labels" -f name=claude 2>&1); then
    grep -q 'already_exists' <<< "$out" || { echo "$out" >&2; exit 1; }
  fi
fi

# ラベルは作るときに付ける。後から付けると、付けるまでの間に窓口を呼ばない Issue ができるため
response=$(gh api --method POST "repos/${GH_REPO}/issues" \
  -f title="$NPM_WEEKLY_CHECK_ISSUE_TITLE" \
  -F body=@"$body_file" \
  -f 'labels[]=claude')
number=$(jq -r '.number' <<< "$response")
url=$(jq -r '.html_url' <<< "$response")

{
  echo "Issue を作成しました。"
  echo ""
  echo "タイトル: ${NPM_WEEKLY_CHECK_ISSUE_TITLE}"
  echo "Issue: #${number} (${url})"
} >> "$GITHUB_STEP_SUMMARY"
