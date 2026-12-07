// docs の配置・リンク・出典を検査する。
// 文書は <docs-dir>/layout.json の patterns に沿った場所に置き、docs の中の相対リンクは docs の中で閉じる。
// 文書はコードの写しになりうるため、frontmatter の sources に挙げたファイルのハッシュ (sources_hash) が
// 今のコードと食い違っていないかを確かめ、PR のコメントにする Markdown を作る。
// 入出力 (環境変数、GITHUB_OUTPUT など) は main.mjs が受け持ち、ここはテストできる関数だけを置く

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const MARKER = '<!-- nagiyu-workflows:docs-sources -->';
export const LAYOUT_FILE = 'layout.json';
const KEYS = ['sources', 'sources_hash', 'unimplemented'];
// コメントの上限 (65536 文字) に収めるための、本文のバイト数の上限
export const MAX_BODY_BYTES = 48000;

export const MESSAGES = {
  NO_FRONTMATTER_END: 'frontmatter の終わり (---) が見つかりません',
  INVALID_LINE: (line) => `frontmatter の行を解釈できません: ${line}`,
  INVALID_DOCS_DIR: (dir) =>
    `docs-dir はリポジトリのルートからの相対パスで指定してください: ${dir}`,
  DOCS_DIR_MISSING: (dir) => `docs-dir のディレクトリがありません: ${dir}`,
  NO_FRONTMATTER: 'frontmatter がありません (sources が必須です)',
  UNKNOWN_KEY: (key) =>
    `frontmatter のキー ${key} は使えません (使えるのは ${KEYS.join(' / ')})`,
  SOURCES_REQUIRED: 'sources がありません (出典が無い文書は sources: [] と書いてください)',
  SOURCES_NOT_ARRAY: 'sources は配列にしてください',
  HASH_REQUIRED: 'sources が空でないので sources_hash が必要です',
  HASH_FORBIDDEN: 'sources が空の文書に sources_hash は書けません',
  UNIMPLEMENTED_VALUE: 'unimplemented は true のときだけ書けます',
  UNIMPLEMENTED_FORBIDDEN:
    'unimplemented: true の文書は develop / master に入れられません (実装されてから入れてください)',
  SOURCE_OUTSIDE: 'sources はリポジトリのルートからの相対パスで書いてください',
  SOURCE_GLOB: 'sources には glob を書けません (ファイルのパスを列挙してください)',
  SOURCE_MISSING: 'sources のファイルがありません',
  HASH_MISMATCH:
    'sources のコードが、文書を作ったときから変わっています (sources_hash が一致しません)',
  LAYOUT_MISSING: `${LAYOUT_FILE} がありません (文書を置ける場所を patterns に書いてください)`,
  LAYOUT_UNREADABLE: (message) => `${LAYOUT_FILE} を JSON として読めません: ${message}`,
  LAYOUT_PATTERNS: 'patterns は文字列の配列にしてください',
  LAYOUT_PLACEHOLDERS:
    'placeholders は、プレースホルダの名前から、リポジトリのルートからの相対パスのディレクトリへの対応にしてください',
  LAYOUT_TEMPLATE: 'template は <ディレクトリ>/<名前> の形の文字列にしてください',
  NOT_IN_LAYOUT: `${LAYOUT_FILE} の patterns のどれにも当たりません (patterns に沿った場所に置いてください)`,
  PLACEHOLDER_DIR_MISSING: (dir, value) =>
    `配置の ${dir}/${value} に当たるディレクトリがリポジトリにありません`,
  LINK_OUTSIDE: (docsDir) => `${docsDir} の外へのリンクです (パスはコード表記で書いてください)`,
  LINK_BROKEN: 'リンク先がありません',
};

/** CRLF を LF にそろえる。改行コードの違いでハッシュがぶれないようにするため */
export function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

