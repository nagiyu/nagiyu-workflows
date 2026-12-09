// dev-lock-current の入口。S3 の呼び方は dev-lock と共通にする (同じタグの中にあるので、版がずれない)
import { createS3 } from '../dev-lock/s3.mjs';
import { currentBody, currentKey } from './current.mjs';

const env = process.env;
try {
  const key = currentKey(env.DEV_LOCK_CURRENT_REPOSITORY);
  const body = currentBody({ branch: env.DEV_LOCK_CURRENT_BRANCH, commit: env.DEV_LOCK_CURRENT_COMMIT });
  createS3(env.DEV_LOCK_CURRENT_BUCKET).put(key, body);
  console.log(`dev に載っているものを書きました: \`${key}\``);
  console.log(body);
} catch (error) {
  console.error(`::error::${error.message}`);
  process.exit(1);
}
