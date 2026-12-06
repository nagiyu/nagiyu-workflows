#!/usr/bin/env bash
# weekly-exploratory-test-issue が立てた Issue が open のまま残っているかを調べ、should_create を出力する
set -euo pipefail

MARKER='<!-- nagiyu-workflows:weekly-exploratory-test -->'
export MARKER

# 他人が同じマーカーを書いても乗っ取られないよう、github-actions[bot] が作った Issue だけを対象にする。
# Issues の一覧には PR も入るので、pull_request を持つものは除く。
# 取得に失敗したときは「無い」と誤認して重複して立てないよう、代入の失敗で止める
found=$(gh api --paginate "repos/${GH_REPO}/issues?state=open&per_page=100" \
  --jq '.[] | select(.pull_request == null and .user.login == "github-actions[bot]" and ((.body // "") | contains(env.MARKER))) | "\(.number)\t\(.html_url)"')
existing=$(head -n 1 <<< "$found")

if [ -z "$existing" ]; then
  echo "should_create=true" >> "$GITHUB_OUTPUT"
  exit 0
fi

number=${existing%%$'\t'*}
url=${existing#*$'\t'}
echo "should_create=false" >> "$GITHUB_OUTPUT"
{
  echo "前の週の Issue が open のまま残っているため、新しい Issue を立てずにスキップしました。"
  echo ""
  echo "既存の Issue: #${number} (${url})"
} >> "$GITHUB_STEP_SUMMARY"