/** 引用符で囲まれていればはずし、そうでなければ末尾のコメントを落とす */
function parseScalar(raw) {
  const value = raw.trim();
  const quoted = value.match(/^(["'])(.*)\1$/);
  if (quoted) return quoted[2];
  return value.replace(/\s+#.*$/, '').trim();
}

/** `[a, b]` 形式のインライン配列を配列にする */
function parseInlineArray(raw) {
  const inner = raw.trim().replace(/\s+#.*$/, '').trim().slice(1, -1).trim();
  if (inner === '') return [];
  return inner.split(',').map((item) => parseScalar(item));
}

/** frontmatter を読む。対応するのはスカラー・`[a, b]`・`- ` のブロック配列だけ。無ければ null */
export function parseFrontmatter(text) {
  const lines = normalizeNewlines(text).split('\n');
  if (lines[0] !== '---') return null;
  const end = lines.indexOf('---', 1);
  if (end === -1) throw new Error(MESSAGES.NO_FRONTMATTER_END);

  const fields = {};
  let currentKey = null;
  for (let i = 1; i < end; i++) {
    const line = lines[i];
    if (line.trim() === '' || line.trim().startsWith('#')) continue;

    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && currentKey !== null && Array.isArray(fields[currentKey])) {
      fields[currentKey].push(parseScalar(item[1]));
      continue;
    }

    const pair = line.match(/^([A-Za-z_][\w-]*):(?:\s+(.*)|\s*)$/);
    if (!pair) throw new Error(MESSAGES.INVALID_LINE(line));
    const [, key, rest = ''] = pair;
    currentKey = key;
    if (rest.trim() === '') fields[key] = [];
    else if (rest.trim().startsWith('[')) fields[key] = parseInlineArray(rest);
    else fields[key] = parseScalar(rest);
  }
  return { fields };
}

/**
 * sources のハッシュを求める。
 * パスでソートし、各ファイルの「パス + 改行 + 中身 (LF 正規化)」を連結して sha256 にする。
 * nagiyu-platform と同じ値にするため、この計算は変えない
 */
export function computeSourcesHash(root, sources) {
  const hash = createHash('sha256');
  for (const path of [...sources].sort()) {
    const content = normalizeNewlines(readFileSync(join(root, path), 'utf8'));
    hash.update(`${path}\n${content}`);
  }
  return hash.digest('hex');
}

/** docs-dir 配下のすべての .md を、docs-dir からの相対パス (/ 区切り) で列挙する (ソート済み) */
export function listDocFiles(docsRoot) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) files.push(relative(docsRoot, full).split(sep).join('/'));
    }
  };
  walk(docsRoot);
  return files.sort();
}

/**
 * layout.json を読み、形を確かめる。
 * placeholders と template は、使わないリポジトリでは書かなくてよい。
 * { layout, problems } を返す。problems があるときは layout は null
 */
export function loadLayout(root, docsRoot) {
  const file = join(docsRoot, LAYOUT_FILE);
  if (!existsSync(file)) return { layout: null, problems: [{ message: MESSAGES.LAYOUT_MISSING }] };
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return { layout: null, problems: [{ message: MESSAGES.LAYOUT_UNREADABLE(error.message) }] };
  }

  const problems = [];
  const { patterns, placeholders = {}, template = null } = raw ?? {};
  if (!Array.isArray(patterns) || patterns.some((p) => typeof p !== 'string' || p === '')) {
    problems.push({ message: MESSAGES.LAYOUT_PATTERNS });
  }
  if (
    placeholders === null ||
    typeof placeholders !== 'object' ||
    Array.isArray(placeholders) ||
    Object.values(placeholders).some(
      (dir) => typeof dir !== 'string' || dir === '' || isOutsideRoot(root, dir),
    )
  ) {
    problems.push({ message: MESSAGES.LAYOUT_PLACEHOLDERS });
  }
  if (template !== null && (typeof template !== 'string' || !/^[^/]+(\/[^/]+)*\/[^/]+$/.test(template))) {
    problems.push({ message: MESSAGES.LAYOUT_TEMPLATE });
  }
  if (problems.length > 0) return { layout: null, problems };
  return { layout: { patterns, placeholders, template }, problems };
}

/**
 * patterns のセグメント (`<name>.md` など) を正規表現にする。
 * プレースホルダは / を含まない 1 文字以上の文字列に当たる
 */
