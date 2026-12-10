import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findPull, selectMergedPull } from '../.github/actions/dev-lock-pr/find-pr.mjs';
import { acquire, holdOnly, lockKey, parseLocks } from '../.github/actions/dev-lock/dev-lock.mjs';
import { currentBody, currentKey } from '../.github/actions/dev-lock-current/current.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// S3 の代わり。キーの集合だけを持つ
function memoryS3(keys = []) {
  const store = new Set(keys);
  return {
    store,
    list: (prefix) => [...store].filter((k) => k.startsWith(prefix)).sort(),
    put: (key) => store.add(key),
    del: (key) => store.delete(key),
  };
}

describe('selectMergedPull', () => {
  const pulls = [
    { number: 3, merged_at: null, merge_commit_sha: 'aaa' },
    { number: 2, merged_at: '2026-12-01T00:00:00Z', merge_commit_sha: 'bbb' },
    { number: 1, merged_at: '2026-11-01T00:00:00Z', merge_commit_sha: 'aaa' },
  ];

  test('マージ済みで、merge_commit_sha が先頭のコミットに一致する PR を選ぶ', () => {
    assert.equal(selectMergedPull(pulls, 'aaa').number, 1);
    assert.equal(selectMergedPull(pulls, 'bbb').number, 2);
  });

  test('一致しなければ null', () => {
    assert.equal(selectMergedPull(pulls, 'ccc'), null);
  });
});

describe('findPull', () => {
  const pull = { number: 7, merged_at: '2026-12-01T00:00:00Z', merge_commit_sha: 'abc', head: { ref: 'integration/v1.0.0' } };

  test('push では、base が自分のブランチの閉じた PR を、更新の新しい順に探す', async () => {
    const paths = [];
    const result = await findPull({
      request: async (p) => (paths.push(p), [pull]),
      eventName: 'push',
      sha: 'abc',
      branch: 'develop',
      prNumber: '',
    });
    assert.deepEqual(result, { found: true, number: 7, headRef: 'integration/v1.0.0' });
    assert.deepEqual(paths, ['pulls?state=closed&base=develop&sort=updated&direction=desc&per_page=100']);
  });

  test('push で引けなければ、found を false にする (失敗にしない)', async () => {
    const result = await findPull({ request: async () => [pull], eventName: 'push', sha: 'zzz', branch: 'develop', prNumber: '' });
    assert.deepEqual(result, { found: false, number: '', headRef: '' });
  });

  test('pr-number を渡したら、探さずにその PR を使う', async () => {
    const paths = [];
    const result = await findPull({
      request: async (p) => (paths.push(p), pull),
      eventName: 'workflow_dispatch',
      sha: 'zzz',
      branch: 'develop',
      prNumber: '7',
    });
    assert.deepEqual(result, { found: true, number: 7, headRef: 'integration/v1.0.0' });
    assert.deepEqual(paths, ['pulls/7']);
  });

  test('push 以外で pr-number が無ければ失敗する', async () => {
    await assert.rejects(
      findPull({ request: async () => [], eventName: 'workflow_dispatch', sha: 'abc', branch: 'develop', prNumber: '' }),
      /pr-number を渡してください/,
    );
  });

  test('pr-number が番号でなければ失敗する', async () => {
    await assert.rejects(
      findPull({ request: async () => pull, eventName: 'workflow_dispatch', sha: '', branch: '', prNumber: '7; rm' }),
      /PR の番号ではありません/,
    );
  });
});

describe('parseLocks', () => {
  test('`/` を含むブランチ名と、持ち越しを読み分ける', () => {
    assert.deepEqual(parseLocks(['app/integration/v1.0.0/pr-12.hold', 'app/develop/pr-3'], 'app'), [
      { key: 'app/integration/v1.0.0/pr-12.hold', branch: 'integration/v1.0.0', prNumber: '12', hold: true },
      { key: 'app/develop/pr-3', branch: 'develop', prNumber: '3', hold: false },
    ]);
  });

  test('current と、ほかのリポジトリのキーは、ロックとして数えない', () => {
    assert.deepEqual(parseLocks(['app/current', 'app-other/develop/pr-1', 'app/develop/note'], 'app'), []);
  });
});

