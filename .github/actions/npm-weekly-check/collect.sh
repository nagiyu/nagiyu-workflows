#!/usr/bin/env bash
# リポジトリの中の npm プロジェクト (package-lock.json のあるディレクトリ) を探し、
# それぞれで依存を入れて、npm audit と npm outdated の JSON を結果のディレクトリへ書き出す。
# nagiyu-workflows のタグの一覧と、CI の共通のイメージのタグの一覧も、リポジトリで 1 つ書き出す。
#   $NPM_WEEKLY_CHECK_RESULT_DIR/projects    プロジェクトのディレクトリ (ルートは .) を 1 行に 1 つ
#   $NPM_WEEKLY_CHECK_RESULT_DIR/<行番号>-audit.json, <行番号>-outdated.json
#   $NPM_WEEKLY_CHECK_RESULT_DIR/tags.txt    nagiyu-workflows のタグを 1 行に 1 つ
#   $NPM_WEEKLY_CHECK_RESULT_DIR/ci-image-tags.json    CI の共通のイメージのタグ。成功は {"tags":[...]}、失敗は {"error":"..."} の 1 行 (node が落ちたら空)
# 問題が見つかると npm audit と npm outdated は 0 以外で終わるが、Issue で知らせるのが目的なので失敗にしない。
# 出力が空や JSON でないときの扱い (取得失敗) は、集計の側 (report.mjs) で決める
set -euo pipefail

result_dir=$NPM_WEEKLY_CHECK_RESULT_DIR
mkdir -p "$result_dir"

# npm workspaces のワークスペースは package-lock.json を持たず、ルートで実行すれば依存を含むので、lockfile で見分ける。
# 依存を入れる前に探し、node_modules の中は見ない
find . \( -name node_modules -o -name .git \) -prune -o -type f -name package-lock.json -print \
  | sed -e 's|/package-lock\.json$||' -e 's|^\./||' \
  | LC_ALL=C sort > "$result_dir/projects"

n=0
while IFS= read -r dir; do
  n=$((n + 1))
  echo "::group::$dir"
  # audit と outdated に lifecycle script は要らない。
  # 呼ぶ側のスクリプトを、この action の環境で走らせないためにも止めておく
  (cd "$dir" && npm ci --ignore-scripts)
  (cd "$dir" && npm audit --json > "$result_dir/$n-audit.json" 2>/dev/null) || true
  (cd "$dir" && npm outdated --json > "$result_dir/$n-outdated.json" 2>/dev/null) || true
  echo "::endgroup::"
done < "$result_dir/projects"

# 呼ぶ側の参照が古いかを決めるため、nagiyu-workflows のタグを 1 行に 1 つ書き出す。
# 途中で失敗した一覧で最新の版を決めないよう、失敗したら空にする (集計の側で取得失敗になる)
if ! gh api --paginate "repos/nagiyu/nagiyu-workflows/tags?per_page=100" --jq '.[].name' > "$result_dir/tags.txt" 2>/dev/null; then
  : > "$result_dir/tags.txt"
fi

# CI の共通のイメージのタグの一覧 (GHCR)。取得の失敗は JSON の error で伝わる。node 自体が落ちたら空にする (集計の側で取得失敗になる)
node "$NPM_WEEKLY_CHECK_ACTION_PATH/fetch-ci-image-tags.mjs" > "$result_dir/ci-image-tags.json" || : > "$result_dir/ci-image-tags.json"