function compileSegment(segment) {
  const names = [];
  const source = segment
    .split(/(<[a-z]+>)/)
    .map((part) => {
      const placeholder = part.match(/^<([a-z]+)>$/);
      if (placeholder) {
        names.push(placeholder[1]);
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  return { regex: new RegExp(`^${source}$`), names };
}

/**
 * docs-dir からの相対パスが、配置の patterns のどれかに当たるかを調べる。
 * placeholders に載っているプレースホルダは、リポジトリのルートに同名のディレクトリがあることも確かめる。
 * 雛形 (template) は、そのディレクトリが実在しない前提で、配置にだけ当てる。
 *
 * @returns { matched, isTemplate, problem }。problem は、当たったがディレクトリが無いときの説明
 */
export function matchLayout(root, path, layout) {
  const parts = path.split('/');
  const cut = layout.template === null ? -1 : layout.template.lastIndexOf('/');
  const templateDir = cut === -1 ? null : layout.template.slice(0, cut);
  const templateName = cut === -1 ? null : layout.template.slice(cut + 1);
  for (const pattern of layout.patterns) {
    const compiled = pattern.split('/').map(compileSegment);
    if (compiled.length !== parts.length) continue;
    const captured = {};
    let ok = true;
    for (let i = 0; i < compiled.length && ok; i++) {
      const m = parts[i].match(compiled[i].regex);
      if (!m) ok = false;
      else compiled[i].names.forEach((name, j) => (captured[name] = m[j + 1]));
    }
    if (!ok) continue;

    let isTemplate = false;
    for (const [name, dir] of Object.entries(layout.placeholders)) {
      const value = captured[name];
      if (value === undefined) continue;
      if (dir === templateDir && value === templateName) {
        isTemplate = true;
        continue;
      }
      const target = join(root, dir, value);
      if (!existsSync(target) || !statSync(target).isDirectory()) {
        return { matched: false, isTemplate: false, problem: MESSAGES.PLACEHOLDER_DIR_MISSING(dir, value) };
      }
    }
    return { matched: true, isTemplate, problem: null };
  }
  return { matched: false, isTemplate: false, problem: null };
}

const MARKDOWN_LINK = /\[[^\]]*\]\(([^)]+)\)/g;
const FENCE = /^\s*(`{3,}|~{3,})/;
const INLINE_CODE = /(`+)(?:(?!\1).)+?\1/g;
const EXTERNAL_PREFIXES = ['http://', 'https://', 'mailto:', 'tel:', 'data:', '#'];

/** コードブロックとコード表記を除く。中の例示をリンクと誤って拾わないため */
export function stripCode(content) {
  const lines = [];
  let fence = null;
  for (const line of normalizeNewlines(content).split('\n')) {
    const match = line.match(FENCE);
    if (fence === null) {
      if (match) {
        fence = match[1][0].repeat(match[1].length);
        continue;
      }
      lines.push(line.replace(INLINE_CODE, ''));
    } else if (match && match[1].startsWith(fence)) {
      fence = null;
    }
  }
  return lines.join('\n');
}

/** 文書の中の相対リンク (画像を含む) の行き先を、# と ? を落として列挙する */
export function extractLinkTargets(content) {
  const targets = [];
  for (const [, raw] of stripCode(content).matchAll(MARKDOWN_LINK)) {
    let target = raw.trim();
    if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1).trim();

    // タイトル付き ([text](path "title")) は、パスの部分だけを見る
    const titleIndexes = [target.indexOf(' "'), target.indexOf(" '")].filter((i) => i !== -1);
    const path = titleIndexes.length > 0 ? target.slice(0, Math.min(...titleIndexes)).trim() : target;

    if (path === '' || EXTERNAL_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) continue;

    const withoutFragment = path.split('#', 1)[0].split('?', 1)[0];
    if (withoutFragment !== '') targets.push(withoutFragment);
  }
  return targets;
}

/**
 * 文書のリンクを確かめる。/ で始まるリンクはリポジトリのルートから解決する。
 * docs-dir の外へのリンクは、docs だけを公開する先で壊れるので落とす
 */
export function validateLinks(root, docsRoot, docsDir, file, content) {
  const problems = [];
  for (const target of extractLinkTargets(content)) {
    const resolved = target.startsWith('/')
      ? resolve(root, target.replace(/^\/+/, ''))
      : resolve(dirname(file), target);
    const rel = relative(docsRoot, resolved);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      problems.push({ message: MESSAGES.LINK_OUTSIDE(docsDir), value: target });
    } else if (!existsSync(resolved)) {
      problems.push({ message: MESSAGES.LINK_BROKEN, value: target });
    }
  }
  return problems;
}

