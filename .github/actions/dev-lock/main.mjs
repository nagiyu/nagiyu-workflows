// dev-lock の入口。dev のロックを取り、取れなければ、妨げているロックを出して終了コード 1 で終わる
import { appendFileSync } from 'node:fs';
import { acquire, describeLock } from './dev-lock.mjs';
import { createS3 } from './s3.mjs';

const env = process.env;
try {
  if (!['true', 'false'].includes(env.DEV_LOCK_HOLD)) throw new Error(`hold は true か false で渡してください: ${env.DEV_LOCK_HOLD}`);
  const result = acquire({
    s3: createS3(env.DEV_LOCK_BUCKET),
    repository: env.DEV_LOCK_REPOSITORY,
    branch: env.DEV_LOCK_BRANCH,
    prNumber: env.DEV_LOCK_PR_NUMBER,
    hold: env.DEV_LOCK_HOLD === 'true',
    mergedFrom: env.DEV_LOCK_MERGED_FROM,
  });
  const lines = [...result.log];
  if (result.ok) {
    lines.push(`dev のロックを取りました: \`${result.key}\``);
  } else {
    lines.push('ほかのブランチが dev のロックを持っているため、デプロイしません。', '');
    for (const lock of result.blockers) lines.push(`- ${describeLock(lock)}`);
  }
  for (const line of lines) console.log(line);
  if (!result.ok) console.error('::error::ほかのブランチが dev のロックを持っています');
  if (env.GITHUB_OUTPUT && result.ok) appendFileSync(env.GITHUB_OUTPUT, `key=${result.key}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  process.exit(result.ok ? 0 : 1);
} catch (error) {
  console.error(`::error::${error.message}`);
  process.exit(1);
}
