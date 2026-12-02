// docs-sources の入口。作業ディレクトリ (呼ぶ側のリポジトリのルート) を検査し、
// 結果を GITHUB_OUTPUT と step summary に書く。問題があれば終了コード 1 で終わる
import { appendFileSync } from 'node:fs';
import { checkDocs, truncateBody } from './docs-sources.mjs';

const { ok, body, errors, summary } = checkDocs({
  root: process.cwd(),
  docsDir: process.env.DOCS_SOURCES_DOCS_DIR,
  baseRef: process.env.DOCS_SOURCES_BASE_REF,
});

for (const line of errors) console.error(line);
if (summary) console.log(summary);

// 失敗しても、コメントの job に渡す outputs を先に書いてから終了する。
// 本文は改行や記号を含むので、base64 にして渡す
const out = process.env.GITHUB_OUTPUT;
if (out) {
  const encoded = Buffer.from(truncateBody(body), 'utf8').toString('base64');
  appendFileSync(out, `result=${ok ? 'success' : 'failure'}\nbody=${encoded}\n`);
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${body}\n`);

process.exit(ok ? 0 : 1);
