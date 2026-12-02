import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import {
  MARKER,
  MAX_BODY_BYTES,
  MESSAGES,
  checkDocs,
  computeSourcesHash,
  parseFrontmatter,
  truncateBody,
} from '../.github/actions/docs-sources/docs-sources.mjs';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** { 相対パス: 中身 } からリポジトリに見立てた一時ディレクトリを作る */
function makeRepo(files) {
  const root = mkdtempSync(join(tmpdir(), 'docs-sources-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const messagesOf = (result) => result.errors.join('\n');

/** 部分文字列を含むか (メッセージに正規表現の記号が入るため、includes で比べる) */
function assertIncludes(text, part) {
  assert.ok(text.includes(part), `${JSON.stringify(part)} が無い:\n${text}`);
}

describe('parseFrontmatter', () => {
  test('frontmatter が無ければ null', () => {
    assert.equal(parseFrontmatter('# 見出し\n'), null);
  });

  test('スカラー・インライン配列・ブロック配列を読む', () => {
    const text = [
      '---',
      '# コメントの行は読み飛ばす',
      'sources:',
      '  - "a.ts"',
      "  - 'b.ts'",
      'other: [x, "y"]',
      'sources_hash: abc # 末尾のコメント',
      'empty: []',
      '---',
      '本文',
    ].join('\n');
    assert.deepEqual(parseFrontmatter(text).fields, {
      sources: ['a.ts', 'b.ts'],
      other: ['x', 'y'],
      sources_hash: 'abc',
      empty: [],
    });
  });

  test('CRLF の文書も読む', () => {
    assert.deepEqual(parseFrontmatter('---\r\nsources: []\r\n---\r\n').fields, { sources: [] });
  });

  test('終わりの --- が無ければエラー', () => {
    assert.throws(() => parseFrontmatter('---\nsources: []\n'), { message: MESSAGES.NO_FRONTMATTER_END });
  });

  test('解釈できない行はエラー', () => {
    assert.throws(() => parseFrontmatter('---\nnot a pair\n---\n'), {
      message: MESSAGES.INVALID_LINE('not a pair'),
    });
  });
});

describe('computeSourcesHash', () => {
  test('パスの順に依らず、改行コード (CRLF / LF) にも依らない', () => {
    const lf = makeRepo({ 'a.ts': 'one\ntwo\n', 'b.ts': 'three\n' });
    const crlf = makeRepo({ 'a.ts': 'one\r\ntwo\r\n', 'b.ts': 'three\r\n' });
    const hash = computeSourcesHash(lf, ['a.ts', 'b.ts']);
    assert.equal(computeSourcesHash(lf, ['b.ts', 'a.ts']), hash);
    assert.equal(computeSourcesHash(crlf, ['a.ts', 'b.ts']), hash);
  });

  // nagiyu-platform と同じ値になることを、計算の定義 (パス + 改行 + 中身を連結した sha256) で固定する
  test('値が変わらない', () => {
    const root = makeRepo({ 'a.ts': 'one\ntwo\n', 'b.ts': 'three\n' });
    assert.equal(
      computeSourcesHash(root, ['a.ts', 'b.ts']),
      'c64f20fa18371416227d94c0efb649ce9d55140768ce4e71517e76849c3d3228',
    );
  });
});

describe('checkDocs', () => {
  test('問題が無ければ成功する', () => {
    const files = { 'src/a.ts': 'export const a = 1;\n', 'src/[id]/page.tsx': 'page\n' };
    const root = makeRepo(files);
    const hash = computeSourcesHash(root, ['src/a.ts', 'src/[id]/page.tsx']);
    writeFileSync(join(root, 'src/x'), '');
    mkdirSync(join(root, 'docs/sub'), { recursive: true });
    writeFileSync(
      join(root, 'docs/a.md'),
      `---\nsources:\n  - src/a.ts\n  - src/[id]/page.tsx\nsources_hash: ${hash}\n---\n`,
    );
    writeFileSync(join(root, 'docs/sub/b.md'), '---\nsources: []\n---\n');
    writeFileSync(join(root, 'docs/sub/not-markdown.txt'), 'frontmatter は要らない');

    const result = checkDocs({ root, docsDir: 'docs', baseRef: 'develop' });
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
    assert.equal(result.summary, 'docs 2 本、問題なし');
    assert.match(result.body, /^<!-- nagiyu-workflows:docs-sources -->\n## docs の出典の検査: 成功/);
    assert.match(result.body, /`docs` の文書 2 本に、問題はありません/);
  });

  test('ハッシュが合わなければ、文書の値と今のハッシュを出して失敗する', () => {
    const root = makeRepo({
      'src/a.ts': 'changed\n',
      'docs/a.md': `---\nsources:\n  - src/a.ts\nsources_hash: ${'0'.repeat(64)}\n---\n`,
    });
    const current = computeSourcesHash(root, ['src/a.ts']);
    const result = checkDocs({ root, docsDir: 'docs' });
    assert.equal(result.ok, false);
    assertIncludes(messagesOf(result), `文書の値: ${'0'.repeat(64)}`);
    assertIncludes(messagesOf(result), `今のコードのハッシュ: ${current}`);
    assert.match(result.body, /## docs の出典の検査: 失敗/);
    assertIncludes(result.body, `| \`docs/a.md\` | \`${current}\` |`);
    assert.match(result.body, /### 直し方/);
  });

  test('sources が空でないのに sources_hash が無ければ、今のハッシュを出して失敗する', () => {
    const root = makeRepo({ 'a.ts': 'a\n', 'docs/a.md': '---\nsources: [a.ts]\n---\n' });
    const result = checkDocs({ root, docsDir: 'docs' });
    assert.equal(result.ok, false);
    assertIncludes(messagesOf(result), MESSAGES.HASH_REQUIRED);
    assertIncludes(messagesOf(result), computeSourcesHash(root, ['a.ts']));
  });

  test('sources の問題 (無いファイル、glob、ルートの外、ディレクトリ) を、それぞれ挙げる', () => {
    const root = makeRepo({
      'src/a.ts': 'a\n',
      'docs/a.md': `---\nsources:\n  - src/missing.ts\n  - src/*.ts\n  - ../outside.ts\n  - /abs.ts\n  - src\nsources_hash: x\n---\n`,
    });
    const errors = messagesOf(checkDocs({ root, docsDir: 'docs' }));
    assert.match(errors, /sources のファイルがありません: src\/missing.ts/);
    assert.match(errors, /glob を書けません .*: src\/\*.ts/);
    assert.match(errors, /相対パスで書いてください: \.\.\/outside.ts/);
    assert.match(errors, /相対パスで書いてください: \/abs.ts/);
    assert.match(errors, /sources のファイルがありません: src$/m);
    // 読めない sources があるときは、ハッシュの照合をしない
    assert.doesNotMatch(errors, /一致しません/);
  });

  test('frontmatter とキーの決まりを検査する', () => {
    const root = makeRepo({
      'docs/none.md': '# 見出し\n',
      'docs/no-sources.md': '---\nsources_hash: x\n---\n',
      'docs/not-array.md': '---\nsources: a.ts\n---\n',
      'docs/keys.md': '---\nsources: []\nsources_hash: x\ntitle: t\n---\n',
    });
    const errors = messagesOf(checkDocs({ root, docsDir: 'docs' }));
    assertIncludes(errors, `docs/none.md: ${MESSAGES.NO_FRONTMATTER}`);
    assert.match(errors, /docs\/no-sources.md: sources がありません/);
    assertIncludes(errors, `docs/not-array.md: ${MESSAGES.SOURCES_NOT_ARRAY}`);
    assertIncludes(errors, `docs/keys.md: ${MESSAGES.HASH_FORBIDDEN}`);
    assert.match(errors, /docs\/keys.md: frontmatter のキー title は使えません/);
  });

  test('unimplemented は true だけ書け、develop と master に向けた PR では失敗する', () => {
    const root = makeRepo({
      'docs/todo.md': '---\nsources: []\nunimplemented: true\n---\n',
    });
    assert.equal(checkDocs({ root, docsDir: 'docs', baseRef: 'feature/x' }).ok, true);
    assert.equal(checkDocs({ root, docsDir: 'docs', baseRef: '' }).ok, true);
    for (const baseRef of ['develop', 'master']) {
      const result = checkDocs({ root, docsDir: 'docs', baseRef });
      assert.equal(result.ok, false);
      assert.match(messagesOf(result), /develop \/ master に入れられません/);
    }

    writeFileSync(join(root, 'docs/todo.md'), '---\nsources: []\nunimplemented: false\n---\n');
    assertIncludes(messagesOf(checkDocs({ root, docsDir: 'docs' })), MESSAGES.UNIMPLEMENTED_VALUE);
  });

  test('docs-dir の先頭の ./ と末尾の / を落として扱う', () => {
    const root = makeRepo({ 'docs/a.md': '---\nsources: []\n---\n' });
    const result = checkDocs({ root, docsDir: './docs/' });
    assert.equal(result.ok, true);
    assert.match(result.body, /`docs` の文書 1 本/);
  });

  test('docs-dir がルートの外か空なら失敗する', () => {
    const root = makeRepo({ 'docs/a.md': '---\nsources: []\n---\n' });
    for (const docsDir of ['', '.', '../docs', '/docs']) {
      const result = checkDocs({ root, docsDir });
      assert.equal(result.ok, false, docsDir);
      assert.deepEqual(result.errors, [MESSAGES.INVALID_DOCS_DIR(docsDir)]);
    }
  });

  test('docs-dir が無ければ失敗する', () => {
    const root = makeRepo({ 'a.md': '' });
    const result = checkDocs({ root, docsDir: 'missing' });
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, [MESSAGES.DOCS_DIR_MISSING('missing')]);
    assert.ok(result.body.startsWith(MARKER));
  });
});

describe('truncateBody', () => {
  test('上限以下ならそのまま返す', () => {
    assert.equal(truncateBody('短い'), '短い');
  });

  test('上限を超えたら、文字の途中で切らずに切り詰める', () => {
    const body = truncateBody('あ'.repeat(MAX_BODY_BYTES));
    assert.ok(Buffer.byteLength(body, 'utf8') < MAX_BODY_BYTES + 200);
    assert.ok(!body.includes('�'));
    assert.match(body, /ここで切り詰めました/);
  });
});
