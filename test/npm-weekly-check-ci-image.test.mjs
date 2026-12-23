import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  ERROR_MESSAGES,
  INVALID_REASONS,
  MAX_TAG_PAGES,
  fetchCiImageTags,
  nextPageUrl,
  parseCiImageTags,
  summarizeCiImageRefs,
} from '../.github/actions/npm-weekly-check/ci-image.mjs';

const IMAGE = 'ghcr.io/nagiyu/nagiyu-platform/ci:';
const TAGS_URL = 'https://ghcr.io/v2/nagiyu/nagiyu-platform/ci/tags/list';
const TOKEN_URL = 'https://ghcr.io/token?scope=repository:nagiyu/nagiyu-platform/ci:pull';

const file = (path, ...lines) => ({ path, content: lines.join('\n') });
const summarize = (tags, ...files) => summarizeCiImageRefs({ tags }, files);
const ref = (tag, prefix = '      image: ') => `${prefix}${IMAGE}${tag}`;

const TAGS = ['base-v1', 'base-v2', 'base-v3', 'base-v4', 'chromium-v1', 'chromium-v2', 'webkit-v1', 'latest'];

describe('summarizeCiImageRefs: 参照の読み方', () => {
  test('古い参照を、ファイル・タグ・版・最新の版で返す。file は path をそのまま入れる', () => {
    const result = summarize(TAGS, file('.github/workflows/a.yml', ref('base-v3')));
    assert.deepEqual(result, {
      error: false,
      errors: [],
      stale: [{ file: '.github/workflows/a.yml', tag: 'base-v3', version: 3, latest: 4 }],
      invalid: [],
    });
  });

  test('最新と同じ参照は出さない。参照が 1 つも無くても失敗にしない', () => {
    const result = summarize(TAGS, file('a.yml', ref('base-v4')), file('b.yml', 'name: x'));
    assert.deepEqual(result, { error: false, errors: [], stale: [], invalid: [] });
  });

  test('種類ごとの最新の版と比べる', () => {
    const result = summarize(
      TAGS,
      file('a.yml', ref('chromium-v1'), ref('webkit-v1'), ref('base-v4')),
    );
    assert.deepEqual(
      result.stale.map(({ tag, latest }) => [tag, latest]),
      [['chromium-v1', 2]],
    );
    assert.deepEqual(result.invalid, []);
  });

  test('一部の種類だけが新しい版に出ているとき、ほかの種類の文字列の参照には新しい版を知らせない', () => {
    const result = summarize(['base-v1', 'base-v2', 'chromium-v1'], file('a.yml', ref('chromium-v1')));
    assert.deepEqual(result.stale, []);
    assert.deepEqual(result.invalid, []);
  });

  test('1 行に複数の参照があれば、出てくる 1 つずつ判定する', () => {
    const result = summarize(
      TAGS,
      file('a.yml', `  a: ${IMAGE}base-v1, b: ${IMAGE}chromium-v1`),
    );
    assert.deepEqual(
      result.stale.map(({ tag }) => tag),
      ['base-v1', 'chromium-v1'],
    );
  });

  test('参照の終わり (空白・タブ・引用符・記号・行末) の直前の参照も読む', () => {
    for (const end of ['', ' x', '\tx', '"', "'", '`', ',', ']', ')', '}', ';', '&', '|', '<', '>']) {
      const result = summarize(TAGS, file('a.yml', `x ${IMAGE}base-v1${end}`));
      assert.deepEqual(
        result.stale.map(({ tag }) => tag),
        ['base-v1'],
        JSON.stringify(end),
      );
    }
  });

  test('LF・CRLF・CR のどれでも行を分ける', () => {
    for (const eol of ['\n', '\r\n', '\r']) {
      const result = summarize(TAGS, { path: 'a.yml', content: `${ref('base-v1')}${eol}${ref('base-v2')}${eol}` });
      assert.deepEqual(
        result.stale.map(({ tag }) => tag),
        ['base-v1', 'base-v2'],
        JSON.stringify(eol),
      );
    }
  });

  test('版が 0 の参照とタグを読む。種類に _ と . を含むものも読む', () => {
    const result = summarize(['x-v0', 'x-v1', 'a_b.c-v1', 'a_b.c-v2'], file('a.yml', ref('x-v0'), ref('a_b.c-v1')));
    assert.deepEqual(
      result.stale.map(({ tag, version, latest }) => [tag, version, latest]),
      [
        ['a_b.c-v1', 1, 2],
        ['x-v0', 0, 1],
      ],
    );
  });

  test('-v<整数> が複数あるときは、末尾のものを版とし、種類は a-v1 と読む', () => {
    const result = summarize(['a-v1-v1', 'a-v1-v2', 'a-v1-v3', 'a-v2-v9'], file('a.yml', ref('a-v1-v2')));
    assert.deepEqual(result.stale, [{ file: 'a.yml', tag: 'a-v1-v2', version: 2, latest: 3 }]);
  });

  test('版の先頭に 0 を付けた参照は、読めない書き方として扱う', () => {
    const result = summarize(TAGS, file('a.yml', ref('base-v03')));
    assert.deepEqual(result.stale, []);
    assert.deepEqual(result.invalid, [
      { file: 'a.yml', text: 'base-v03', reason: INVALID_REASONS.UNREADABLE },
    ]);
  });

  test('版の直後に参照の終わりでない文字が続く参照は、読めない書き方として扱う', () => {
    for (const text of ['base-v4-rc', 'base-v4.1', 'base-v4.', 'base-v4@sha256:abc', 'base-v4${{ x }}']) {
      const result = summarize(TAGS, file('a.yml', `x ${IMAGE}${text} y`));
      assert.deepEqual(result.stale, [], text);
      assert.deepEqual(result.invalid, [{ file: 'a.yml', text, reason: INVALID_REASONS.UNREADABLE }], text);
    }
  });

  test('版を式で書いた参照、種類が空の参照、版の無い参照は、読めない書き方として扱う', () => {
    const result = summarize(
      TAGS,
      file('a.yml', ref('base-v${{ x }}'), ref('-v3'), ref('latest'), ref('')),
    );
    assert.deepEqual(result.stale, []);
    assert.deepEqual(
      result.invalid.map(({ text, reason }) => [text, reason]),
      [
        ['', INVALID_REASONS.UNREADABLE],
        ['-v3', INVALID_REASONS.UNREADABLE],
        ['base-v${{ x }}', INVALID_REASONS.UNREADABLE],
        ['latest', INVALID_REASONS.UNREADABLE],
      ],
    );
  });

  test('全角の空白・NBSP・U+2028・U+2029 は参照の終わりにしない', () => {
    for (const ch of ['\u3000', '\u00a0', '\u2028', '\u2029']) {
      const text = `base-v4${ch}`;
      const result = summarize(TAGS, file('a.yml', `${IMAGE}${text}`));
      assert.deepEqual(result.stale, [], JSON.stringify(ch));
      assert.deepEqual(
        result.invalid.map((item) => item.reason),
        [INVALID_REASONS.UNREADABLE],
        JSON.stringify(ch),
      );
    }
  });

  test('式の外の種類と版に、ASCII でない英数字を含む参照は、読めない書き方として扱う', () => {
    const result = summarize(TAGS, file('a.yml', ref('ｂase-v1'), ref('base-v１')));
    assert.deepEqual(result.stale, []);
    assert.deepEqual(
      result.invalid.map((item) => item.reason),
      [INVALID_REASONS.UNREADABLE, INVALID_REASONS.UNREADABLE],
    );
  });

  test('式の中は、ASCII でない文字や `}` を含んでも、式として読む', () => {
    const result = summarize(TAGS, file('a.yml', ref('${{ ｋ }}base-v3'), ref('${{ a } b }}base-v3')));
    assert.deepEqual(
      result.stale.map(({ tag, latest }) => [tag, latest]),
      [
        ['${{ a } b }}base-v3', 4],
        ['${{ ｋ }}base-v3', 4],
      ],
    );
    assert.deepEqual(result.invalid, []);
  });

  test('同じ行に読める参照があっても、読めない書き方の参照は判定できない参照に積む', () => {
    const result = summarize(TAGS, file('a.yml', `${IMAGE}base-v1 ${IMAGE}oops`));
    assert.deepEqual(
      result.stale.map(({ tag }) => tag),
      ['base-v1'],
    );
    assert.deepEqual(result.invalid, [{ file: 'a.yml', text: 'oops', reason: INVALID_REASONS.UNREADABLE }]);
    assert.equal(result.error, false);
  });

  test('判定できない参照の文字列は、式の外の参照の終わりで切り、式の中では切らない', () => {
    const result = summarize(TAGS, file('a.yml', `${IMAGE}base-v${'${{ a b }}'} tail`, `${IMAGE}x"y`));
    assert.deepEqual(
      result.invalid.map(({ text }) => text),
      ['base-v${{ a b }}', 'x'],
    );
  });

  test('判定できない参照の文字列は、空のこともある', () => {
    const result = summarize(TAGS, file('a.yml', `image: "${IMAGE}"`));
    assert.deepEqual(result.invalid, [{ file: 'a.yml', text: '', reason: INVALID_REASONS.UNREADABLE }]);
  });
});

