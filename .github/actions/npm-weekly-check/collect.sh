#!/usr/bin/env bash
# npm audit と npm outdated の JSON と、nagiyu-workflows のタグの一覧を、集計の前にファイルへ書き出す。
# 問題が見つかると npm は 0 以外で終わるが、Issue で知らせるのが目的なので失敗にしない。
# 出力が空や JSON でないときの扱い (取得失敗) は、集計の側 (report.mjs) で決める
set -uo pipefail

npm audit --json > "$NPM_WEEKLY_CHECK_AUDIT_FILE" 2>/dev/null || true
# npm workspaces では依存がルートに hoist されるため、ルートで実行すれば全ワークスペースの依存を含む
npm outdated --json > "$NPM_WEEKLY_CHECK_OUTDATED_FILE" 2>/dev/null || true

# 呼ぶ側の参照が古いかを決めるため、nagiyu-workflows のタグを 1 行に 1 つ書き出す。
# 途中で失敗した一覧で最新の版を決めないよう、失敗したら空にする (集計の側で取得失敗になる)
if ! gh api --paginate "repos/nagiyu/nagiyu-workflows/tags?per_page=100" --jq '.[].name' > "$NPM_WEEKLY_CHECK_TAGS_FILE" 2>/dev/null; then
  : > "$NPM_WEEKLY_CHECK_TAGS_FILE"
fi
