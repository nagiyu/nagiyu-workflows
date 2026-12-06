import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { MARKER, buildBody, buildTitle, jstParts } from '../.github/actions/weekly-exploratory-test/report.mjs';

// 金曜 18:17 UTC は、JST では土曜 3:17
const NOW = new Date('2026-12-04T18:17:00Z');

describe('jstParts', () => {
  test('日付と時刻を JST で決める', () => {
    assert.deepEqual(jstParts(NOW), { date: '2026-12-05', time: '2026-12-05 03:17 JST' });
  });
});

describe('buildTitle', () => {
  test('日付は JST', () => {
    assert.equal(buildTitle(NOW), '[Exploratory] 探索的テスト (2026-12-05)');
  });
});

describe('buildBody', () => {
  const body = buildBody('nagiyu/nagiyu-admin', NOW);

  test('先頭にマーカーを持つ', () => {
    assert.ok(body.startsWith(`${MARKER}\n`));
  });

  test('作成日時を JST で書く', () => {
    assert.ok(body.includes('- 作成日時: 2026-12-05 03:17 JST'));
  });

  test('呼ぶ側のスキルを、呼ぶ側のリポジトリの絶対 URL で指す', () => {
    assert.ok(
      body.includes('https://github.com/nagiyu/nagiyu-admin/blob/HEAD/.claude/skills/exploratory-test/SKILL.md'),
    );
  });

  test('nagiyu-platform のスキルと文書を、絶対 URL で指す', () => {
    for (const path of [
      '.claude/skills/exploratory-test/SKILL.md',
      'docs/platform/rules/issues-and-prs.md',
      'docs/platform/rules/testing.md',
    ]) {
      assert.ok(body.includes(`https://github.com/nagiyu/nagiyu-platform/blob/develop/${path}`), path);
    }
  });

  test('起票の基準を書き写さない (正本は nagiyu-platform のスキル)', () => {
    assert.equal(body.match(/## 📝|対象外|人に尋ねる|人に聞いて/g), null);
  });

  test('相対リンクを持たない (Issue の本文では解決されない)', () => {
    assert.equal(body.match(/\]\((?!https:\/\/)[^)]*\)/g), null);
  });
});

test('find-issue.sh のマーカーと、本文のマーカーが同じ', () => {
  const script = readFileSync(
    new URL('../.github/actions/weekly-exploratory-test/find-issue.sh', import.meta.url),
    'utf8',
  );
  assert.ok(script.includes(`MARKER='${MARKER}'`));
});