describe('summarizeCiImageRefs: コメント', () => {
  test('行頭と、空白・タブの直後の # から後ろは、参照として数えない', () => {
    const result = summarize(
      TAGS,
      file(
        'a.yml',
        `# ${IMAGE}base-v1`,
        `  # ${IMAGE}base-v1`,
        `x: 1 # ${IMAGE}base-v1`,
        `x: 1\t# ${IMAGE}base-v1`,
        `x: 1 #${IMAGE}base-v1`,
      ),
    );
    assert.deepEqual(result, { error: false, errors: [], stale: [], invalid: [] });
  });

  test('空白の直後でない # は、コメントにしない', () => {
    const result = summarize(TAGS, file('a.yml', `x: a#${IMAGE}base-v1`));
    assert.deepEqual(
      result.stale.map(({ tag }) => tag),
      ['base-v1'],
    );
  });

  test('引用符の中の " #" から後ろも除く', () => {
    const result = summarize(TAGS, file('a.yml', `x: "a #${IMAGE}base-v1"`));
    assert.deepEqual(result.stale, []);
  });

  test('式が閉じていても、コメントを除いて閉じなくなれば、読めない書き方として扱う', () => {
    const result = summarize(TAGS, file('a.yml', `${IMAGE}base-v${'${{ a #'}b }}-v1`));
    assert.deepEqual(result.stale, []);
    assert.deepEqual(result.invalid, [
      { file: 'a.yml', text: 'base-v${{', reason: INVALID_REASONS.UNREADABLE },
    ]);
  });
});

