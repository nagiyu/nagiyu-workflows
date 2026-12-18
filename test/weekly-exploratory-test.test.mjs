import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  DEFAULT_BRANCH,
  MARKER,
  buildBody,
  buildTitle,
  integrationCandidates,
  jstParts,
} from '../.github/actions/weekly-exploratory-test/report.mjs';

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

describe('integrationCandidates', () => {
  test('版単位の integration を、版の小さい順に並べる (数字として比べる)', () => {
    assert.deepEqual(
      integrationCandidates(['integration/v0.10.0', 'integration/v1.0.0', 'integration/v0.9.1', 'integration/v0.10.1']),
      ['integration/v0.9.1', 'integration/v0.10.0', 'integration/v0.10.1', 'integration/v1.0.0'],
    );
  });

  test('Issue 単位の integration と、版の形でない名前は対象にしない', () => {
    assert.deepEqual(
      integrationCandidates([
        'integration/123-foo',
        'integration/v1.0',
        'integration/v1.0.0-rc',
        'integration/v1.0.0/sub',
        'develop',
        'integration/v2.0.0',
      ]),
      ['integration/v2.0.0'],
    );
  });

  test('無ければ空', () => {
    assert.deepEqual(integrationCandidates([]), []);
  });

  test('既定のブランチは develop', () => {
    assert.equal(DEFAULT_BRANCH, 'develop');
  });
});

describe('buildBody', () => {
  const body = buildBody('nagiyu/nagiyu-admin', NOW, 'integration/v0.9.1');

  test('対象のブランチを書く', () => {
    assert.ok(body.includes('- 対象のブランチ: `integration/v0.9.1`'));
    assert.ok(body.includes('対象のブランチ (`integration/v0.9.1`) を checkout して'));
  });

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

  test('閉じるのは、起票した Issue の版を付けるところまで終えてから', () => {
    assert.ok(body.includes('起票した Issue の版を付けるところまで終えてから'));
    assert.ok(!body.includes('結果を残したら、この Issue をクローズします'));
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
