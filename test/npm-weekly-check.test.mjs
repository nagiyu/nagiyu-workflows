import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  AUDIT_FAILED,
  FAILED_CELL,
  MARKER,
  MAX_BODY_BYTES,
  OUTDATED_FAILED,
  WORKFLOW_REFS_FAILED,
  buildBody,
  buildTitle,
  hasFindings,
  jstParts,
  summarizeAudit,
  summarizeOutdated,
  summarizeWorkflowRefs,
  truncateBody,
} from '../.github/actions/npm-weekly-check/report.mjs';

const json = (value) => JSON.stringify(value);

const EMPTY_AUDIT = summarizeAudit(json({ vulnerabilities: {}, metadata: { vulnerabilities: {} } }));
const EMPTY_OUTDATED = summarizeOutdated('{}');
// 金曜 18:17 UTC は、JST では土曜 3:17
const NOW = new Date('2026-12-04T18:17:00Z');

describe('summarizeAudit', () => {
  test('件数と、Critical と High のパッケージ名 (ソート済み) を集める', () => {
    const raw = json({
      vulnerabilities: {
        zlib: { severity: 'high' },
        axios: { severity: 'critical' },
        ab: { severity: 'high' },
        lodash: { severity: 'moderate' },
      },
      metadata: { vulnerabilities: { low: 2, moderate: 1, high: 2, critical: 1 } },
    });
    assert.deepEqual(summarizeAudit(raw), {
      critical: 1,
      high: 2,
      moderate: 1,
      low: 2,
      criticalPackages: ['axios'],
      highPackages: ['ab', 'zlib'],
    });
  });

  test('metadata が欠けていれば 0 件とする', () => {
    assert.deepEqual(summarizeAudit('{}'), {
      critical: 0,
      high: 0,
      moderate: 0,
      low: 0,
      criticalPackages: [],
      highPackages: [],
    });
  });

  test('空、JSON でない、npm のエラーなら、0 件と区別して取得失敗にする', () => {
    for (const raw of ['', '  \n', 'not json', '[]', json({ error: { code: 'ENOLOCK', summary: 'x' } })]) {
      assert.deepEqual(summarizeAudit(raw), AUDIT_FAILED, raw);
    }
  });
});

describe('summarizeOutdated', () => {
  test('名前の重複を除いて数え、major 更新を拾う。@nagiyu/* は別に集める', () => {
    const raw = json({
      react: { current: '17.0.2', wanted: '17.0.2', latest: '18.3.1' },
      // 依存元ごとに複数回出る
      typescript: [
        { current: '5.4.0', latest: '5.6.0' },
        { current: '4.9.0', latest: '5.6.0' },
      ],
      eslint: { current: '9.1.0', latest: '9.2.0' },
      // 版が数字で始まらないものは major の判定から外す
      local: { current: 'git', latest: '2.0.0' },
      '@nagiyu/common': [
        { current: '0.2.1', latest: '0.3.0' },
        { current: '0.2.1', latest: '0.3.0' },
      ],
      '@nagiyu/aws': { current: '1.2.0', latest: '1.3.0' },
      '@nagiyu/major': { current: '1.2.0', latest: '2.0.0' },
      '@nagiyu/patch': { current: '0.2', latest: '0.2.1' },
      // 新しくないものと、入っていないものは出さない
      '@nagiyu/same': { current: '1.2.0', latest: '1.2.0' },
      '@nagiyu/missing': { latest: '1.2.0' },
    });
    assert.deepEqual(summarizeOutdated(raw), {
      count: 4,
      majorCount: 2,
      majorPackages: ['react', 'typescript'],
      nagiyuCount: 4,
      nagiyuBreakingCount: 2,
      nagiyuPackages: [
        { name: '@nagiyu/aws', current: '1.2.0', latest: '1.3.0', breaking: false },
        { name: '@nagiyu/common', current: '0.2.1', latest: '0.3.0', breaking: true },
        { name: '@nagiyu/major', current: '1.2.0', latest: '2.0.0', breaking: true },
        { name: '@nagiyu/patch', current: '0.2', latest: '0.2.1', breaking: false },
      ],
    });
  });

  test('配列の形 (name / package) も読む', () => {
    const raw = json([
      { name: 'a', current: '1.0.0', latest: '2.0.0' },
      { package: 'b', current: '1.0.0', latest: '1.1.0' },
    ]);
    const result = summarizeOutdated(raw);
    assert.equal(result.count, 2);
    assert.deepEqual(result.majorPackages, ['a']);
  });

  test('更新が無ければ 0 件', () => {
    assert.deepEqual(EMPTY_OUTDATED, {
      count: 0,
      majorCount: 0,
      majorPackages: [],
      nagiyuCount: 0,
      nagiyuBreakingCount: 0,
      nagiyuPackages: [],
    });
  });

  test('空、JSON でない、npm のエラーなら、0 件と区別して取得失敗にする', () => {
    for (const raw of ['', 'not json', json({ error: { code: 'E', summary: 'x' } })]) {
      assert.deepEqual(summarizeOutdated(raw), OUTDATED_FAILED, raw);
    }
  });
});

