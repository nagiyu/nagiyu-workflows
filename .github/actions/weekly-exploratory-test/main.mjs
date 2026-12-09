// weekly-exploratory-test の入口。探索するブランチを選び、Issue のタイトルと本文を作り、GITHUB_OUTPUT と step summary に書く
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { DEFAULT_BRANCH, buildBody, buildTitle, integrationCandidates } from './report.mjs';

const repo = process.env.GH_REPO;
// 取得に失敗したときは、develop を選んだと誤認しないよう、例外のまま止める
const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8' });

const branches = gh('--paginate', `repos/${repo}/git/matching-refs/heads/integration/v`, '--jq', '.[].ref')
  .split('\n')
  .filter((ref) => ref !== '')
  .map((ref) => ref.replace(/^refs\/heads\//, ''));

// 版の小さい順に、develop に無いコミットを持つかを確かめ、最初に当たったものを選ぶ
const branch =
  integrationCandidates(branches).find(
    (name) => Number(gh(`repos/${repo}/compare/${DEFAULT_BRANCH}...${name}`, '--jq', '.ahead_by').trim()) > 0,
  ) ?? DEFAULT_BRANCH;

const now = new Date();
const title = buildTitle(now);
const body = buildBody(repo, now, branch);

// 本文は改行や記号を含むので、base64 にして outputs で渡す
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `title=${title}\nbody=${Buffer.from(body, 'utf8').toString('base64')}\nbranch=${branch}\n`,
  );
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
console.log(title);
console.log(`対象のブランチ: ${branch}`);
