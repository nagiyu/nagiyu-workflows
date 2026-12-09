import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { parseMilestoneLines, pickPatchMilestone } from '../.github/actions/npm-weekly-check-issue/milestone.mjs';

const SCRIPT = fileURLToPath(new URL('../.github/actions/npm-weekly-check-issue/milestone.mjs', import.meta.url));

// 今の版が v0.9.0 のときの並び
const LINEUP = [
  { number: 1, title: 'Backlogs' },
  { number: 2, title: 'v1.0.0' },
  { number: 3, title: 'v0.10.0' },
  { number: 4, title: 'v0.11.0' },
  { number: 5, title: 'v0.12.0' },
  { number: 6, title: 'v0.9.1' },
];

describe('pickPatchMilestone', () => {
  test('並びの中の、次のパッチ版を選ぶ', () => {
    assert.equal(pickPatchMilestone(LINEUP), 6);
  });

  test('出した版より小さいパッチ版が残っていれば、版の大きいほうを選ぶ (数字として比べる)', () => {
    assert.equal(
      pickPatchMilestone([
        { number: 7, title: 'v0.9.2' },
        { number: 8, title: 'v0.10.1' },
        { number: 9, title: 'v0.11.0' },
      ]),
      8,
    );
  });

  test('パッチ版が無ければ null', () => {
    assert.equal(pickPatchMilestone(LINEUP.filter(({ number }) => number !== 6)), null);
  });

  test('マイルストーンが無ければ null', () => {
    assert.equal(pickPatchMilestone([]), null);
  });

  test('版の形でない名前は対象にしない', () => {
    assert.equal(
      pickPatchMilestone([
        { number: 1, title: 'v1.0.1-rc' },
        { number: 2, title: '1.0.1' },
        { number: 3, title: 'v1.0' },
      ]),
      null,
    );
  });
});

describe('parseMilestoneLines', () => {
  test('1 行に 1 つの JSON を読み、空行は飛ばす', () => {
    assert.deepEqual(parseMilestoneLines('{"number":1,"title":"v0.9.1"}\n\n{"number":2,"title":"Backlogs"}\n'), [
      { number: 1, title: 'v0.9.1' },
      { number: 2, title: 'Backlogs' },
    ]);
  });
});

describe('スクリプトとして呼ぶ', () => {
  const run = (input) => execFileSync('node', [SCRIPT], { input, encoding: 'utf8' });

  test('選んだ番号を出力する', () => {
    assert.equal(run(LINEUP.map((m) => JSON.stringify(m)).join('\n')), '6\n');
  });

  test('無ければ何も出力しない', () => {
    assert.equal(run(''), '');
  });
});