describe('acquire', () => {
  test('ロックが無ければ、自分のロックを置く', () => {
    const s3 = memoryS3(['app/current']);
    const result = acquire({ s3, repository: 'app', branch: 'integration/v1.0.0', prNumber: '5' });
    assert.equal(result.ok, true);
    assert.equal(result.key, 'app/integration/v1.0.0/pr-5');
    assert.ok(s3.store.has('app/integration/v1.0.0/pr-5'));
  });

  test('同じブランチのロックは妨げない', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-4.hold']);
    const result = acquire({ s3, repository: 'app', branch: 'integration/v1.0.0', prNumber: '5' });
    assert.equal(result.ok, true);
    assert.deepEqual([...s3.store].sort(), ['app/integration/v1.0.0/pr-4.hold', 'app/integration/v1.0.0/pr-5']);
  });

  test('ほかのブランチのロックがあれば止まり、何も書かない', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-4.hold', 'other/develop/pr-1']);
    const result = acquire({ s3, repository: 'app', branch: 'integration/v1.1.0', prNumber: '9' });
    assert.equal(result.ok, false);
    assert.deepEqual(
      result.blockers.map((b) => [b.branch, b.prNumber, b.hold]),
      [['integration/v1.0.0', '4', true]],
    );
    assert.deepEqual([...s3.store].sort(), ['app/integration/v1.0.0/pr-4.hold', 'other/develop/pr-1']);
  });

  test('hold なら、キーを pr-{番号}.hold に付け替える', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-5']);
    const result = acquire({ s3, repository: 'app', branch: 'integration/v1.0.0', prNumber: '5', hold: true });
    assert.equal(result.key, 'app/integration/v1.0.0/pr-5.hold');
    assert.deepEqual([...s3.store], ['app/integration/v1.0.0/pr-5.hold']);
  });

  test('hold でなくても、同じ PR の持ち越しのロックは外さない', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-5.hold']);
    const result = acquire({ s3, repository: 'app', branch: 'integration/v1.0.0', prNumber: '5' });
    assert.equal(result.key, 'app/integration/v1.0.0/pr-5.hold');
    assert.deepEqual([...s3.store], ['app/integration/v1.0.0/pr-5.hold']);
  });

  test('develop では、判定より前に、マージ元のロックを持ち越しも含めてすべて消す', () => {
    const s3 = memoryS3([
      'app/integration/v1.0.0/pr-4.hold',
      'app/integration/v1.0.0/pr-5',
      'app/integration/v1.0.0/sub/pr-6',
    ]);
    const result = acquire({ s3, repository: 'app', branch: 'develop', prNumber: '8', mergedFrom: 'integration/v1.0.0' });
    assert.equal(result.ok, false, '別のブランチ (integration/v1.0.0/sub) のロックは消さない');
    assert.deepEqual([...s3.store].sort(), ['app/integration/v1.0.0/sub/pr-6']);
  });

  test('develop でなければ、merged-from を渡されてもロックを消さない', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-4']);
    const result = acquire({ s3, repository: 'app', branch: 'integration/v1.1.0', prNumber: '8', mergedFrom: 'integration/v1.0.0' });
    assert.equal(result.ok, false);
    assert.ok(s3.store.has('app/integration/v1.0.0/pr-4'));
  });

  test('pr-number が番号でなければ失敗する', () => {
    assert.throws(() => acquire({ s3: memoryS3(), repository: 'app', branch: 'develop', prNumber: '' }), /PR の番号ではありません/);
  });

  test('lockKey', () => {
    assert.equal(lockKey('app', 'integration/v1.0.0', 5, true), 'app/integration/v1.0.0/pr-5.hold');
  });
});

describe('holdOnly', () => {
  test('自分の PR のロックを、持ち越しに付け替える', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-5', 'app/integration/v1.0.0/pr-6', 'app/current']);
    const result = holdOnly({ s3, repository: 'app', branch: 'integration/v1.0.0', prNumber: '5' });
    assert.equal(result.key, 'app/integration/v1.0.0/pr-5.hold');
    assert.deepEqual([...s3.store].sort(), ['app/current', 'app/integration/v1.0.0/pr-5.hold', 'app/integration/v1.0.0/pr-6']);
  });

  test('すでに持ち越しなら、そのままにする (元のロックが残っていれば消す)', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-5.hold', 'app/integration/v1.0.0/pr-5']);
    const result = holdOnly({ s3, repository: 'app', branch: 'integration/v1.0.0', prNumber: '5' });
    assert.equal(result.key, 'app/integration/v1.0.0/pr-5.hold');
    assert.deepEqual([...s3.store], ['app/integration/v1.0.0/pr-5.hold']);
  });

  test('自分の PR のロックが無ければ失敗し、何も書かない', () => {
    const s3 = memoryS3(['app/integration/v1.0.0/pr-6', 'app/integration/v1.1.0/pr-5']);
    assert.throws(
      () => holdOnly({ s3, repository: 'app', branch: 'integration/v1.0.0', prNumber: '5' }),
      /付け替えるロックがありません/,
    );
    assert.deepEqual([...s3.store].sort(), ['app/integration/v1.0.0/pr-6', 'app/integration/v1.1.0/pr-5']);
  });

  test('pr-number が番号でなければ失敗する', () => {
    assert.throws(() => holdOnly({ s3: memoryS3(), repository: 'app', branch: 'develop', prNumber: 'x' }), /PR の番号ではありません/);
  });
});

describe('current', () => {
  test('キーと本文', () => {
    assert.equal(currentKey('app'), 'app/current');
    assert.deepEqual(JSON.parse(currentBody({ branch: 'develop', commit: 'abc' })), { branch: 'develop', commit: 'abc' });
  });
});

