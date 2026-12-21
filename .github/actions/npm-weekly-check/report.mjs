// npm audit と npm outdated の結果を集計し、Issue のタイトルと本文を作る。
// 入出力 (環境変数、ファイル、GITHUB_OUTPUT など) は main.mjs が受け持ち、ここはテストできる関数だけを置く

export const MARKER = '<!-- nagiyu-workflows:npm-weekly-check -->';
// 取得に失敗した項目の件数セルに入れる表記。0 と区別するため
export const FAILED_CELL = '取得失敗';
// Issue の本文の上限 (65536 文字) を超えて起票に失敗しないよう、バイト数で余裕を持って切る
export const MAX_BODY_BYTES = 60000;

export const AUDIT_FAILED = Object.freeze({
  error: true,
  critical: 0,
  high: 0,
  moderate: 0,
  low: 0,
  criticalPackages: [],
  highPackages: [],
});

// 呼ぶ側のワークフローから、このリポジトリへの参照を探す。版はこのリポジトリのタグ vX.Y.Z で決まる
export const WORKFLOWS_REPO = 'nagiyu/nagiyu-workflows';

export const WORKFLOW_REFS_FAILED = Object.freeze({
  error: true,
  latest: null,
  refs: [],
});

// CI の共通のイメージのタグの結果を渡さない呼び出しでは、古い参照も判定できない参照も無いものとして、表の行を 0 にし、節を出さず、起票の判定にも加えない
export const CI_IMAGE_REFS_EMPTY = Object.freeze({ error: false, errors: [], stale: [], invalid: [] });

export const OUTDATED_FAILED = Object.freeze({
  error: true,
  count: 0,
  majorCount: 0,
  majorPackages: [],
  nagiyuCount: 0,
  nagiyuBreakingCount: 0,
  nagiyuPackages: [],
});

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** npm が JSON でエラーを返したか ({"error": {"code": ..., "summary": ...}}) */
function isNpmError(json) {
  return isObject(json) && isObject(json.error) && ('code' in json.error || 'summary' in json.error);
}