describe('summarizeCiImageRefs: 式の種類', () => {
  const tags = ['base-v1', 'base-v2', 'base-v3', 'chromium-v1', 'chromium-v2', 'webkit-v1', 'webkit-v2', 'webkit-v3'];

  test('比べる種類すべてに出ている最大の版と比べる', () => {
    const result = summarize(tags, file('a.yml', ref('${{ matrix.kind }}-v1')));
    assert.deepEqual(result.stale, [
      { file: 'a.yml', tag: '${{ matrix.kind }}-v1', version: 1, latest: 2 },
    ]);
    assert.deepEqual(result.invalid, []);
  });

  test('一部の種類にしか出ていない版は、最新にしない', () => {
    // base と webkit は v3 まであるが、chromium は v2 まで
    const result = summarize(tags, file('a.yml', ref('${{ k }}-v2')));
    assert.deepEqual(result.stale, []);
    // 最新が参照の版と同じで、もっと新しい版を持つ種類がある
    assert.deepEqual(result.invalid, [
      { file: 'a.yml', text: '${{ k }}-v2', reason: INVALID_REASONS.NO_COMMON_NEWER },
    ]);
  });

  test('古い参照として出せるときは、一部の種類にだけもっと新しい版があっても判定できない参照に積まない', () => {
    const result = summarize(tags, file('a.yml', ref('${{ k }}-v1')));
    assert.equal(result.stale.length, 1);
    assert.equal(result.stale[0].latest, 2);
    assert.deepEqual(result.invalid, []);
  });

  test('式の外の文字列で、比べる種類を絞る', () => {
    const result = summarize(tags, file('a.yml', ref('${{ k }}ium-v1'), ref('web${{ k }}-v1')));
    assert.deepEqual(
      result.stale.map(({ tag, latest }) => [tag, latest]),
      [
        ['${{ k }}ium-v1', 2],
        ['web${{ k }}-v1', 3],
      ],
    );
  });

  test('式の部分は、空を含む任意の文字列に当たる', () => {
    const result = summarize(['base-v1', 'base-v2', 'base-x-v1', 'base-x-v2', 'base-x-v3'], file('a.yml', ref('base${{ s }}-v1')));
    // base と base-x の両方に出ている最大は 2
    assert.deepEqual(result.stale, [{ file: 'a.yml', tag: 'base${{ s }}-v1', version: 1, latest: 2 }]);
  });

  test('参照の版より前に作るのをやめた種類に引きずられない', () => {
    // old は v1 で止まっている。参照の版 v2 を持たないので比べる種類から外れる
    const result = summarize(['old-v1', 'base-v1', 'base-v2', 'base-v3'], file('a.yml', ref('${{ k }}-v2')));
    assert.deepEqual(result.stale, [{ file: 'a.yml', tag: '${{ k }}-v2', version: 2, latest: 3 }]);
  });

  test('式の外の文字列に合う種類が無ければ、種類が無い旨で判定できない参照に積む。失敗にしない', () => {
    const result = summarize(tags, file('a.yml', ref('zzz${{ k }}-v1')));
    assert.deepEqual(result.invalid, [
      { file: 'a.yml', text: 'zzz${{ k }}-v1', reason: INVALID_REASONS.KIND_NOT_FOUND },
    ]);
    assert.equal(result.error, false);
  });

  test('合う種類のどれも参照の版のタグを持たなければ、版が無い旨で判定できない参照に積む', () => {
    const result = summarize(tags, file('a.yml', ref('${{ k }}-v9')));
    assert.deepEqual(result.invalid, [
      { file: 'a.yml', text: '${{ k }}-v9', reason: INVALID_REASONS.VERSION_NOT_FOUND },
    ]);
    assert.equal(result.error, false);
  });

  test('式を含むタグは、タグの一覧から除く', () => {
    const result = summarize(
      ['base-v1', 'base-v2', '${{ k }}-v9', 'a${{ x }}-v9'],
      file('a.yml', ref('${{ k }}-v1'), ref('base-v2')),
    );
    assert.deepEqual(result.stale, [{ file: 'a.yml', tag: '${{ k }}-v1', version: 1, latest: 2 }]);
    assert.deepEqual(result.invalid, []);
  });
});

