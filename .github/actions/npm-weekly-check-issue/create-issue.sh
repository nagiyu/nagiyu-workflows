#!/usr/bin/env bash
# npm-weekly-check が作ったタイトルと本文 (base64) で Issue を立て、job のサマリーに番号を書く
set -euo pipefail

body_file="${RUNNER_TEMP:-/tmp}/npm-weekly-check-issue.md"
printf '%s' "$NPM_WEEKLY_CHECK_ISSUE_BODY_B64" | base64 -d > "$body_file"

response=$(gh api --method POST "repos/${GH_REPO}/issues" \
  -f title="$NPM_WEEKLY_CHECK_ISSUE_TITLE" \
  -F body=@"$body_file")
number=$(jq -r '.number' <<< "$response")
url=$(jq -r '.html_url' <<< "$response")

{
  echo "Issue を作成しました。"
  echo ""
  echo "タイトル: ${NPM_WEEKLY_CHECK_ISSUE_TITLE}"
  echo "Issue: #${number} (${url})"
} >> "$GITHUB_STEP_SUMMARY"