/** JSON として読む。空や JSON でなければ null */
function parseJson(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** null と false を既定値に置き換える (jq の `//` と同じ) */
function or(value, fallback) {
  return value === null || value === undefined || value === false ? fallback : value;
}

/** 文字列を UTF-16 のコード単位ではなく、コードポイントの順で比べる */
export function compareStrings(a, b) {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

/** null を先に、文字列をコードポイントの順に並べ、重複を除く */
function uniqueSorted(values) {
  return [...new Set(values)].sort((a, b) => {
    if (a === b) return 0;
    if (a === null || a === undefined) return -1;
    if (b === null || b === undefined) return 1;
    return compareStrings(String(a), String(b));
  });
}

/**
 * `npm audit --json` の出力を集計する。
 * npm audit --json は脆弱性が無くても metadata を含む JSON を出す。
 * 出力が空、JSON でない、または npm のエラーを返したときは、0 件と区別して取得失敗にする
 * (0 件として報告すると、本文が問題なしに見えるため)
 */
export function summarizeAudit(raw) {
  const json = parseJson(raw);
  if (!isObject(json) || isNpmError(json)) return { ...AUDIT_FAILED };
  const counts = or(json.metadata?.vulnerabilities, {});
  const vulnerabilities = or(json.vulnerabilities, {});
  if (!isObject(vulnerabilities)) return { ...AUDIT_FAILED };
  const bySeverity = (severity) =>
    uniqueSorted(
      Object.entries(vulnerabilities)
        .filter(([, v]) => isObject(v) && v.severity === severity)
        .map(([name]) => name),
    );
  return {
    critical: or(counts.critical, 0),
    high: or(counts.high, 0),
    moderate: or(counts.moderate, 0),
    low: or(counts.low, 0),
    criticalPackages: bySeverity('critical'),
    highPackages: bySeverity('high'),
  };
}

/** 版の先頭の数字 3 つ ([major, minor, patch])。数字が無い部分は 0 */
function versionParts(version) {
  const m = version.match(/^([0-9]+)\.?([0-9]*)\.?([0-9]*)/);
  return [m[1], m[2], m[3]].map((part) => (part === '' ? 0 : Number(part)));
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function startsWithDigit(value) {
  return typeof value === 'string' && /^[0-9]/.test(value);
}

/** npm outdated --json の形の違い (依存元ごとの配列、配列のトップ) をならして、1 件ずつにする */
function flattenOutdated(json) {
  const entry = (name, value) => ({
    name: or(name, null),
    current: or(value?.current, null),
    latest: or(value?.latest, null),
  });
  if (isObject(json)) {
    return Object.entries(json).flatMap(([name, value]) =>
      Array.isArray(value) ? value.map((v) => entry(name, v)) : [entry(name, value)],
    );
  }
  if (Array.isArray(json)) return json.map((v) => entry(or(v?.name, v?.package), v));
  return [];
}

/**
 * `npm outdated --json` の出力を集計する。
 * - npm outdated --json は更新可能なものが無くても {} を出す。出力が空なのはコマンド自体が失敗した場合で、0 件と区別する
 * - 同じパッケージが依存元ごとに複数回出るため、名前の重複を除いて数える
 * - @nagiyu/* は別の節に出すため、count と major の集計には含めない
 * - 範囲 (^0.1.1 など) の外に出た版も拾うため、範囲内の最新を指す wanted ではなく latest と比べる
 * - 0.x の間はマイナー版を上げる変更が壊れる変更になるので、breaking はメジャー差、または 0.x でのマイナー差とする
 */
export function summarizeOutdated(raw) {
  const json = parseJson(raw);
  if (json === null || isNpmError(json)) return { ...OUTDATED_FAILED };

  const everything = flattenOutdated(json);
  const isNagiyu = (item) => (item.name ?? '').startsWith('@nagiyu/');
  const others = everything.filter((item) => !isNagiyu(item));

  const nagiyuAll = everything
    .filter(isNagiyu)
    .filter((item) => startsWithDigit(item.current) && startsWithDigit(item.latest))
    .map((item) => ({ item, c: versionParts(item.current), l: versionParts(item.latest) }))
    .filter(({ c, l }) => compareVersions(l, c) > 0)
    .map(({ item, c, l }) => ({
      name: item.name,
      current: item.current,
      latest: item.latest,
      breaking: l[0] !== c[0] || (c[0] === 0 && l[1] !== c[1]),
    }))
    .sort(
      (a, b) =>
        compareStrings(a.name, b.name) ||
        compareStrings(a.current, b.current) ||
        compareStrings(a.latest, b.latest),
    );
  const nagiyu = nagiyuAll.filter(
    (pkg, i) =>
      i === 0 ||
      pkg.name !== nagiyuAll[i - 1].name ||
      pkg.current !== nagiyuAll[i - 1].current ||
      pkg.latest !== nagiyuAll[i - 1].latest,
  );

  const names = uniqueSorted(others.map((item) => item.name));
  const majorPackages = uniqueSorted(
    others
      .filter((item) => startsWithDigit(item.current) && startsWithDigit(item.latest))
      .filter((item) => versionParts(item.latest)[0] > versionParts(item.current)[0])
      .map((item) => item.name),
  );

  return {
    count: names.length,
    majorCount: majorPackages.length,
    majorPackages,
    nagiyuCount: nagiyu.length,
    nagiyuBreakingCount: nagiyu.filter((pkg) => pkg.breaking).length,
    nagiyuPackages: nagiyu,
  };
}

/** タグ vX.Y.Z の [major, minor, patch]。その形でなければ null */
function parseVersionTag(tag) {
  const m = /^v([0-9]+)\.([0-9]+)\.([0-9]+)$/.exec(tag);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const USES_PATTERN = new RegExp(
  `^\\s*(?:-\\s*)?uses:\\s*["']?${escapeRegExp(WORKFLOWS_REPO)}/([^@\\s"']+)@([^\\s"'#]+)`,
  'i',
);

/**
 * ワークフローのファイル ({ path, content } の配列) から、このリポジトリへの `uses:` の参照を集める。
 * target は参照先のパス (`.github/actions/npm-weekly-check` など)、ref は `@` の後ろ
 */
export function findWorkflowRefs(files) {
  return files.flatMap(({ path, content }) =>
    content.split(/\r?\n/).flatMap((line) => {
      const m = USES_PATTERN.exec(line);
      return m ? [{ file: path, target: m[1], ref: m[2] }] : [];
    }),
  );
}

/**
 * このリポジトリのタグの一覧 (1 行に 1 つ) と、呼ぶ側のワークフローのファイルから、最新の版より古い参照を集める。
 * - 最新の版は、vX.Y.Z の形のタグのうち最大のもの。タグが取れなければ、古い参照が無いことと区別して取得失敗にする
 * - vX.Y.Z の形でない参照 (ブランチや SHA) は、版を比べられないので数えない
 * - breaking の決め方は @nagiyu/* と同じ (メジャー差、または 0.x でのマイナー差)
 */
export function summarizeWorkflowRefs(rawTags, files) {
  const versions = (typeof rawTags === 'string' ? rawTags.split(/\r?\n/) : [])
    .map((tag) => tag.trim())
    .map((tag) => ({ tag, parts: parseVersionTag(tag) }))
    .filter(({ parts }) => parts !== null)
    .sort((a, b) => compareVersions(b.parts, a.parts));
  if (versions.length === 0) return { ...WORKFLOW_REFS_FAILED };
  const latest = versions[0];

  const all = findWorkflowRefs(files)
    .map((ref) => ({ ...ref, parts: parseVersionTag(ref.ref) }))
    .filter(({ parts }) => parts !== null && compareVersions(latest.parts, parts) > 0)
    .map(({ file, target, ref, parts }) => ({
      file,
      target,
      current: ref,
      breaking: latest.parts[0] !== parts[0] || (parts[0] === 0 && latest.parts[1] !== parts[1]),
    }))
    .sort(
      (a, b) =>
        compareStrings(a.file, b.file) || compareStrings(a.target, b.target) || compareStrings(a.current, b.current),
    );
  const refs = all.filter(
    (r, i) =>
      i === 0 || r.file !== all[i - 1].file || r.target !== all[i - 1].target || r.current !== all[i - 1].current,
  );
  return { latest: latest.tag, refs };
}

/** JST の日時の各部分。実行時刻 (金曜 18:17 UTC など) は UTC では前日にあたりうるため、JST で決める */
export function jstParts(date) {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const year = jst.getUTCFullYear();
  const startOfYear = Date.UTC(year, 0, 1);
  const yday = Math.floor((Date.UTC(year, jst.getUTCMonth(), jst.getUTCDate()) - startOfYear) / 86400000);
  // date +%U と同じ。日曜日を週の始まりとし、年の最初の日曜日より前は第 00 週
  const week = Math.floor((yday + 7 - jst.getUTCDay()) / 7);
  const day = `${year}-${pad(jst.getUTCMonth() + 1)}-${pad(jst.getUTCDate())}`;
  return {
    year: String(year),
    week: pad(week),
    date: day,
    time: `${day} ${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())} JST`,
  };
}

/** Issue のタイトル */
export function buildTitle(now) {
  const { year, week, date } = jstParts(now);
  return `[NPM管理] ${year}年第${week}週 パッケージ管理レポート (${date})`;
}

/** workflow のパスや参照の文字列は呼ぶ側が書いたもので、バッククォートや両端の半角の空白を含みうる。それでもコード表記が崩れないように囲む (改行は含まない前提) */
function codeSpan(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.includes('`') || (/^ .* $/s.test(text) && text.trim() !== '') ? ' ' : '';
  return text === '' ? `${fence} ${fence}` : `${fence}${pad}${text}${pad}${fence}`;
}

function packageList(packages) {
  return packages.map((p) => `\`${p}\``).join(', ');
}

/** プロジェクトのディレクトリの表記。ルートは「ルート」と書く */
export function projectLabel(dir) {
  return dir === '.' ? 'ルート' : `\`${dir}\``;
}

/**
 * 報告することがあるか。脆弱性・更新可能なパッケージ・@nagiyu/* の更新・nagiyu-workflows の古い参照・
 * CI の共通のイメージの古いタグと判定できない参照のどれかがあるか、取得に失敗したものがあれば true。
 * projects は { dir, audit, outdated } の配列 (audit と outdated は summarizeAudit と summarizeOutdated の結果)、
 * workflowRefs は summarizeWorkflowRefs の結果、ciImageRefs は summarizeCiImageRefs の結果
 */
export function hasFindings(
  projects,
  workflowRefs = { latest: null, refs: [] },
  ciImageRefs = CI_IMAGE_REFS_EMPTY,
) {
  if (workflowRefs.error || (workflowRefs.refs ?? []).length > 0) return true;
  if (ciImageRefs.error || ciImageRefs.stale.length > 0 || ciImageRefs.invalid.length > 0) return true;
  return projects.some(
    ({ audit, outdated }) =>
      Boolean(audit.error) ||
      Boolean(outdated.error) ||
      (audit.critical ?? 0) + (audit.high ?? 0) + (audit.moderate ?? 0) + (audit.low ?? 0) > 0 ||
      (outdated.count ?? 0) > 0 ||
      (outdated.nagiyuCount ?? 0) > 0,
  );
}

/**
 * Issue の本文。projects は { dir, audit, outdated } の配列で、dir はリポジトリのルートからの相対 (ルートは '.')。
 * workflowRefs は summarizeWorkflowRefs の結果、ciImageRefs は summarizeCiImageRefs の結果。
 * 件数の表はプロジェクトごとに列を分け、検出対象と @nagiyu/* の節はプロジェクトごとに見出しを分ける。
 * nagiyu-workflows の参照はリポジトリで 1 つなので、別の表と節にする
 */
export function buildBody(
  projects,
  now,
  workflowRefs = { latest: null, refs: [] },
  ciImageRefs = CI_IMAGE_REFS_EMPTY,
) {
  const workflowRefsFailed = Boolean(workflowRefs.error);
  const failedSources = projects.flatMap(({ dir, audit, outdated }) => {
    const sources = [];
    if (audit.error) sources.push('npm audit');
    if (outdated.error) sources.push('npm outdated');
    return sources.map((source) => `${source} (${projectLabel(dir)})`);
  });
  if (workflowRefsFailed) failedSources.push(`${WORKFLOWS_REPO} のタグの取得`);
  if (ciImageRefs.error) failedSources.push('CI の共通のイメージのタグ');

  const countCell = (value, failed) => (failed ? FAILED_CELL : String(value));

  const outdatedCell = (outdated) => {
    if (outdated.error) return FAILED_CELL;
    const count = outdated.count ?? 0;
    if (count === 0) return '0';
    return `${count} (うち major 更新 ${outdated.majorCount ?? 0})`;
  };

  const ciImageCell = () => {
    const base = ciImageRefs.error ? FAILED_CELL : String(ciImageRefs.stale.length);
    return ciImageRefs.invalid.length > 0 ? `${base} (ほか判定できない参照 ${ciImageRefs.invalid.length})` : base;
  };

  const row = (name, cell) => `| ${name} | ${projects.map(cell).join(' | ')} |`;
  // npm プロジェクトが無くても、参照の古さだけで Issue を立てることがあるので、そのときは表を省く
  const projectTable = projects.length === 0 ? '' : [
    `| 項目 | ${projects.map(({ dir }) => projectLabel(dir)).join(' | ')} |`,
    `|---|${projects.map(() => '---:').join('|')}|`,
    row('脆弱性 Critical', ({ audit }) => countCell(audit.critical ?? 0, audit.error)),
    row('脆弱性 High', ({ audit }) => countCell(audit.high ?? 0, audit.error)),
    row('脆弱性 Moderate', ({ audit }) => countCell(audit.moderate ?? 0, audit.error)),
    row('脆弱性 Low', ({ audit }) => countCell(audit.low ?? 0, audit.error)),
    row('更新可能パッケージ', ({ outdated }) => outdatedCell(outdated)),
  ].join('\n') + '\n\n';
  const refsTable = [
    '| 項目 | 件数 |',
    '|---|---:|',
    `| \`${WORKFLOWS_REPO}\` の古い参照 | ${countCell((workflowRefs.refs ?? []).length, workflowRefsFailed)} |`,
    `| CI の共通のイメージの古いタグ | ${ciImageCell()} |`,
  ].join('\n');

  // 中身のあるプロジェクトだけ、プロジェクトごとの見出しを付けて並べる
  const perProject = (heading, linesOf) => {
    const parts = projects
      .map(({ dir, audit, outdated }) => ({ dir, lines: linesOf(audit, outdated) }))
      .filter(({ lines }) => lines.length > 0)
      .map(({ dir, lines }) => `### ${projectLabel(dir)}\n\n${lines.join('\n')}\n`);
    if (parts.length === 0) return '';
    return `\n## ${heading}\n\n${parts.join('\n')}`;
  };

  const detectionSection = perProject('検出対象', (audit, outdated) => {
    const lines = [];
    if (audit.criticalPackages?.length) lines.push(`- **Critical**: ${packageList(audit.criticalPackages)}`);
    if (audit.highPackages?.length) lines.push(`- **High**: ${packageList(audit.highPackages)}`);
    if (outdated.majorPackages?.length) lines.push(`- **major 更新あり**: ${packageList(outdated.majorPackages)}`);
    return lines;
  });

  // 取得に失敗したときは件数を出せないので省き、対応方針の行で失敗を伝える
  const nagiyuSection = perProject('`@nagiyu/*` の更新', (_audit, outdated) => {
    if (outdated.error) return [];
    return (outdated.nagiyuPackages ?? []).map((pkg) => {
      const mark = pkg.breaking ? '壊れる更新' : '壊れない更新';
      return `- \`${pkg.name}\`: ${pkg.current} → ${pkg.latest} (${mark})`;
    });
  });

  // 取得に失敗したときは古いかを決められないので節を省き、対応方針の行で失敗を伝える
  const workflowRefsSection = () => {
    const refs = workflowRefs.refs ?? [];
    if (workflowRefsFailed || refs.length === 0) return '';
    const lines = refs.map((r) => {
      const mark = r.breaking ? '壊れる更新' : '壊れない更新';
      return `- \`${r.file}\`: \`${r.target}\` ${r.current} → ${workflowRefs.latest} (${mark})`;
    });
    return `\n## \`${WORKFLOWS_REPO}\` の参照の更新\n\n${lines.join('\n')}\n`;
  };

  // 取得に失敗したときは古いかを決められないので、古い参照は空になる。理由は、失敗を知らせる行に書く
  const ciImageSection = () => {
    const lines = [
      ...ciImageRefs.stale.map(
        (r) => `- ${codeSpan(r.file)}: ${codeSpan(`ci:${r.tag}`)} → v${r.latest}`,
      ),
      ...ciImageRefs.invalid.map(
        (r) => `- ${codeSpan(r.file)}: ${codeSpan(`ci:${r.text}`)} を判定できません (${r.reason})`,
      ),
      ...ciImageRefs.errors.map((reason) => `- 取得失敗: ${reason}`),
    ];
    return lines.length === 0 ? '' : `\n## CI の共通のイメージのタグの更新\n\n${lines.join('\n')}\n`;
  };

  // チェックが失敗しているのに「検出されていません」と出すと、取得失敗が健全な状態と区別できなくなる
  const policyLine = () => {
    const lines = [];
    if (failedSources.length > 0) {
      lines.push(
        `⚠️ 一部のチェックが実行に失敗しています (${failedSources.join(', ')})。件数は不完全です。CI ログを確認してください。`,
      );
    }
    if (projects.some(({ audit }) => (audit.critical ?? 0) > 0 || (audit.high ?? 0) > 0)) {
      lines.push('⚠️ Critical / High の脆弱性が検出されています。対応を推奨します。');
    } else if (failedSources.length === 0) {
      lines.push('✅ Critical / High の脆弱性は検出されていません。');
    }
    if (ciImageRefs.stale.length > 0) {
      lines.push(
        'CI の共通のイメージの古いタグは、節に書いた版に替えてください。替え方は、[npm パッケージの管理の規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/packages.md) の「イメージの新しい版が出たら、`@nagiyu/toolchain` の更新を待たずにタグを替える (Node のメジャーや Playwright を上げたイメージを除く)」の項に従ってください。',
      );
    }
    if (ciImageRefs.invalid.length > 0) {
      lines.push(
        'CI の共通のイメージの判定できない参照は、節に書いた理由に沿って参照を直すか、イメージの公開の結果を確かめてください。',
      );
    }
    return lines.join('\n');
  };

  const body = `${MARKER}
# 週次npm管理レポート

- 検出日時: ${jstParts(now).time}

## 検出サマリー

${projectTable}${refsTable}
${detectionSection}${nagiyuSection}${workflowRefsSection()}${ciImageSection()}
## 対応方針

${policyLine()}

上記は検出日時点のスナップショットです。**作業時は、各プロジェクトのディレクトリで以下を実行し、その時点の最新情報に基づいて進めてください。**

\`\`\`bash
npm audit
npm outdated
\`\`\`
`;
  return truncateBody(body);
}

/** 本文の上限に収まるよう、UTF-8 の文字の途中で切らずにバイト数で切り詰める */
export function truncateBody(body) {
  const bytes = Buffer.from(body, 'utf8');
  if (bytes.length <= MAX_BODY_BYTES) return body;
  let end = MAX_BODY_BYTES;
  // 文字の途中 (継続バイト) で切らないよう、文字の先頭まで戻る
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return `${bytes.subarray(0, end).toString('utf8')}\n\n(長いため、ここで切り詰めました。全体は \`npm audit\` と \`npm outdated\` で確かめてください)\n`;
}
