// 探索的テストの週次の Issue のタイトルと本文を作る。本文はサービスに依らず、サービスごとに違うことは呼ぶ側の exploratory-test スキルに持つ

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

/** Issue のタイトル */
export function buildTitle(now) {
  return `[Exploratory] 探索的テスト (${jstParts(now).date})`;
}

/**
 * Issue の本文
 * @param {string} repo 呼ぶ側のリポジトリ (`owner/name`)。Issue の本文の相対リンクは解決されないので、スキルを絶対 URL で指すために使う
 */
export function buildBody(repo, now) {
  return `${MARKER}
## 🔎 週次の探索的テスト

この Issue は自動作成されました。このリポジトリのサービスをローカルで起動して探索的にテストし、見つかった問題を Issue として起票してください。

## 📋 実行情報

- 作成日時: ${jstParts(now).time}

---

## 🎯 この Issue の責務

この Issue で行うのは、探索と、見つかった問題の起票までです。修正は、起票した各 Issue で行います。

手順は、次の 2 つを読んで進めます。

- このリポジトリの [\`exploratory-test\`](https://github.com/${repo}/blob/HEAD/${SKILL_PATH}) スキル: このサービスの起動の手順と勘所、偽のサーバー
- nagiyu-platform の [\`exploratory-test\`](${PLATFORM_URL}/${SKILL_PATH}) スキル: 探索的テストの指針

1. このリポジトリのサービスをローカルで起動して探索する
2. 見つかったものごとに、起票するか・既存の Issue に追記するか・見送るかを決める
3. 起票すると決めたものごとに Issue を起票する (既存の Issue と重なるものは、既存の Issue への追記にする)
4. 起票した Issue (と追記した Issue) の一覧をこの Issue にコメントで残し、人に見せる。見送ったものは記録しない
5. この Issue をクローズする

起票の前に、人の承認は取らない。起票した Issue は、人が後で確認する。人に尋ねるのは、判断に悩むものだけにする。

---

## 📝 起票の基準

- 対象はバグと、利用者に影響があるもの。リファクタ・テスト・docs・開発環境だけの問題は対象外とする
- 細かいものも 1 件ずつ起票し、束ねない (束ねると Issue が膨らみ続ける)
- 同じ原因が複数のサービスにあるものに限り、横断の 1 本にまとめてよい。まとめるか迷うときは、人に聞いて決める
- Issue には、現象・再現手順・原因 (該当ファイル) を書く。直し方は書かない
- 仕様が決まっていないために判断できないものは、「決まっていないこと」として書く
- タイトルとラベルは [Issue の分類](${PLATFORM_URL}/docs/platform/rules/issues-and-prs.md) に従う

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
