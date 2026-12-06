// weekly-exploratory-test の入口。Issue のタイトルと本文を作り、GITHUB_OUTPUT と step summary に書く
import { appendFileSync } from 'node:fs';
import { buildBody, buildTitle } from './report.mjs';

const now = new Date();
const title = buildTitle(now);
const body = buildBody(process.env.GH_REPO, now);

// 本文は改行や記号を含むので、base64 にして outputs で渡す
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `title=${title}\nbody=${Buffer.from(body, 'utf8').toString('base64')}\n`,
  );
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
console.log(title);