/** リポジトリのルートの外を指す (絶対パスや .. で抜ける) パスか */
export function isOutsideRoot(root, path) {
  const rel = relative(root, resolve(root, path));
  return rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || resolve(root, path) === path;
}

/**
 * sources の実在・glob 禁止を確かめ、読めるときはハッシュの照合まで行う。
 * 問題は { message, value? } で返す。照合できたときは current に今のハッシュを入れる
 */
function validateSources(root, fields) {
  const problems = [];
  const sources = fields.sources;
  let readable = true;
  for (const path of sources) {
    if (isOutsideRoot(root, path)) {
      problems.push({ message: MESSAGES.SOURCE_OUTSIDE, value: path });
      readable = false;
    } else if (/[*?{}]/.test(path)) {
      // `[` `]` は Next.js の動的ルート ([id] など) の実在するファイル名なので glob として扱わない。
      // glob のつもりの `[abc]` は、次の存在確認で落ちる
      problems.push({ message: MESSAGES.SOURCE_GLOB, value: path });
      readable = false;
    } else if (!existsSync(join(root, path)) || statSync(join(root, path)).isDirectory()) {
      problems.push({ message: MESSAGES.SOURCE_MISSING, value: path });
      readable = false;
    }
  }
  const current = readable ? computeSourcesHash(root, sources) : null;
  return { problems, current };
}

/** 1 文書を検査する。{ problems, current } を返す。current は修正に使う今のハッシュ (出せないときは null) */
export function validateDoc(root, parsed, forbidUnimplemented) {
  if (parsed === null) return { problems: [{ message: MESSAGES.NO_FRONTMATTER }], current: null };
  const { fields } = parsed;
  const problems = [];
  let current = null;

  for (const key of Object.keys(fields)) {
    if (!KEYS.includes(key)) problems.push({ message: MESSAGES.UNKNOWN_KEY(key) });
  }

  if (fields.sources === undefined) problems.push({ message: MESSAGES.SOURCES_REQUIRED });
  else if (!Array.isArray(fields.sources)) problems.push({ message: MESSAGES.SOURCES_NOT_ARRAY });
  else if (fields.sources.length === 0) {
    if (fields.sources_hash !== undefined) problems.push({ message: MESSAGES.HASH_FORBIDDEN });
  } else {
    const result = validateSources(root, fields);
    problems.push(...result.problems);
    if (!fields.sources_hash) {
      problems.push({ message: MESSAGES.HASH_REQUIRED, needsHash: true });
      current = result.current;
    } else if (result.current !== null && result.current !== fields.sources_hash) {
      problems.push({
        message: MESSAGES.HASH_MISMATCH,
        needsHash: true,
        written: fields.sources_hash,
      });
      current = result.current;
    }
  }

  if (fields.unimplemented !== undefined) {
    if (fields.unimplemented !== 'true') problems.push({ message: MESSAGES.UNIMPLEMENTED_VALUE });
    else if (forbidUnimplemented) problems.push({ message: MESSAGES.UNIMPLEMENTED_FORBIDDEN });
  }
  return { problems, current };
}

/** ログに出す 1 件分の行 */
function logLines(label, problem, current) {
  const lines = [`${label}: ${problem.message}${problem.value ? `: ${problem.value}` : ''}`];
  if (problem.written) lines.push(`      文書の値: ${problem.written}`);
  if (problem.needsHash) lines.push(`      今のコードのハッシュ: ${current}`);
  return lines;
}

/** PR コメントと step summary に出す Markdown を作る */
export function buildReport(docsDir, docCount, results) {
  const failed = results.filter((r) => r.problems.length > 0);
  if (failed.length === 0) {
    return `${MARKER}\n## docs の検査: 成功\n\n\`${docsDir}\` の文書 ${docCount} 本に、問題はありません。\n`;
  }
  const count = failed.reduce((sum, r) => sum + r.problems.length, 0);
  let body = `${MARKER}\n## docs の検査: 失敗\n\n\`${docsDir}\` の文書に ${count} 件の問題があります。\n\n### 問題の一覧\n\n`;
  for (const r of failed) {
    body += `- \`${r.label}\`\n`;
    for (const p of r.problems) {
      body += `  - ${p.message}${p.value ? `: \`${p.value}\`` : ''}\n`;
      if (p.written) body += `    - 文書の値: \`${p.written}\`\n`;
    }
  }
  const withHash = failed.filter((r) => r.current);
  if (withHash.length > 0) {
    body += '\n### 今のコードのハッシュ\n\n| 文書 | 今のハッシュ |\n| --- | --- |\n';
    for (const r of withHash) body += `| \`${r.label}\` | \`${r.current}\` |\n`;
    body +=
      '\n### 直し方\n\n' +
      'sources のコードに合わせて本文を見直してください。本文が今のコードと合っていることを確かめてから、' +
      '上の「今のハッシュ」を文書の frontmatter の `sources_hash` に書いてください。' +
      '確かめずに値だけ書き換えると、検査が意味を失います。\n';
  }
  return body;
}

