// 探索的テストの週次の Issue のタイトルと本文を作る。本文はサービスに依らず、サービスごとに違うことは呼ぶ側の exploratory-test スキルに持つ。
// 起票の基準の正本は nagiyu-platform の exploratory-test スキルなので、本文には書き写さず、スキルを指すだけにする

/** 自分が立てた Issue を見分ける隠しマーカー。find-issue.sh と同じ値にする */
export const MARKER = '<!-- nagiyu-workflows:weekly-exploratory-test -->';

const PLATFORM_URL = 'https://github.com/nagiyu/nagiyu-platform/blob/develop';
const SKILL_PATH = '.claude/skills/exploratory-test/SKILL.md';

/** JST の日付と時刻。実行時刻 (金曜 18:17 UTC など) は UTC では前日にあたりうるため、JST で決める */
export function jstParts(date) {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const day = `${jst.getUTCFullYear()}-${pad(jst.getUTCMonth() + 1)}-${pad(jst.getUTCDate())}`;
  return { date: day, time: `${day} ${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())} JST` };
}

/** 探索の対象にする integration の名前の形。版単位の integration だけを対象にし、Issue 単位のもの (`integration/123-slug`) は見ない */
const INTEGRATION_PATTERN = /^integration\/v([0-9]+)\.([0-9]+)\.([0-9]+)$/;

/** 中身のある integration が無いときに探索する、既定のブランチ */
export const DEFAULT_BRANCH = 'develop';

/**
 * ブランチの名前の一覧から、版単位の integration (`integration/vX.Y.Z`) を、版の小さい順に並べる。
 * 中身があるか (develop に無いコミットを持つか) は、この順に確かめる
 */
export function integrationCandidates(branches) {
  return branches
    .map((name) => ({ name, m: INTEGRATION_PATTERN.exec(name) }))
    .filter(({ m }) => m !== null)
    .map(({ name, m }) => ({ name, parts: [Number(m[1]), Number(m[2]), Number(m[3])] }))
    .sort((a, b) => a.parts[0] - b.parts[0] || a.parts[1] - b.parts[1] || a.parts[2] - b.parts[2])
    .map(({ name }) => name);
}

/** Issue のタイトル */
export function buildTitle(now) {
  return `[Exploratory] 探索的テスト (${jstParts(now).date})`;
}

/**
 * Issue の本文
 * @param {string} repo 呼ぶ側のリポジトリ (`owner/name`)。Issue の本文の相対リンクは解決されないので、スキルを絶対 URL で指すために使う
 * @param {string} branch 探索するブランチ
 */
export function buildBody(repo, now, branch) {
  return `${MARKER}
## 🔎 週次の探索的テスト

この Issue は自動作成されました。このリポジトリのサービスをローカルで起動して探索的にテストし、見つかった問題を Issue として起票してください。

## 📋 実行情報

- 作成日時: ${jstParts(now).time}
- 対象のブランチ: \`${branch}\`

---

## 🎯 この Issue の責務

この Issue で行うのは、このリポジトリのサービスの探索と、見つかった問題の起票までです。修正は、起票した各 Issue で行います。

探索は、対象のブランチ (\`${branch}\`) を checkout して行います。中身のある \`integration/vX.Y.Z\` (develop に無いコミットを持つもの) のうち、版がいちばん小さいものを選んでおり、無ければ develop です。

進め方と起票の基準は、次の 2 つのスキルに従います。

- このリポジトリの [\`exploratory-test\`](https://github.com/${repo}/blob/HEAD/${SKILL_PATH}) スキル: このサービスの起動の手順と勘所、偽のサーバー
- nagiyu-platform の [\`exploratory-test\`](${PLATFORM_URL}/${SKILL_PATH}) スキル: 探索的テストの指針、起票の基準、結果の見せ方

この Issue をクローズするのは、nagiyu-platform のスキルの流れを、起票した Issue の版を付けるところまで終えてからです。版が決まるのを待つ間は、開いたままにします。

---

## 🧪 起票した Issue の扱い

探索で毎回確実に再現する問題や、守るべき振る舞いは、E2E に組み込む候補になります。組み込むかどうかは、起票した Issue の中で検討します。

---

## 📚 参考ドキュメント

- [Issue の分類](${PLATFORM_URL}/docs/platform/rules/issues-and-prs.md)
- [テスト戦略](${PLATFORM_URL}/docs/platform/rules/testing.md)

---

**自動作成**: nagiyu/nagiyu-workflows の \`weekly-exploratory-test\`
`;
}
