// dev-lock の入口。dev のロックを取る。
// ほかのブランチのロックで取れなければ、妨げているロックを出し、deploy=false で成功で終わる。
// hold-only なら、デプロイせずに自分の PR のロックを持ち越しに付け替え、deploy=false で終わる
import { appendFileSync } from 'node:fs';
import { acquire, describeLock, holdOnly } from './dev-lock.mjs';
import { createS3 } from './s3.mjs';

const env = process.env;
function bool(name, value) {
  if (!['true', 'false'].includes(value)) throw new Error(`${name} は true か false で渡してください: ${value}`);
  return value === 'true';
}

try {
  const hold = bool('hold', env.DEV_LOCK_HOLD);
  const only = bool('hold-only', env.DEV_LOCK_HOLD_ONLY);
  const s3 = createS3(env.DEV_LOCK_BUCKET);
  const target = { s3, repository: env.DEV_LOCK_REPOSITORY, branch: env.DEV_LOCK_BRANCH, prNumber: env.DEV_LOCK_PR_NUMBER };
  const lines = [];
  const warnings = [];
  let key = '';
  let deploy = false;
  if (only) {
    const result = holdOnly(target);
    lines.push(...result.log, 'hold-only なので、デプロイしません。');
    key = result.key;
  } else {
    const result = acquire({ ...target, hold, mergedFrom: env.DEV_LOCK_MERGED_FROM });
    lines.push(...result.log);
    if (result.ok) {
      lines.push(`dev のロックを取りました: \`${result.key}\``);
      key = result.key;
      deploy = true;
    } else {
      lines.push('ほかのブランチが dev のロックを持っているため、デプロイしません。', '');
      for (const lock of result.blockers) {
        lines.push(`- ${describeLock(lock)}`);
        warnings.push(`ほかのブランチが dev のロックを持っているため、デプロイしません: ${describeLock(lock)}`);
      }
    }
  }
  for (const line of lines) console.log(line);
  for (const warning of warnings) console.log(`::warning::${warning}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `deploy=${deploy}\nkey=${key}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
} catch (error) {
  console.error(`::error::${error.message}`);
  process.exit(1);
}
