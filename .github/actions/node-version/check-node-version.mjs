// Node のメジャー版が、基準のファイル (.node-version など)・Dockerfile のベースイメージ・
// Lambda のランタイムの指定でそろっているかを検査する。
// 版はそれぞれ別のファイルに書かれ、片方だけ上げても気づけないため、基準と食い違う箇所を落とす。
// 版を読めない箇所は、検査から漏れないよう黙って通さず落とす。
// 入出力 (環境変数、git、終了コード) は main.mjs が受け持ち、ここはテストできる関数だけを置く

import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, sep } from 'node:path';

/**
 * Node の版をタグに持つことが分かっているイメージ。
 * 正規表現の第 1 グループがタグ全体で、先頭の数字がメジャー版
 */
const KNOWN_NODE_IMAGES = [
  /^node:(.+)$/,
  /^public\.ecr\.aws\/lambda\/nodejs:(.+)$/,
  /^mcr\.microsoft\.com\/devcontainers\/javascript-node:(.+)$/,
];

/** Lambda のランタイムの指定を探すファイル (CDK のコード) */
const SOURCE_FILE = /\.(?:[cm]?ts|[cm]?js)$/;
const DECLARATION_FILE = /\.d\.[cm]?ts$/;

export const MESSAGES = {
  INVALID_DIRECTORY: (dir) => `directory はリポジトリのルートからの相対パスで指定してください: ${dir}`,
  DIRECTORY_MISSING: (dir) => `directory のディレクトリがありません: ${dir}`,
  INVALID_FILE: (file) => `node-version-file はリポジトリのルートからの相対パスで指定してください: ${file}`,
  BASE_MISSING: (file) => `${file} がありません`,
  BASE_UNREADABLE: (file) => `${file} からメジャー版を読めません (例: 26)`,
  NO_TARGET: 'Dockerfile も Lambda のランタイムの指定も見つかりません (検査の対象が空です)',
  MISMATCH: (label, found, file, expected) =>
    `${label}: Node のメジャー版が ${found} ですが、${file} は ${expected} です。` +
    `Node を上げるときは、${file} と、すべての Dockerfile と Lambda のランタイムの指定のメジャーをそろえてください`,
  UNKNOWN_FROM: (image) =>
    `FROM ${image} から Node の版を読めません。` +
    'Node を持たないイメージで Node を入れ直しているなら、同じファイルに ARG NODE_VERSION=<版> を書いてください。' +
    'Node の版をタグに持つイメージなら、nagiyu-workflows の node-version の action が読めるイメージに足す必要があります',
  UNKNOWN_RUNTIME: (label) =>
    `${label} から Node の版を読めません。Lambda のランタイムは、メジャー版を書いた指定 (Runtime.NODEJS_26_X など) にしてください`,
  OK: (count, expected) => `Node ${expected} で ${count} 件の指定がそろっています`,
  FAILED: (count) => `Node の版が食い違う、または読めない箇所が ${count} 件あります`,
};

/**
 * 基準のファイルの内容からメジャー版を取り出す。読めなければ null
 * @param {string} text
 * @returns {string | null}
 */
export function parseBaseMajor(text) {
  const match = text.trim().match(/^v?(\d+)(?:\.\d+)*$/);
  return match ? match[1] : null;
}

/**
 * Dockerfile を読み、Node のメジャー版を持つ行と、読めない FROM 行を集める
 * @param {string} content Dockerfile の中身
 * @returns {{ found: {line: number, major: string, label: string}[], unknown: {line: number, label: string, message: string}[] }}
 */
export function scanDockerfile(content) {
  const lines = content.split(/\r?\n/);
  const hasNodeArg = lines.some((l) => /^\s*ARG\s+NODE_VERSION=v?\d/i.test(l));
  const stages = new Set();
  const found = [];
  const unknown = [];

  lines.forEach((text, index) => {
    const line = index + 1;

    const arg = text.match(/^\s*ARG\s+NODE_VERSION=v?(\d+)/i);
    if (arg) {
      found.push({ line, major: arg[1], label: `ARG NODE_VERSION=${text.split('=')[1].trim()}` });
      return;
    }

    const from = text.match(/^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i);
    if (!from) return;
    const image = from[1];
    const stage = from[2];
    // 前のステージを指す FROM は、そのステージの FROM で検査済みのため
    const isPreviousStage = stages.has(image.toLowerCase());
    if (stage) stages.add(stage.toLowerCase());
    if (isPreviousStage) return;

    for (const pattern of KNOWN_NODE_IMAGES) {
      const match = image.match(pattern);
      if (!match) continue;
      const major = match[1].match(/^v?(\d+)/);
      if (major) found.push({ line, major: major[1], label: `FROM ${image}` });
      else unknown.push({ line, label: `FROM ${image}`, message: MESSAGES.UNKNOWN_FROM(image) });
      return;
    }
    // Node を持たないイメージに Node を入れ直すファイルは、ARG の版で検査するため
    if (!hasNodeArg) unknown.push({ line, label: `FROM ${image}`, message: MESSAGES.UNKNOWN_FROM(image) });
  });

  return { found, unknown };
}

