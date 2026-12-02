// npm-weekly-check の入口。npm audit と npm outdated の出力 (ファイル) から Issue のタイトルと本文を作り、
// GITHUB_OUTPUT と step summary に書く
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { buildBody, buildTitle, summarizeAudit, summarizeOutdated } from './report.mjs';

const read = (path) => (path && existsSync(path) ? readFileSync(path, 'utf8') : '');

const audit = summarizeAudit(read(process.env.NPM_WEEKLY_CHECK_AUDIT_FILE));
if (audit.error) console.log('::warning::npm audit の結果を取得できませんでした');
const outdated = summarizeOutdated(read(process.env.NPM_WEEKLY_CHECK_OUTDATED_FILE));
if (outdated.error) console.log('::warning::npm outdated の結果を取得できませんでした');

const now = new Date();
const title = buildTitle(now);
const body = buildBody(audit, outdated, now);

// 本文は改行や記号を含むので、base64 にして outputs で渡す
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `title=${title}\nbody=${Buffer.from(body, 'utf8').toString('base64')}\n`,
  );
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
console.log(title);
