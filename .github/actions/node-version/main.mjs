// node-version の入口。作業ディレクトリ (呼ぶ側のリポジトリのルート) を検査し、
// 結果を注釈と step summary に書く。問題があれば終了コード 1 で終わる
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { checkRepo, formatError } from './check-node-version.mjs';

// git に入っているファイルだけを見る。node_modules や cdk.out などの生成物を拾わないため
function listFiles(directory) {
  const out = execFileSync('git', ['ls-files', '-z', '--', directory], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean);
}

const { ok, errors, summary } = checkRepo({
  root: process.cwd(),
  nodeVersionFile: process.env.NODE_VERSION_FILE,
  directory: process.env.NODE_VERSION_DIRECTORY,
  listFiles,
});

for (const error of errors) console.error(formatError(error));
if (summary) console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [`## Node のメジャー版の検査: ${ok ? '成功' : '失敗'}`, ''];
  if (summary) lines.push(summary, '');
  for (const e of errors) lines.push(`- ${e.path ? `\`${e.path}${e.line ? `:${e.line}` : ''}\` ` : ''}${e.message}`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}

process.exit(ok ? 0 : 1);