/**
 * CDK のコードを読み、Lambda のランタイムの指定を集める。
 * `Runtime.NODEJS_26_X` の形と、L1 などで書く文字列 `'nodejs26.x'` の形を見る。
 * `Runtime.NODEJS_LATEST` のようにメジャー版を書かない指定は、読めない箇所として返す
 * @param {string} content
 * @returns {{ found: {line: number, major: string, label: string}[], unknown: {line: number, label: string, message: string}[] }}
 */
export function scanSource(content) {
  const found = [];
  const unknown = [];
  content.split(/\r?\n/).forEach((text, index) => {
    const line = index + 1;
    for (const match of text.matchAll(/\bRuntime\.NODEJS_([A-Z0-9_]+)/g)) {
      const label = match[0];
      const major = match[1].match(/^(\d+)_X$/);
      if (major) found.push({ line, major: major[1], label });
      else unknown.push({ line, label, message: MESSAGES.UNKNOWN_RUNTIME(label) });
    }
    for (const match of text.matchAll(/(['"`])nodejs(\d+)\.x\1/g)) {
      found.push({ line, major: match[2], label: match[0] });
    }
  });
  return { found, unknown };
}

/** パスがどちらの検査の対象か。対象でなければ null */
export function kindOf(path) {
  const name = path.split('/').pop();
  if (name === 'Dockerfile') return 'dockerfile';
  if (SOURCE_FILE.test(name) && !DECLARATION_FILE.test(name)) return 'source';
  return null;
}

/**
 * 1 つのファイルの検査結果を、エラーの配列にする
 * @param {string} path エラーに出すパス
 * @param {string} content
 * @param {'dockerfile' | 'source'} kind
 * @param {string} baseFile 基準のファイルのパス (メッセージに出す)
 * @param {string} expected 基準のメジャー版
 * @returns {{ count: number, errors: { path: string, line: number, message: string }[] }}
 */
export function checkFile(path, content, kind, baseFile, expected) {
  const { found, unknown } = kind === 'dockerfile' ? scanDockerfile(content) : scanSource(content);
  const errors = [];
  for (const f of found) {
    if (f.major !== expected) {
      errors.push({ path, line: f.line, message: MESSAGES.MISMATCH(f.label, f.major, baseFile, expected) });
    }
  }
  for (const u of unknown) errors.push({ path, line: u.line, message: u.message });
  return { count: found.length + unknown.length, errors };
}

/** ルートの外を指す、または絶対パスか */
function isOutsideRoot(path) {
  if (isAbsolute(path)) return true;
  const rel = normalize(path);
  return rel === '..' || rel.startsWith(`..${sep}`);
}

/**
 * リポジトリを検査する
 * @param {object} options
 * @param {string} options.root リポジトリのルート
 * @param {string} options.nodeVersionFile 基準のファイル。ルートからの相対パス
 * @param {string} options.directory 検査するディレクトリ。ルートからの相対パス
 * @param {(directory: string) => string[]} options.listFiles directory 配下のファイルを、ルートからの相対パス (区切りは `/`) で返す
 * @returns {{ ok: boolean, errors: { path?: string, line?: number, message: string }[], summary?: string }}
 */
export function checkRepo({ root, nodeVersionFile, directory, listFiles }) {
  const fail = (error) => ({ ok: false, errors: [error] });

  const dir = directory || '.';
  if (isOutsideRoot(dir)) return fail({ message: MESSAGES.INVALID_DIRECTORY(dir) });
  if (!existsSync(join(root, dir)) || !statSync(join(root, dir)).isDirectory()) {
    return fail({ message: MESSAGES.DIRECTORY_MISSING(dir) });
  }
  if (!nodeVersionFile || isOutsideRoot(nodeVersionFile)) {
    return fail({ message: MESSAGES.INVALID_FILE(nodeVersionFile) });
  }
  const basePath = join(root, nodeVersionFile);
  if (!existsSync(basePath)) return fail({ message: MESSAGES.BASE_MISSING(nodeVersionFile) });
  const expected = parseBaseMajor(readFileSync(basePath, 'utf8'));
  if (!expected) return fail({ path: nodeVersionFile, message: MESSAGES.BASE_UNREADABLE(nodeVersionFile) });

  let count = 0;
  const errors = [];
  for (const path of listFiles(dir)) {
    const kind = kindOf(path);
    if (!kind) continue;
    const result = checkFile(path, readFileSync(join(root, path), 'utf8'), kind, nodeVersionFile, expected);
    count += result.count;
    errors.push(...result.errors);
  }

  if (count === 0) return fail({ message: MESSAGES.NO_TARGET });
  if (errors.length > 0) return { ok: false, errors, summary: MESSAGES.FAILED(errors.length) };
  return { ok: true, errors: [], summary: MESSAGES.OK(count, expected) };
}

/** エラーを GitHub Actions の注釈の行にする */
export function formatError({ path, line, message }) {
  const props = [path && `file=${path}`, line && `line=${line}`].filter(Boolean).join(',');
  return `::error${props ? ` ${props}` : ''}::${message}`;
}