describe('summarizeCiImageRefs: 判定できない参照 (一覧との突き合わせ)', () => {
  test('文字列の種類が一覧に無ければ判定できない参照に積む。失敗にならず、ほかの参照の判定は続く', () => {
    const result = summarize(TAGS, file('a.yml', ref('nothing-v1'), ref('base-v1')));
    assert.deepEqual(result.invalid, [
      { file: 'a.yml', text: 'nothing-v1', reason: INVALID_REASONS.KIND_NOT_FOUND },
    ]);
    assert.deepEqual(
      result.stale.map(({ tag }) => tag),
      ['base-v1'],
    );
    assert.equal(result.error, false);
    assert.deepEqual(result.errors, []);
  });

  test('文字列の種類の、一覧に無い版を指す参照は、版が無い旨で判定できない参照に積む', () => {
    const result = summarize(TAGS, file('a.yml', ref('base-v9')));
    assert.deepEqual(result.invalid, [
      { file: 'a.yml', text: 'base-v9', reason: INVALID_REASONS.VERSION_NOT_FOUND },
    ]);
    assert.deepEqual(result.stale, []);
  });

  test('場面ごとに理由が違う', () => {
    const reasons = Object.values(INVALID_REASONS);
    assert.equal(reasons.length, 4);
    assert.equal(new Set(reasons).size, reasons.length);
  });

  test('タグの一覧のうち、種類と版の形に合わないタグは除く', () => {
    const result = summarize(
      ['base-v1', 'base-v2', 'base-v03', 'base-v9-rc', 'base-v10.1', 'ｂase-v9', 'base-v９', 'latest', 'sha256-abc'],
      file('a.yml', ref('base-v1')),
    );
    assert.deepEqual(result.stale, [{ file: 'a.yml', tag: 'base-v1', version: 1, latest: 2 }]);
  });

  test('版は数として比べる', () => {
    const result = summarize(['base-v2', 'base-v10'], file('a.yml', ref('base-v2')));
    assert.deepEqual(result.stale, [{ file: 'a.yml', tag: 'base-v2', version: 2, latest: 10 }]);
  });
});

