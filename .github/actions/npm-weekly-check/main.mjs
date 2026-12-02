// npm-weekly-check の入口。collect.sh が書き出したプロジェクトごとの npm audit と npm outdated の出力から、
// Issue のタイトルと本文を作り、GITHUB_OUTPUT と step summary に書く。報告することが無ければ、タイトルと本文を空にする
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBody, buildTitle, hasFindings, projectLabel, summarizeAudit, summarizeOutdated } from './report.mjs';

const resultDir = process.env.NPM_WEEKLY_CHECK_RESULT_DIR;
const read = (name) => {
  const path = join(resultDir, name);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
};

const projects = read('projects')
  .split('\n')
  .filter((dir) => dir !== '')
  .map((dir, i) => {
    const audit = summarizeAudit(read(`${i + 1}-audit.json`));
    if (audit.error) console.log(`::warning::npm audit の結果を取得できませんでした (${dir})`);
    const outdated = summarizeOutdated(read(`${i + 1}-outdated.json`));
    if (outdated.error) console.log(`::warning::npm outdated の結果を取得できませんでした (${dir})`);
    return { dir, audit, outdated };
  });

const summary = (text) => {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  console.log(text);
};

if (!hasFindings(projects)) {
  const checked = projects.map(({ dir }) => projectLabel(dir)).join(', ');
  summary(
    projects.length === 0
      ? 'npm プロジェクト (package-lock.json のあるディレクトリ) が見つからないため、Issue を立てません。\n'
      : `報告することが無いため、Issue を立てません。調べたプロジェクト: ${checked}\n`,
  );
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'title=\nbody=\n');
  process.exit(0);
}

const now = new Date();
const title = buildTitle(now);
const body = buildBody(projects, now);

// 本文は改行や記号を含むので、base64 にして outputs で渡す
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `title=${title}\nbody=${Buffer.from(body, 'utf8').toString('base64')}\n`,
  );
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
console.log(title);
