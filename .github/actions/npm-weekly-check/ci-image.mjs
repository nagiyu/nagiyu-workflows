// CI の共通のイメージ (ghcr.io/nagiyu/nagiyu-platform/ci) のタグが、公開済みの最新の版より古い参照を集める。
// 最新の版は、使う側が替えられる公開済みのタグ (GHCR のタグの一覧) から種類ごとに取る。
// 公開は種類ごとに成否が分かれるため、出ていないタグへ替えるよう知らせない。
// 入出力は持たず、テストできる関数だけを置く。入口は fetch-ci-image-tags.mjs (取得) と main.mjs (判定)
import { compareStrings } from './report.mjs';

export const CI_IMAGE = 'ghcr.io/nagiyu/nagiyu-platform/ci';
// Link が循環しても止まるようにする上限
export const MAX_TAG_PAGES = 100;

const IMAGE_PREFIX = `${CI_IMAGE}:`;
const GHCR_ORIGIN = 'https://ghcr.io';
const GHCR_TOKEN_URL = `${GHCR_ORIGIN}/token?scope=repository:nagiyu/nagiyu-platform/ci:pull`;
const GHCR_TAGS_URL = `${GHCR_ORIGIN}/v2/nagiyu/nagiyu-platform/ci/tags/list`;
// トークンの取得と、タグの一覧のすべてのページの取得を合わせた上限
const FETCH_TIMEOUT_MS = 30_000;

// 式は最初の `}}` までを 1 つとする。2 つの式とその間を 1 つに読まないよう、`}}` をまたがない。
// 中身は `.` でなく `[\s\S]` で読む。行は先に LF と CR で分けるが、`.` は U+2028・U+2029 にも当たらず、
// それを含む式を式として読めなくなるため
const EXPRESSION = String.raw`\$\{\{(?:(?!\}\})[\s\S])*\}\}`;
// 版は先頭に 0 を付けない。公開されるタグの版は整数をそのまま書いたもので、`v03` は別のタグになるため
const VERSION = String.raw`(0|[1-9]\d*)`;
// 参照の終わりになる文字。参照はフロー形式の並び (`,` `]`)、シェルの括弧 (`)` `}`)・
// コマンド置換 (`` ` ``)・区切り (`;` `&` `|`)・リダイレクト (`<` `>`) の直前にも書かれるので、
// それらの記号を参照に含めないよう、空白と引用符に加えて、これらでも切る。空白は、YAML とシェルが
// 区切りにする半角の空白とタブだけにする。全角の空白などは、どちらでも値の一部になるため
const REFERENCE_END = String.raw` \t'"\`,\])};&|<>`;
// 版の直後は参照の終わりに限る。ほかの文字が続くもの (`base-v4-rc`、`base-v4.1`、
// `base-v3${{ x }}` など) は、どのタグを指すかを版の数だけで決められないので、読める参照にしない
const REFERENCE_PATTERN = new RegExp(
  String.raw`((?:${EXPRESSION}|[A-Za-z0-9_.-])*?)-v${VERSION}(?=$|[${REFERENCE_END}])`,
  'y'
);
// 判定できない参照を本文に出すときの切り出し。式は全体で 1 つの値になるので、式の中の空白や `}` では切らない
const REFERENCE_TEXT_PATTERN = new RegExp(String.raw`(?:${EXPRESSION}|[^${REFERENCE_END}])*`, 'y');
const EXPRESSION_PATTERN = new RegExp(EXPRESSION, 'g');
const PUBLISHED_TAG_PATTERN = new RegExp(String.raw`^([A-Za-z0-9_.-]+?)-v${VERSION}$`);
const RETRY_HINT =
  'この Issue を閉じてから週次のワークフローを再実行するか、次の週の実行を待ってください。続くときは GHCR の状態を確かめてください';