describe('jstParts と buildTitle', () => {
  test('年・週番号・日付を JST で決める', () => {
    assert.equal(buildTitle(NOW), '[NPM管理] 2026年第48週 パッケージ管理レポート (2026-12-05)');
    assert.equal(jstParts(NOW).time, '2026-12-05 03:17 JST');
  });

  test('週番号は date +%U と同じく、日曜日始まりで、最初の日曜日より前は第 00 週', () => {
    // 2027-01-01 は金曜日、2027-01-03 が最初の日曜日
    assert.equal(jstParts(new Date('2026-12-31T15:00:00Z')).week, '00');
    assert.equal(jstParts(new Date('2027-01-02T15:00:00Z')).week, '01');
    // 2023-01-01 は日曜日
    assert.equal(jstParts(new Date('2022-12-31T15:00:00Z')).week, '01');
    assert.equal(jstParts(new Date('2026-12-31T14:59:00Z')).week, '52');
  });
});

describe('summarizeWorkflowRefs', () => {
  const TAGS = 'v0.4.0\nv0.10.0\nv0.5.0\nlatest\nv1.0.0-rc.1\n';
  const files = [
    {
      path: '.github/workflows/b.yml',
      content: [
        'jobs:',
        '  check:',
        '    steps:',
        "      - uses: 'nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check@v0.4.0'",
        '      - uses: nagiyu/nagiyu-workflows/.github/actions/npm-weekly-check-issue@v0.10.0',
        '      - uses: nagiyu/nagiyu-workflows/.github/actions/health-check@develop',
        '      - uses: actions/checkout@v7',
        '      # uses: nagiyu/nagiyu-workflows/.github/actions/docs-sources@v0.1.0',
      ].join('\n'),
    },
    {
      path: '.github/workflows/a.yml',
      content: [
        'jobs:',
        '  publish:',
        '    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.10.0',
        '  other:',
        '    uses: "nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.9.3" # 古い',
        '  again:',
        '    uses: nagiyu/nagiyu-workflows/.github/workflows/npm-publish.yml@v0.9.3',
      ].join('\r\n'),
    },
  ];

  test('最新のタグより古い vX.Y.Z の参照を、重複を除いて並べ、壊れる更新かを添える', () => {
    assert.deepEqual(summarizeWorkflowRefs(TAGS, files), {
      latest: 'v0.10.0',
      refs: [
        {
          file: '.github/workflows/a.yml',
          target: '.github/workflows/npm-publish.yml',
          current: 'v0.9.3',
          breaking: true,
        },
        {
          file: '.github/workflows/b.yml',
          target: '.github/actions/npm-weekly-check',
          current: 'v0.4.0',
          breaking: true,
        },
      ],
    });
  });

  test('1.x 以降はメジャー差だけを壊れる更新とする', () => {
    const file = { path: 'w.yml', content: 'uses: nagiyu/nagiyu-workflows/x@v1.2.0\nuses: nagiyu/nagiyu-workflows/y@v1.3.0' };
    const { refs } = summarizeWorkflowRefs('v2.0.0\nv1.3.1', [file]);
    assert.deepEqual(
      refs.map((r) => [r.target, r.breaking]),
      [
        ['x', true],
        ['y', true],
      ],
    );
    const minor = summarizeWorkflowRefs('v1.3.1', [file]).refs;
    assert.deepEqual(
      minor.map((r) => [r.target, r.breaking]),
      [
        ['x', false],
        ['y', false],
      ],
    );
  });

  test('参照が無ければ 0 件', () => {
    assert.deepEqual(summarizeWorkflowRefs('v0.5.0', []), { latest: 'v0.5.0', refs: [] });
  });

  test('vX.Y.Z のタグが取れなければ、0 件と区別して取得失敗にする', () => {
    for (const raw of ['', '\n', 'latest\nv1', undefined]) {
      assert.deepEqual(summarizeWorkflowRefs(raw, files), WORKFLOW_REFS_FAILED, String(raw));
    }
  });
});

