// npm-weekly-check の入口。npm audit と npm outdated の出力、nagiyu-workflows のタグ (ファイル) と、
// 作業ディレクトリの .github/workflows から Issue のタイトルと本文を作り、
// GITHUB_OUTPUT と step summary に書く
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import {
  WORKFLOWS_REPO,
  buildBody,
  buildTitle,
  summarizeAudit,
  summarizeOutdated,
  summarizeWorkflowRefs,
} from './report.mjs';

const read = (path) => (path && existsSync(path) ? readFileSync(path, 'utf8') : '');

const audit = summarizeAudit(read(process.env.NPM_WEEKLY_CHECK_AUDIT_FILE));
if (audit.error) console.log('::warning::npm audit の結果を取得できませんでした');
const outdated = summarizeOutdated(read(process.env.NPM_WEEKLY_CHECK_OUTDATED_FILE));
if (outdated.error) console.log('::warning::npm outdated の結果を取得できませんでした');

// 呼ぶ側のワークフローは .github/workflows の直下にだけ置ける。フォルダが無ければ参照も無い
const WORKFLOWS_DIR = '.github/workflows';
const workflowFiles = existsSync(WORKFLOWS_DIR)
  ? readdirSync(WORKFLOWS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
      .map((entry) => `${WORKFLOWS_DIR}/${entry.name}`)
      .map((path) => ({ path, content: readFileSync(path, 'utf8') }))
  : [];
const workflowRefs = summarizeWorkflowRefs(read(process.env.NPM_WEEKLY_CHECK_TAGS_FILE), workflowFiles);
if (workflowRefs.error) console.log(`::warning::${WORKFLOWS_REPO} のタグを取得できませんでした`);

const now = new Date();
const title = buildTitle(now);
const body = buildBody(audit, outdated, now, workflowRefs);

// 本文は改行や記号を含むので、base64 にして outputs で渡す
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `title=${title}\nbody=${Buffer.from(body, 'utf8').toString('base64')}\n`,
  );
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
console.log(title);