describe('summarizeCiImageRefs: まとめ方と並べ方', () => {
  test('古い参照は、同じファイルの同じタグを 1 つにまとめる。別のファイルは別にする', () => {
    const result = summarize(
      TAGS,
      file('b.yml', ref('base-v1')),
      file('a.yml', ref('base-v1'), ref('base-v1')),
    );
    assert.deepEqual(
      result.stale.map(({ file: f, tag }) => [f, tag]),
      [
        ['a.yml', 'base-v1'],
        ['b.yml', 'base-v1'],
      ],
    );
  });

  test('判定できない参照は、同じファイルの同じ参照の文字列を 1 つにまとめる', () => {
    const result = summarize(TAGS, file('b.yml', ref('oops')), file('a.yml', ref('oops'), ref('oops')));
    assert.deepEqual(
      result.invalid.map(({ file: f, text }) => [f, text]),
      [
        ['a.yml', 'oops'],
        ['b.yml', 'oops'],
      ],
    );
  });

  test('古い参照は、入力の順によらず、ファイル、タグの順に、コードポイントの順で並べる', () => {
    const result = summarize(
      TAGS,
      file('b.yml', ref('base-v2'), ref('base-v1')),
      file('a.yml', ref('chromium-v1'), ref('base-v1')),
      file('B.yml', ref('base-v1')),
    );
    assert.deepEqual(
      result.stale.map(({ file: f, tag }) => `${f} ${tag}`),
      ['B.yml base-v1', 'a.yml base-v1', 'a.yml chromium-v1', 'b.yml base-v1', 'b.yml base-v2'],
    );
  });

  test('判定できない参照は、入力の順によらず、ファイル、参照の文字列の順に並べる', () => {
    const result = summarize(
      TAGS,
      file('b.yml', ref('zz'), ref('aa')),
      file('a.yml', ref('zz'), ref('aa')),
    );
    assert.deepEqual(
      result.invalid.map(({ file: f, text }) => `${f} ${text}`),
      ['a.yml aa', 'a.yml zz', 'b.yml aa', 'b.yml zz'],
    );
  });

  test('並べ方は UTF-16 のコード単位ではなく、コードポイントの順', () => {
    // U+FF5E (BMP の後ろの方) と U+1F600 (サロゲートペア)。コードポイントの順では U+FF5E が先
    const a = '\uff5e.yml';
    const b = '\u{1f600}.yml';
    const result = summarize(TAGS, file(b, ref('base-v1')), file(a, ref('base-v1')));
    assert.deepEqual(
      result.stale.map(({ file: f }) => f),
      [a, b],
    );
  });
});

describe('summarizeCiImageRefs: タグの一覧が使えないとき', () => {
  const files = [file('a.yml', ref('base-v1'), ref('oops'))];

  test('tagsResult.error はそのまま errors に入れる。古い参照は空で、読めない書き方の参照だけ積む', () => {
    const result = summarizeCiImageRefs({ error: 'こわれた' }, files);
    assert.deepEqual(result, {
      error: true,
      errors: ['こわれた'],
      stale: [],
      invalid: [{ file: 'a.yml', text: 'oops', reason: INVALID_REASONS.UNREADABLE }],
    });
  });

  test('tags の要素が文字列でなければ、取得の失敗として、文字列の配列でない旨を理由にする', () => {
    for (const tags of [[1, 'base-v1'], [null], [['base-v1']], [{}]]) {
      const result = summarizeCiImageRefs({ tags }, files);
      assert.equal(result.error, true);
      assert.deepEqual(result.errors, [ERROR_MESSAGES.TAGS_FETCH_FAILED(ERROR_MESSAGES.TAGS_NOT_STRING_ARRAY)]);
      assert.deepEqual(result.stale, []);
      assert.deepEqual(
        result.invalid.map(({ text }) => text),
        ['oops'],
      );
    }
  });

  test('形の合うタグが無ければ、公開の結果を確かめる旨を理由にする。読める参照は判定できない参照に積まない', () => {
    for (const tags of [[], ['latest', 'base-v03']]) {
      const result = summarizeCiImageRefs({ tags }, files);
      assert.equal(result.error, true);
      assert.deepEqual(result.errors, [ERROR_MESSAGES.NO_VERSIONED_TAGS]);
      assert.deepEqual(result.stale, []);
      assert.deepEqual(
        result.invalid.map(({ text }) => text),
        ['oops'],
      );
    }
  });

  test('その 2 つの理由は書き分ける。取得の失敗の理由には中身が入る', () => {
    assert.notEqual(
      ERROR_MESSAGES.NO_VERSIONED_TAGS,
      ERROR_MESSAGES.TAGS_FETCH_FAILED(ERROR_MESSAGES.TAGS_NOT_STRING_ARRAY),
    );
    assert.match(ERROR_MESSAGES.TAGS_FETCH_FAILED('HTTP 500'), /HTTP 500/);
  });

  test('取得の失敗の理由には、Issue を閉じてから再実行するか次の週を待つ案内が入る', () => {
    const reason = ERROR_MESSAGES.TAGS_FETCH_FAILED('x');
    assert.match(reason, /この Issue を閉じてから/);
    assert.match(reason, /再実行/);
    assert.match(reason, /次の週/);
  });

  test('形の合うタグが無いときの理由には、公開の結果を確かめる案内が入る', () => {
    assert.match(ERROR_MESSAGES.NO_VERSIONED_TAGS, /公開のワークフローの結果を確かめて/);
  });

  test('参照が 1 つも無いときも、失敗はタグの一覧のものだけ', () => {
    const result = summarizeCiImageRefs({ error: 'x' }, [file('a.yml', 'name: x')]);
    assert.deepEqual(result, { error: true, errors: ['x'], stale: [], invalid: [] });
  });
});