export const ERROR_MESSAGES = Object.freeze({
  TAGS_FETCH_FAILED: (reason) =>
    `CI の共通のイメージのタグの一覧を取得できません (${RETRY_HINT}): ${reason}`,
  NO_VERSIONED_TAGS:
    'CI の共通のイメージのタグの一覧に、<種類>-v<整数> の形のタグがありません。公開のワークフローの結果を確かめてください',
  TAGS_NOT_STRING_ARRAY: 'タグの一覧が文字列の配列ではありません',
  TAGS_BODY_INVALID: 'タグの一覧の応答に tags がありません',
  TOKEN_HTTP: (status) => `トークンの取得が HTTP ${status} で失敗しました`,
  TOKEN_MISSING: 'トークンの応答に token がありません',
  TAGS_HTTP: (status) => `タグの一覧の取得が HTTP ${status} で失敗しました`,
  FOREIGN_NEXT_PAGE: (url) => `次のページの URL が GHCR の外を指しています: ${url}`,
  TOO_MANY_PAGES: `タグの一覧が ${MAX_TAG_PAGES} ページを超えました`,
  TAGS_RESULT_MISSING: 'CI の共通のイメージのタグの取得の結果がありません。調べる job のログを確かめてください',
  TAGS_RESULT_INVALID: 'CI の共通のイメージのタグの取得の結果を読めません。調べる job のログを確かめてください',
});

export const INVALID_REASONS = Object.freeze({
  UNREADABLE: '参照の書き方を読めません。<種類>-v<整数> の形で書いてください',
  KIND_NOT_FOUND:
    '指す種類のタグが、公開済みのタグの一覧にありません。公開済みのタグを指すように直してください',
  VERSION_NOT_FOUND:
    '指す版のタグが、公開済みのタグの一覧にありません。公開済みのタグを指すように直してください',
  NO_COMMON_NEWER:
    '指しうる種類のすべてにそろって出ている、より新しい版がありません。公開の結果を確かめるか、種類の書き方を絞ってください',
});

/**
 * file と `secondKey` の値の組みが同じものを 1 つにまとめ、file、`secondKey` の値の順に並べる。
 * @param {object[]} items
 * @param {string} secondKey
 */
