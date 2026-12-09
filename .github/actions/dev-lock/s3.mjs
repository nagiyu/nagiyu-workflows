// aws CLI で S3 を呼ぶ。dev-lock と dev-lock-current が使う
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function aws(args) {
  return execFileSync('aws', ['s3api', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function createS3(bucket) {
  return {
    // aws CLI は、ページをまたいだ一覧を 1 つにまとめて返す
    list(prefix) {
      const out = aws(['list-objects-v2', '--bucket', bucket, '--prefix', prefix, '--output', 'json']).trim();
      if (!out) return [];
      return (JSON.parse(out).Contents ?? []).map((c) => c.Key);
    },
    // 本文が無ければ、空のオブジェクトを置く。本文はファイルで渡す (標準入力は、CLI が読み直せないことがある)
    put(key, body = '') {
      const args = ['put-object', '--bucket', bucket, '--key', key, '--output', 'json'];
      if (!body) {
        aws(args);
        return;
      }
      const dir = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'dev-lock-'));
      try {
        const file = join(dir, 'body');
        writeFileSync(file, body);
        aws([...args, '--body', file]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    del(key) {
      aws(['delete-object', '--bucket', bucket, '--key', key, '--output', 'json']);
    },
  };
}