const project = (dir, audit = EMPTY_AUDIT, outdated = EMPTY_OUTDATED) => ({ dir, audit, outdated });

describe('hasFindings', () => {
  test('どのプロジェクトにも何も無ければ false。プロジェクトが無いときも false', () => {
    assert.equal(hasFindings([project('.'), project('infra')]), false);
    assert.equal(hasFindings([]), false);
  });

  test('どれかのプロジェクトに、脆弱性・更新・@nagiyu/* の更新・取得失敗があれば true', () => {
    assert.equal(hasFindings([project('.'), project('infra', { ...EMPTY_AUDIT, low: 1 })]), true);
    assert.equal(hasFindings([project('.', EMPTY_AUDIT, { ...EMPTY_OUTDATED, count: 1 })]), true);
    assert.equal(hasFindings([project('.', EMPTY_AUDIT, { ...EMPTY_OUTDATED, nagiyuCount: 1 })]), true);
    assert.equal(hasFindings([project('.', AUDIT_FAILED)]), true);
    assert.equal(hasFindings([project('.', EMPTY_AUDIT, OUTDATED_FAILED)]), true);
  });

  test('nagiyu-workflows の古い参照があるか、タグを取れなければ、npm プロジェクトが無くても true', () => {
    const stale = { latest: 'v0.6.0', refs: [{ file: 'a.yml', target: 'x', current: 'v0.5.0', breaking: true }] };
    assert.equal(hasFindings([], stale), true);
    assert.equal(hasFindings([], WORKFLOW_REFS_FAILED), true);
    assert.equal(hasFindings([project('.')], { latest: 'v0.6.0', refs: [] }), false);
  });
});