function uniqueSortedBy(items, secondKey) {
  const seen = new Set();
  const unique = [];
  for (const item of items) {
    const key = `${item.file}\0${item[secondKey]}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }
  return unique.sort(
    (a, b) => compareStrings(a.file, b.file) || compareStrings(a[secondKey], b[secondKey])
  );
}

/** 形の合うタグが 1 つも無いこと。公開の結果を確かめるという、取得の失敗と別の対処になる。 */
class NoVersionedTagsError extends Error {
  constructor() {
    super(ERROR_MESSAGES.NO_VERSIONED_TAGS);
    this.name = 'NoVersionedTagsError';
  }
}

/**
 * タグの一覧を、種類ごとの公開済みの版の集合にまとめる。`<種類>-v<整数>` の形でないタグは無視する。
 * @param {unknown} tags
 * @returns {Map<string, Set<number>>}
 * @throws 文字列の配列でないとき、または形の合うタグが 1 つも無いとき
 */
function versionsByKind(tags) {
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string')) {
    throw new Error(ERROR_MESSAGES.TAGS_NOT_STRING_ARRAY);
  }
  const kinds = new Map();
  for (const tag of tags) {
    const match = tag.match(PUBLISHED_TAG_PATTERN);
    if (!match) {
      continue;
    }
    if (!kinds.has(match[1])) {
      kinds.set(match[1], new Set());
    }
    kinds.get(match[1]).add(Number(match[2]));
  }
  if (kinds.size === 0) {
    throw new NoVersionedTagsError();
  }
  return kinds;
}

/**
 * 行のコメント (行頭か半角の空白・タブの直後の `#` から行末まで) を除く。経緯として書かれた古いタグを、
 * 替えるべき参照として拾わないため。引用符やブロックスカラーを見ないのは、YAML とシェルの
 * どちらのコメントかを行から決められず、文法を追うと読み違いが増えるためである。
 */
function stripComment(line) {
  const match = line.match(/(^|[ \t])#/);
  return match ? line.slice(0, match.index) : line;
}

/** 式を含む種類の部分を、当てはまる種類の名前の正規表現にする (式の部分は空を含む任意の文字列)。 */
function kindMatcher(kindPart) {
  const pattern = kindPart
    .split(EXPRESSION_PATTERN)
    .map((literal) => literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${pattern}$`);
}

/**
 * 行ごとに読み、コメント以外の参照を、読める (matched) ものと読めない (unreadable) ものに分ける。
 * @param {{ path: string, content: string }[]} files
 */
function scanReferences(files) {
  const matched = [];
  const unreadable = [];
  for (const { path: file, content } of files) {
    // YAML は CR だけの改行も認めるので、LF・CRLF・CR のどれでも行を分ける
    for (const line of content.split(/\r\n|\r|\n/).map(stripComment)) {
      let from = line.indexOf(IMAGE_PREFIX);
      while (from !== -1) {
        const start = from + IMAGE_PREFIX.length;
        REFERENCE_PATTERN.lastIndex = start;
        const match = REFERENCE_PATTERN.exec(line);
        if (match && match[1] !== '') {
          matched.push({
            file,
            tag: line.slice(start, REFERENCE_PATTERN.lastIndex),
            kind: match[1],
            isExpression: match[1].includes('${{'),
            version: Number(match[2]),
          });
        } else {
          REFERENCE_TEXT_PATTERN.lastIndex = start;
          REFERENCE_TEXT_PATTERN.exec(line);
          unreadable.push({
            file,
            text: line.slice(start, REFERENCE_TEXT_PATTERN.lastIndex),
            reason: INVALID_REASONS.UNREADABLE,
          });
        }
        from = line.indexOf(IMAGE_PREFIX, start);
      }
    }
  }
  return { matched, unreadable };
}

/**
 * 参照ごとに最新の版と比べ、古いものと判定できないものを集める。
 * 式を含む種類は、どの種類を指すかが分からないので、式の外の文字列が合い、参照の版のタグを持つ
 * 種類に絞り、それらすべてに出ている最大の版を最新とする。出ていないタグへ替えるよう知らせないため。
 * 最新の版が参照の版と同じで、比べる種類のどれかにもっと新しい版があるときは、公開の遅れか
 * 作るのをやめた種類かを見分けられないので、判定できない参照として出す。
 * @param {ReturnType<typeof scanReferences>['matched']} references
 * @param {Map<string, Set<number>>} versions
 */
function evaluateReferences(references, versions) {
  const stale = [];
  const invalid = [];
  for (const ref of references) {
    let candidates;
    if (ref.isExpression) {
      const matcher = kindMatcher(ref.kind);
      const matchedKinds = [...versions].filter(([kind]) => matcher.test(kind));
      if (matchedKinds.length === 0) {
        invalid.push({ file: ref.file, text: ref.tag, reason: INVALID_REASONS.KIND_NOT_FOUND });
        continue;
      }
      candidates = matchedKinds.filter(([, set]) => set.has(ref.version)).map(([, set]) => set);
      if (candidates.length === 0) {
        invalid.push({ file: ref.file, text: ref.tag, reason: INVALID_REASONS.VERSION_NOT_FOUND });
        continue;
      }
    } else {
      const set = versions.get(ref.kind);
      if (!set) {
        invalid.push({ file: ref.file, text: ref.tag, reason: INVALID_REASONS.KIND_NOT_FOUND });
        continue;
      }
      if (!set.has(ref.version)) {
        invalid.push({ file: ref.file, text: ref.tag, reason: INVALID_REASONS.VERSION_NOT_FOUND });
        continue;
      }
      candidates = [set];
    }
    const common = [...candidates[0]].filter((v) => candidates.every((set) => set.has(v)));
    const latest = Math.max(...common);
    if (ref.version < latest) {
      stale.push({ file: ref.file, tag: ref.tag, version: ref.version, latest });
    } else if (candidates.some((set) => Math.max(...set) > ref.version)) {
      invalid.push({ file: ref.file, text: ref.tag, reason: INVALID_REASONS.NO_COMMON_NEWER });
    }
  }
  return { stale, invalid };
}

/**
 * 取得の結果 (parseCiImageTags の結果) と、workflow のファイル ({ path, content } の配列) から、古い参照を集める。
 * 取得や読み取りに失敗したものを 0 件として報告すると「古い参照は無い」に見えてしまうため、失敗は errors に積んで 0 件と区別する。
 * workflow の参照ごとの問題 (読めない書き方、指す種類や版が一覧に無い) は実行の失敗ではないので invalid に積み、黙って飛ばさない。
 * @param {{ tags?: unknown[], error?: string }} tagsResult
 * @param {{ path: string, content: string }[]} files
 */
export function summarizeCiImageRefs(tagsResult, files) {
  const errors = [];
  let versions = null;
  if (typeof tagsResult.error === 'string') {
    errors.push(tagsResult.error);
  } else {
    try {
      versions = versionsByKind(tagsResult.tags);
    } catch (error) {
      errors.push(
        error instanceof NoVersionedTagsError
          ? error.message
          : ERROR_MESSAGES.TAGS_FETCH_FAILED(error.message)
      );
    }
  }

  const { matched, unreadable } = scanReferences(files);
  let stale = [];
  let invalid = unreadable;
  if (versions) {
    const evaluated = evaluateReferences(matched, versions);
    stale = evaluated.stale;
    invalid = [...unreadable, ...evaluated.invalid];
  }

  return {
    error: errors.length > 0,
    errors,
    stale: uniqueSortedBy(stale, 'tag'),
    invalid: uniqueSortedBy(invalid, 'text'),
  };
}

/**
 * collect.sh が書き出した ci-image-tags.json の中身を読む。見るのは JSON の外形だけで、tags の要素が文字列かは見ない。
 * @param {string} raw
 * @returns {{ tags: unknown[] } | { error: string }}
 */
export function parseCiImageTags(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { error: ERROR_MESSAGES.TAGS_RESULT_MISSING };
  }
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    return { error: ERROR_MESSAGES.TAGS_RESULT_INVALID };
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return { error: ERROR_MESSAGES.TAGS_RESULT_INVALID };
  }
  if (Object.hasOwn(json, 'error')) {
    return typeof json.error === 'string' && json.error.trim() !== ''
      ? { error: json.error }
      : { error: ERROR_MESSAGES.TAGS_RESULT_INVALID };
  }
  if (Array.isArray(json.tags)) return { tags: json.tags };
  return { error: ERROR_MESSAGES.TAGS_RESULT_INVALID };
}

/**
 * `Link` ヘッダーから、`rel` に `next` を含む URL を返す。無ければ null。
 * URL は今のページの URL を基準に解決する。GHCR の外を指すときは、トークンを渡さないよう失敗にする。
 * @param {string | null} link
 * @param {string} baseUrl 今のページの URL
 */
export function nextPageUrl(link, baseUrl = GHCR_TAGS_URL) {
  // URL の中に `,` があっても切れないよう、`<...>` ごとに読む
  for (const [, target, params] of (link ?? '').matchAll(/<([^>]*)>([^<]*)/g)) {
    const rel = params.match(/;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,]+))/i);
    const rels = (rel?.[1] ?? rel?.[2] ?? '').toLowerCase().split(/\s+/);
    if (rels.includes('next')) {
      const url = new URL(target, baseUrl);
      if (url.origin !== GHCR_ORIGIN) {
        throw new Error(ERROR_MESSAGES.FOREIGN_NEXT_PAGE(url.toString()));
      }
      return url.toString();
    }
  }
  return null;
}

/**
 * GHCR の匿名トークンでタグの一覧を取る。一覧はページに分かれうるので、`Link` を辿ってすべて読む。
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<string[]>}
 */
export async function fetchCiImageTags(fetchImpl = fetch) {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const tokenResponse = await fetchImpl(GHCR_TOKEN_URL, { signal });
  if (!tokenResponse.ok) {
    throw new Error(ERROR_MESSAGES.TOKEN_HTTP(tokenResponse.status));
  }
  const token = (await tokenResponse.json())?.token;
  if (typeof token !== 'string' || token === '') {
    throw new Error(ERROR_MESSAGES.TOKEN_MISSING);
  }
  const tags = [];
  let url = GHCR_TAGS_URL;
  for (let page = 0; url; page += 1) {
    if (page >= MAX_TAG_PAGES) {
      throw new Error(ERROR_MESSAGES.TOO_MANY_PAGES);
    }
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
    if (!response.ok) {
      throw new Error(ERROR_MESSAGES.TAGS_HTTP(response.status));
    }
    const body = await response.json();
    if (body === null || typeof body !== 'object' || !('tags' in body)) {
      throw new Error(ERROR_MESSAGES.TAGS_BODY_INVALID);
    }
    // タグの無いリポジトリでは null が返りうる。形の合うタグが無いとして後で扱う
    const pageTags = body.tags ?? [];
    if (!Array.isArray(pageTags)) {
      throw new Error(ERROR_MESSAGES.TAGS_NOT_STRING_ARRAY);
    }
    tags.push(...pageTags);
    url = nextPageUrl(response.headers.get('link'), url);
  }
  return tags;
}