/** コメントの上限に収まるよう、バイト数で切り詰める */
export function truncateBody(body) {
  const bytes = Buffer.from(body, 'utf8');
  if (bytes.length <= MAX_BODY_BYTES) return body;
  const cut = bytes.subarray(0, MAX_BODY_BYTES).toString('utf8').replace(/�$/, '');
  return `${cut}\n\n(長いため、ここで切り詰めました。全体は run のログを見てください)\n`;
}

/**
 * root (リポジトリのルート) の docsDir 配下を検査する。
 * { ok, body, errors } を返す。body は PR のコメントにする Markdown、errors はログに出す行
 */
export function checkDocs({ root, docsDir: rawDocsDir, baseRef = '' }) {
  const docsDir = (rawDocsDir ?? 'docs').replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  // 未実装の仕様は、実装済みを前提にする develop / master には入れない
  const forbidUnimplemented = baseRef === 'develop' || baseRef === 'master';

  if (docsDir === '' || isOutsideRoot(root, docsDir)) {
    return {
      ok: false,
      body: `${MARKER}\n## docs の検査: 失敗\n\n${MESSAGES.INVALID_DOCS_DIR(`\`${rawDocsDir}\``)}\n`,
      errors: [MESSAGES.INVALID_DOCS_DIR(rawDocsDir)],
    };
  }
  const docsRoot = join(root, docsDir);
  if (!existsSync(docsRoot) || !statSync(docsRoot).isDirectory()) {
    return {
      ok: false,
      body: `${MARKER}\n## docs の検査: 失敗\n\n${MESSAGES.DOCS_DIR_MISSING(`\`${docsDir}\``)}\n`,
      errors: [MESSAGES.DOCS_DIR_MISSING(docsDir)],
    };
  }

  // layout.json が読めなくても、配置のほかの検査は続ける
  const { layout, problems: layoutProblems } = loadLayout(root, docsRoot);
  const results = [{ label: `${docsDir}/${LAYOUT_FILE}`, problems: layoutProblems, current: null }];

  const files = listDocFiles(docsRoot);
  for (const path of files) {
    const label = `${docsDir}/${path}`;
    const file = join(docsRoot, path);
    const problems = [];
    let isTemplate = false;
    if (layout !== null) {
      const placement = matchLayout(root, path, layout);
      if (!placement.matched) problems.push({ message: placement.problem ?? MESSAGES.NOT_IN_LAYOUT });
      isTemplate = placement.isTemplate;
    }
    try {
      const content = readFileSync(file, 'utf8');
      problems.push(...validateLinks(root, docsRoot, docsDir, file, content));
      // 雛形の frontmatter は、書き方の見本 (行末の説明や、実在しない sources) なので、出典の検査をしない
      if (isTemplate) {
        results.push({ label, problems, current: null });
        continue;
      }
      const result = validateDoc(root, parseFrontmatter(content), forbidUnimplemented);
      results.push({ label, problems: [...problems, ...result.problems], current: result.current });
    } catch (error) {
      results.push({ label, problems: [...problems, { message: error.message }], current: null });
    }
  }

  const failed = results.filter((r) => r.problems.length > 0);
  const count = failed.reduce((sum, r) => sum + r.problems.length, 0);
  const errors = [];
  if (count > 0) {
    errors.push(`docs に ${count} 件の問題があります。`);
    for (const r of failed) {
      for (const p of r.problems) {
        for (const line of logLines(r.label, p, r.current)) errors.push(`ERROR ${line}`);
      }
    }
  }
  return {
    ok: count === 0,
    body: buildReport(docsDir, files.length, results),
    errors,
    summary: count === 0 ? `docs ${files.length} 本、問題なし` : null,
  };
}