describe('buildBody', () => {
  test('件数の表は、プロジェクトごとに列を分ける。ルートはルートと書く', () => {
    const body = buildBody([project('.'), project('infra')], NOW);
    assert.ok(body.startsWith(`${MARKER}\n# 週次npm管理レポート\n`));
    assert.match(body, /- 検出日時: 2026-12-05 03:17 JST/);
    assert.match(body, /\| 項目 \| ルート \| `infra` \|\n\|---\|---:\|---:\|\n/);
    assert.match(body, /\| 脆弱性 Critical \| 0 \| 0 \|/);
    assert.match(body, /\| 更新可能パッケージ \| 0 \| 0 \|/);
    assert.match(body, /\| `nagiyu\/nagiyu-workflows` の古い参照 \| 0 \|/);
    assert.doesNotMatch(body, /の参照の更新/);
    assert.match(body, /✅ Critical \/ High の脆弱性は検出されていません。/);
    assert.doesNotMatch(body, /## 検出対象/);
    assert.doesNotMatch(body, /@nagiyu/);
    assert.ok(body.endsWith('```bash\nnpm audit\nnpm outdated\n```\n'));
  });

  test('検出したものを、検出対象と @nagiyu/* の節に、プロジェクトごとの見出しを付けて書く', () => {
    const audit = { ...EMPTY_AUDIT, critical: 1, high: 1, criticalPackages: ['axios'], highPackages: ['zlib'] };
    const outdated = {
      ...EMPTY_OUTDATED,
      count: 3,
      majorCount: 1,
      majorPackages: ['react'],
      nagiyuCount: 1,
      nagiyuPackages: [{ name: '@nagiyu/common', current: '0.2.1', latest: '0.3.0', breaking: true }],
    };
    const body = buildBody([project('.', audit), project('infra', EMPTY_AUDIT, outdated)], NOW);
    assert.match(body, /\| 更新可能パッケージ \| 0 \| 3 \(うち major 更新 1\) \|/);
    assert.match(
      body,
      /## 検出対象\n\n### ルート\n\n- \*\*Critical\*\*: `axios`\n- \*\*High\*\*: `zlib`\n\n### `infra`\n\n- \*\*major 更新あり\*\*: `react`\n/,
    );
    assert.match(body, /## `@nagiyu\/\*` の更新\n\n### `infra`\n\n- `@nagiyu\/common`: 0.2.1 → 0.3.0 \(壊れる更新\)\n/);
    assert.doesNotMatch(body, /## `@nagiyu\/\*` の更新\n\n### ルート/);
    assert.match(body, /⚠️ Critical \/ High の脆弱性が検出されています。/);
  });

  test('古い nagiyu-workflows の参照を、件数と節に書く。npm プロジェクトが無ければ、プロジェクトの表を省く', () => {
    const workflowRefs = {
      latest: 'v0.6.0',
      refs: [
        {
          file: '.github/workflows/publish.yml',
          target: '.github/workflows/npm-publish.yml',
          current: 'v0.5.0',
          breaking: true,
        },
      ],
    };
    const body = buildBody([], NOW, workflowRefs);
    assert.doesNotMatch(body, /脆弱性 Critical/);
    assert.match(body, /## 検出サマリー\n\n\| 項目 \| 件数 \|\n\|---\|---:\|\n\| `nagiyu\/nagiyu-workflows` の古い参照 \| 1 \|\n/);
    assert.match(
      body,
      /## `nagiyu\/nagiyu-workflows` の参照の更新\n\n- `\.github\/workflows\/publish\.yml`: `\.github\/workflows\/npm-publish\.yml` v0\.5\.0 → v0\.6\.0 \(壊れる更新\)\n/,
    );
  });

  test('タグを取れなければ、古い参照を取得失敗と書き、問題なしとは書かない', () => {
    const body = buildBody([project('.')], NOW, WORKFLOW_REFS_FAILED);
    assert.match(body, new RegExp(`\\| \`nagiyu/nagiyu-workflows\` の古い参照 \\| ${FAILED_CELL} \\|`));
    assert.match(body, /一部のチェックが実行に失敗しています \(nagiyu\/nagiyu-workflows のタグの取得\)/);
    assert.doesNotMatch(body, /検出されていません/);
  });

  test('取得に失敗した項目は、0 ではなく取得失敗と書き、どのプロジェクトかを添えて、問題なしとは書かない', () => {
    const body = buildBody([project('.'), project('infra', AUDIT_FAILED, OUTDATED_FAILED)], NOW);
    assert.match(body, new RegExp(`\\| 脆弱性 Critical \\| 0 \\| ${FAILED_CELL} \\|`));
    assert.match(body, new RegExp(`\\| 更新可能パッケージ \\| 0 \\| ${FAILED_CELL} \\|`));
    assert.match(body, /一部のチェックが実行に失敗しています \(npm audit \(`infra`\), npm outdated \(`infra`\)\)/);
    assert.doesNotMatch(body, /検出されていません/);
  });
});

describe('truncateBody', () => {
  test('上限を超えたら、文字の途中で切らずに切り詰める', () => {
    const body = truncateBody('あ'.repeat(MAX_BODY_BYTES));
    assert.ok(Buffer.byteLength(body, 'utf8') < MAX_BODY_BYTES + 200);
    assert.ok(!body.includes('�'));
    assert.match(body, /ここで切り詰めました/);
  });
});
