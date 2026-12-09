// dev-lock の判定と操作。S3 の呼び出しは s3 ({ list(prefix), put(key), del(key) }) として受け取る

// develop へのマージで走るときだけ、マージ元のロックを片付ける
export const DEVELOP_BRANCH = 'develop';

export function lockKey(repository, branch, prNumber, hold = false) {
  return `${repository}/${branch}/pr-${prNumber}${hold ? '.hold' : ''}`;
}

// キーの一覧から、ロックだけを取り出す。`{リポジトリ名}/current` などのロックでないキーは捨てる。
// ブランチ名は `/` を含みうるので、末尾の `pr-{番号}` より前をすべてブランチ名とする
export function parseLocks(keys, repository) {
  const prefix = `${repository}/`;
  const locks = [];
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue;
    const m = /^(.+)\/pr-([1-9][0-9]*)(\.hold)?$/.exec(key.slice(prefix.length));
    if (!m) continue;
    locks.push({ key, branch: m[1], prNumber: m[2], hold: Boolean(m[3]) });
  }
  return locks;
}

export function describeLock(lock) {
  return `${lock.branch} の PR #${lock.prNumber}${lock.hold ? ' (持ち越し)' : ''}: \`${lock.key}\``;
}

function checkPrNumber(prNumber) {
  if (!/^[1-9][0-9]*$/.test(String(prNumber))) throw new Error(`pr-number が PR の番号ではありません: ${prNumber}`);
}

// ロックを取る。取れなければ ok: false と、妨げているロックを返す
export function acquire({ s3, repository, branch, prNumber, hold = false, mergedFrom = '' }) {
  checkPrNumber(prNumber);
  const log = [];

  // マージ元の片付けは、ロックの判定より前に行う。マージ元のロックが、develop のデプロイを妨げないようにするため
  if (branch === DEVELOP_BRANCH && mergedFrom && mergedFrom !== branch) {
    for (const lock of parseLocks(s3.list(`${repository}/${mergedFrom}/`), repository)) {
      if (lock.branch !== mergedFrom) continue;
      s3.del(lock.key);
      log.push(`マージ元のロックを消しました: ${describeLock(lock)}`);
    }
  }

  const locks = parseLocks(s3.list(`${repository}/`), repository);
  const blockers = locks.filter((l) => l.branch !== branch);
  if (blockers.length > 0) return { ok: false, blockers, log };

  const plain = lockKey(repository, branch, prNumber);
  const held = lockKey(repository, branch, prNumber, true);
  const keys = new Set(locks.map((l) => l.key));
  if (hold) {
    if (!keys.has(held)) {
      s3.put(held);
      log.push(`持ち越しのロックを置きました: \`${held}\``);
    }
    if (keys.has(plain)) {
      s3.del(plain);
      log.push(`持ち越しに付け替えたので、元のロックを消しました: \`${plain}\``);
    }
  } else if (!keys.has(plain) && !keys.has(held)) {
    // 持ち越しのロックがあれば、それを残す。持ち越しを外すのは、ロックを消す側である
    s3.put(plain);
    log.push(`ロックを置きました: \`${plain}\``);
  }
  return { ok: true, key: hold || keys.has(held) ? held : plain, blockers: [], log };
}

// デプロイせずに、自分の PR のロックを持ち越しに付け替える。
// 付け替えるのは、自分の PR がすでに持っているロックだけ。持っていなければ、dev に自分の資材が載っている保証が無いので失敗する
export function holdOnly({ s3, repository, branch, prNumber }) {
  checkPrNumber(prNumber);
  const log = [];
  const plain = lockKey(repository, branch, prNumber);
  const held = lockKey(repository, branch, prNumber, true);
  const keys = new Set(s3.list(`${repository}/${branch}/`));
  if (keys.has(held)) {
    if (keys.has(plain)) {
      s3.del(plain);
      log.push(`持ち越しのロックがあるので、元のロックを消しました: \`${plain}\``);
    } else {
      log.push(`すでに持ち越しになっています: \`${held}\``);
    }
    return { key: held, log };
  }
  if (!keys.has(plain)) throw new Error(`付け替えるロックがありません: ${plain}`);
  s3.put(held);
  s3.del(plain);
  log.push(`持ち越しに付け替えました: \`${plain}\` → \`${held}\``);
  return { key: held, log };
}