describe('parseCiImageTags', () => {
  test('成功の結果は { tags } で返す。要素が文字列かは見ない', () => {
    assert.deepEqual(parseCiImageTags('{"tags":["base-v1","base-v2"]}\n'), { tags: ['base-v1', 'base-v2'] });
    assert.deepEqual(parseCiImageTags('{"tags":[]}'), { tags: [] });
    assert.deepEqual(parseCiImageTags('{"tags":[1,null]}'), { tags: [1, null] });
  });

  test('失敗の結果は { error } で返す。文字列はそのまま返す', () => {
    assert.deepEqual(parseCiImageTags('{"error":"取得できません"}'), { error: '取得できません' });
    assert.deepEqual(parseCiImageTags('{"error":"  前後に空白  "}'), { error: '  前後に空白  ' });
  });

  test('空・空白だけは、結果が無い旨', () => {
    for (const raw of ['', ' ', '\n', ' \t\r\n ']) {
      assert.deepEqual(parseCiImageTags(raw), { error: ERROR_MESSAGES.TAGS_RESULT_MISSING }, JSON.stringify(raw));
    }
  });

  test('JSON でない、オブジェクトでないものは、結果を読めない旨', () => {
    for (const raw of ['not json', '{', 'null', '[]', '["base-v1"]', '"x"', '1', 'true', 'false']) {
      assert.deepEqual(parseCiImageTags(raw), { error: ERROR_MESSAGES.TAGS_RESULT_INVALID }, raw);
    }
    assert.notEqual(ERROR_MESSAGES.TAGS_RESULT_MISSING, ERROR_MESSAGES.TAGS_RESULT_INVALID);
    for (const reason of [ERROR_MESSAGES.TAGS_RESULT_MISSING, ERROR_MESSAGES.TAGS_RESULT_INVALID]) {
      assert.match(reason, /調べる job のログを確かめて/);
    }
  });

  test('tags が配列でない、tags も error も無いものは、結果を読めない旨', () => {
    for (const raw of ['{}', '{"tags":null}', '{"tags":"base-v1"}', '{"tags":{}}', '{"tags":1}', '{"other":1}']) {
      assert.deepEqual(parseCiImageTags(raw), { error: ERROR_MESSAGES.TAGS_RESULT_INVALID }, raw);
    }
  });

  test('error が空白だけでない文字列なら、tags が配列でも { error } になる', () => {
    assert.deepEqual(parseCiImageTags('{"error":"x","tags":["base-v1"]}'), { error: 'x' });
  });

  test('error が空の文字列・空白だけ・null・文字列でないときは、tags があっても結果を読めない旨', () => {
    for (const error of ['""', '"  \\n"', 'null', '1', 'true', '{}', '["x"]']) {
      for (const tags of ['', ',"tags":["base-v1"]']) {
        const raw = `{"error":${error}${tags}}`;
        assert.deepEqual(parseCiImageTags(raw), { error: ERROR_MESSAGES.TAGS_RESULT_INVALID }, raw);
      }
    }
  });

  test('parseCiImageTags の結果は summarizeCiImageRefs に渡せる', () => {
    const result = summarizeCiImageRefs(parseCiImageTags('{"tags":["base-v1","base-v2"]}'), [
      file('a.yml', ref('base-v1')),
    ]);
    assert.equal(result.stale.length, 1);
  });
});