// 入口のスクリプトを、偽の aws CLI (test/fixtures/dev-lock/bin/aws) で動かす
describe('入口のスクリプト', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dev-lock-test-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function run(script, env) {
    return spawnSync(process.execPath, [join(ROOT, script)], {
      encoding: 'utf8',
      env: {
        PATH: `${join(ROOT, 'test/fixtures/dev-lock/bin')}:${process.env.PATH}`,
        FAKE_S3_DIR: dir,
        ...env,
      },
    });
  }
  const keys = () => readdirSync(join(dir, 'b')).map(decodeURIComponent).sort();
  // 入口を動かし、終了コードと、GITHUB_OUTPUT に書いた出力を返す
  const lock = (env) => {
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const result = run('.github/actions/dev-lock/main.mjs', {
      DEV_LOCK_BUCKET: 'b',
      DEV_LOCK_REPOSITORY: 'app',
      DEV_LOCK_HOLD: 'false',
      DEV_LOCK_HOLD_ONLY: 'false',
      DEV_LOCK_MERGED_FROM: '',
      GITHUB_OUTPUT: output,
      ...env,
    });
    const outputs = Object.fromEntries(
      readFileSync(output, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => line.split(/=(.*)/s).slice(0, 2)),
    );
    return { ...result, outputs };
  };

  test('取って、ほかのブランチで止まり (失敗にしない)、develop へのマージで片付けて取る', () => {
    const first = lock({ DEV_LOCK_BRANCH: 'integration/v1.0.0', DEV_LOCK_PR_NUMBER: '5', DEV_LOCK_HOLD: 'true' });
    assert.equal(first.status, 0);
    assert.deepEqual(first.outputs, { deploy: 'true', key: 'app/integration/v1.0.0/pr-5.hold' });
    const blocked = lock({ DEV_LOCK_BRANCH: 'integration/v1.1.0', DEV_LOCK_PR_NUMBER: '6' });
    assert.equal(blocked.status, 0, blocked.stderr);
    assert.deepEqual(blocked.outputs, { deploy: 'false', key: '' });
    assert.match(blocked.stdout, /::warning::.*integration\/v1\.0\.0 の PR #5 \(持ち越し\)/);
    const develop = lock({ DEV_LOCK_BRANCH: 'develop', DEV_LOCK_PR_NUMBER: '7', DEV_LOCK_MERGED_FROM: 'integration/v1.0.0' });
    assert.equal(develop.status, 0);
    assert.equal(develop.outputs.deploy, 'true');
    assert.deepEqual(keys(), ['app/develop/pr-7']);
  });

  test('hold-only は、デプロイせずに付け替え、自分の PR のロックが無ければ失敗する', () => {
    assert.equal(lock({ DEV_LOCK_BRANCH: 'integration/v1.0.0', DEV_LOCK_PR_NUMBER: '5' }).status, 0);
    const missing = lock({ DEV_LOCK_BRANCH: 'integration/v1.0.0', DEV_LOCK_PR_NUMBER: '6', DEV_LOCK_HOLD_ONLY: 'true' });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /付け替えるロックがありません/);
    const held = lock({ DEV_LOCK_BRANCH: 'integration/v1.0.0', DEV_LOCK_PR_NUMBER: '5', DEV_LOCK_HOLD_ONLY: 'true' });
    assert.equal(held.status, 0, held.stderr);
    assert.deepEqual(held.outputs, { deploy: 'false', key: 'app/integration/v1.0.0/pr-5.hold' });
    assert.deepEqual(keys(), ['app/integration/v1.0.0/pr-5.hold']);
  });

  test('hold / hold-only が true / false でなければ失敗する', () => {
    const hold = lock({ DEV_LOCK_BRANCH: 'develop', DEV_LOCK_PR_NUMBER: '7', DEV_LOCK_HOLD: 'yes' });
    assert.equal(hold.status, 1);
    assert.match(hold.stderr, /hold は true か false/);
    const only = lock({ DEV_LOCK_BRANCH: 'develop', DEV_LOCK_PR_NUMBER: '7', DEV_LOCK_HOLD_ONLY: '' });
    assert.equal(only.status, 1);
    assert.match(only.stderr, /hold-only は true か false/);
  });

  test('dev-lock-current は、ブランチとコミットを current に書く', () => {
    const result = run('.github/actions/dev-lock-current/main.mjs', {
      DEV_LOCK_CURRENT_BUCKET: 'b',
      DEV_LOCK_CURRENT_REPOSITORY: 'app',
      DEV_LOCK_CURRENT_BRANCH: 'integration/v1.0.0',
      DEV_LOCK_CURRENT_COMMIT: 'abc',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'b', encodeURIComponent('app/current')), 'utf8')), {
      branch: 'integration/v1.0.0',
      commit: 'abc',
    });
  });
});