describe('nextPageUrl', () => {
  test('rel=next の URL を返す。無ければ null', () => {
    assert.equal(nextPageUrl('</v2/x?n=1&last=a>; rel="next"', TAGS_URL), 'https://ghcr.io/v2/x?n=1&last=a');
    assert.equal(nextPageUrl(null, TAGS_URL), null);
    assert.equal(nextPageUrl('', TAGS_URL), null);
    assert.equal(nextPageUrl('</v2/x>; rel="prev"', TAGS_URL), null);
  });

  test('rel の値は大文字小文字を区別せず、引用符なしも、複数の値も読む', () => {
    assert.equal(nextPageUrl('</a>; REL=NEXT', TAGS_URL), 'https://ghcr.io/a');
    assert.equal(nextPageUrl('</a>; rel=next', TAGS_URL), 'https://ghcr.io/a');
    assert.equal(nextPageUrl('</a>; rel="prev next"', TAGS_URL), 'https://ghcr.io/a');
  });

  test('複数の Link から next を選ぶ。URL の中の , では切らない', () => {
    assert.equal(
      nextPageUrl('</p>; rel="prev", </v2/x?a=1,2>; rel="next"', TAGS_URL),
      'https://ghcr.io/v2/x?a=1,2',
    );
  });

  test('next を含むものが複数あれば、最初のものを選ぶ', () => {
    assert.equal(nextPageUrl('</a>; rel="next", </b>; rel="next"', TAGS_URL), 'https://ghcr.io/a');
  });

  test('相対の URL は今のページの URL を基準に解決する', () => {
    assert.equal(nextPageUrl('<?n=2>; rel="next"', `${TAGS_URL}?n=1`), `${TAGS_URL}?n=2`);
  });

  test('GHCR の外を指す URL は失敗にする', () => {
    for (const [target, resolved] of [
      ['https://evil.example/x', 'https://evil.example/x'],
      ['http://ghcr.io/x', 'http://ghcr.io/x'],
      ['https://ghcr.io.evil.example/x', 'https://ghcr.io.evil.example/x'],
      ['//evil.example/x', 'https://evil.example/x'],
    ]) {
      assert.throws(
        () => nextPageUrl(`<${target}>; rel="next"`, TAGS_URL),
        { message: ERROR_MESSAGES.FOREIGN_NEXT_PAGE(resolved) },
        target,
      );
    }
  });
});

describe('fetchCiImageTags', () => {
  const json = (body, init = {}) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

  const makeFetch = (handler) => {
    const calls = [];
    const fetchImpl = async (url, options = {}) => {
      calls.push({ url: String(url), options });
      return handler(String(url), options, calls.length);
    };
    return { fetchImpl, calls };
  };

  test('トークンを取り、そのトークンを付けて、タグの一覧を読む。トークンと一覧の取得先は CI の共通のイメージ', async () => {
    const { fetchImpl, calls } = makeFetch((url) =>
      url === TOKEN_URL ? json({ token: 'tok' }) : json({ name: 'x', tags: ['base-v1', 'base-v2'] }),
    );
    assert.deepEqual(await fetchCiImageTags(fetchImpl), ['base-v1', 'base-v2']);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, TOKEN_URL);
    assert.equal(calls[1].url, TAGS_URL);
    assert.equal(calls[1].options.headers.Authorization, 'Bearer tok');
  });

  test('トークンと、すべてのページの取得に、同じ 1 つの signal を渡す', async () => {
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url === TOKEN_URL) return json({ token: 't' });
      if (url === TAGS_URL) return json({ tags: ['base-v1'] }, { headers: { link: '</p2>; rel="next"' } });
      return json({ tags: ['base-v2'] });
    });
    await fetchCiImageTags(fetchImpl);
    assert.equal(calls.length, 3);
    assert.ok(calls[0].options.signal instanceof AbortSignal);
    for (const call of calls.slice(1)) {
      assert.equal(call.options.signal, calls[0].options.signal);
    }
  });

  test('Link を辿って、すべてのページを読む。どのページもトークンを付ける', async () => {
    const { fetchImpl, calls } = makeFetch((url) => {
      if (url === TOKEN_URL) return json({ token: 'tok' });
      if (url === TAGS_URL) {
        return json({ tags: ['base-v1'] }, { headers: { link: '</v2/nagiyu/nagiyu-platform/ci/tags/list?last=base-v1&n=1>; rel="next"' } });
      }
      if (url.includes('last=base-v1')) {
        return json({ tags: ['base-v2'] }, { headers: { link: '<?last=base-v2&n=1>; rel="next"' } });
      }
      return json({ tags: ['base-v3'] });
    });
    assert.deepEqual(await fetchCiImageTags(fetchImpl), ['base-v1', 'base-v2', 'base-v3']);
    assert.equal(calls.length, 4);
    for (const call of calls.slice(1)) {
      assert.equal(call.options.headers.Authorization, 'Bearer tok');
    }
  });

  test('ページの tags が null なら、そのページにタグは無いとして読む', async () => {
    const { fetchImpl } = makeFetch((url) => (url === TOKEN_URL ? json({ token: 't' }) : json({ tags: null })));
    assert.deepEqual(await fetchCiImageTags(fetchImpl), []);
  });

  test('ページの応答に tags が無い、tags が配列でも null でもないときは失敗にする', async () => {
    for (const [body, message] of [
      [{}, ERROR_MESSAGES.TAGS_BODY_INVALID],
      [null, ERROR_MESSAGES.TAGS_BODY_INVALID],
      ['x', ERROR_MESSAGES.TAGS_BODY_INVALID],
      [{ tags: 'base-v1' }, ERROR_MESSAGES.TAGS_NOT_STRING_ARRAY],
      [{ tags: {} }, ERROR_MESSAGES.TAGS_NOT_STRING_ARRAY],
    ]) {
      const { fetchImpl } = makeFetch((url) => (url === TOKEN_URL ? json({ token: 't' }) : json(body)));
      await assert.rejects(fetchCiImageTags(fetchImpl), { message }, JSON.stringify(body));
    }
  });

  test('トークンの取得の失敗、応答にトークンが無いことは、それぞれ失敗にする', async () => {
    await assert.rejects(
      fetchCiImageTags(makeFetch(() => json({}, { status: 503 })).fetchImpl),
      { message: ERROR_MESSAGES.TOKEN_HTTP(503) },
    );
    assert.match(ERROR_MESSAGES.TOKEN_HTTP(503), /503/);
    for (const body of [{}, { token: '' }, { token: 1 }, null]) {
      await assert.rejects(
        fetchCiImageTags(makeFetch(() => json(body)).fetchImpl),
        { message: ERROR_MESSAGES.TOKEN_MISSING },
        JSON.stringify(body),
      );
    }
  });

  test('一覧の取得の失敗は、HTTP の状態を添えて失敗にする', async () => {
    const { fetchImpl } = makeFetch((url) => (url === TOKEN_URL ? json({ token: 't' }) : json({}, { status: 500 })));
    await assert.rejects(fetchCiImageTags(fetchImpl), { message: ERROR_MESSAGES.TAGS_HTTP(500) });
    assert.match(ERROR_MESSAGES.TAGS_HTTP(500), /500/);
  });

  test('2 ページ目以降の失敗も、失敗にする (一部のタグだけで判定しない)', async () => {
    const { fetchImpl } = makeFetch((url, _options, n) => {
      if (url === TOKEN_URL) return json({ token: 't' });
      if (n === 2) return json({ tags: ['base-v1'] }, { headers: { link: '</p2>; rel="next"' } });
      return json({}, { status: 502 });
    });
    await assert.rejects(fetchCiImageTags(fetchImpl), { message: ERROR_MESSAGES.TAGS_HTTP(502) });
  });

  test('GHCR の外を指す次のページは、取りに行かずに失敗にする', async () => {
    const { fetchImpl, calls } = makeFetch((url) =>
      url === TOKEN_URL
        ? json({ token: 't' })
        : json({ tags: ['base-v1'] }, { headers: { link: '<https://evil.example/x>; rel="next"' } }),
    );
    await assert.rejects(fetchCiImageTags(fetchImpl), {
      message: ERROR_MESSAGES.FOREIGN_NEXT_PAGE('https://evil.example/x'),
    });
    assert.equal(calls.length, 2);
    assert.ok(calls.every(({ url }) => !url.includes('evil.example')));
  });

  test(`${MAX_TAG_PAGES} ページまでは読み、まだ次があれば、次のページを取りに行かずに失敗にする`, async () => {
    const { fetchImpl, calls } = makeFetch((url) =>
      url === TOKEN_URL ? json({ token: 't' }) : json({ tags: ['base-v1'] }, { headers: { link: '</loop>; rel="next"' } }),
    );
    await assert.rejects(fetchCiImageTags(fetchImpl), { message: ERROR_MESSAGES.TOO_MANY_PAGES });
    assert.equal(MAX_TAG_PAGES, 100);
    assert.equal(calls.length, 1 + MAX_TAG_PAGES);
  });

  test(`ちょうど ${MAX_TAG_PAGES} ページで終われば、成功する`, async () => {
    let page = 0;
    const { fetchImpl } = makeFetch((url) => {
      if (url === TOKEN_URL) return json({ token: 't' });
      page += 1;
      return json({ tags: [`base-v${page}`] }, page < MAX_TAG_PAGES ? { headers: { link: '</next>; rel="next"' } } : {});
    });
    const tags = await fetchCiImageTags(fetchImpl);
    assert.equal(tags.length, MAX_TAG_PAGES);
  });

  test('ネットワークの失敗は、そのまま失敗にする', async () => {
    await assert.rejects(
      fetchCiImageTags(async () => {
        throw new TypeError('fetch failed');
      }),
      { message: 'fetch failed' },
    );
  });
});
