// 週次の npm チェックの Issue に付けるマイルストーン (次のパッチ版) を選ぶ。
// 版を持つリポジトリには、今の版 (master の版) から決まる並び (次のメジャー版、次のマイナー版、次のパッチ版) のマイルストーンが置いてある。
// 版をどのファイルに持つかはリポジトリごとに違う (複数のパッケージの version で持つものもある) ため、
// master の版を読まずに、その並びの中のパッチ版を選ぶ。並びの中で、パッチの数字が 0 でないのは次のパッチ版だけである
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** マイルストーンの名前 vX.Y.Z の [major, minor, patch]。その形でなければ null */
function parseVersion(title) {
  const m = /^v([0-9]+)\.([0-9]+)\.([0-9]+)$/.exec(title);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/**
 * 開いているマイルストーン ({ number, title } の配列) から、次のパッチ版のマイルストーンの番号を選ぶ。無ければ null。
 * - 版の形 (vX.Y.Z) でないもの (`Backlogs` など) と、パッチの数字が 0 のもの (次のメジャー版・マイナー版) は対象にしない
 * - 出した版より小さいパッチ版のマイルストーンは、Issue が付いていると消されずに残るので、版がいちばん大きいものを選ぶ
 */
export function pickPatchMilestone(milestones) {
  const patches = milestones
    .map(({ number, title }) => ({ number, parts: parseVersion(String(title ?? '')) }))
    .filter(({ parts }) => parts !== null && parts[2] !== 0)
    .sort((a, b) => compareVersions(b.parts, a.parts));
  return patches.length === 0 ? null : patches[0].number;
}

/** JSON Lines (1 行に { number, title } を 1 つ) を読む */
export function parseMilestoneLines(raw) {
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

// create-issue.sh から、標準入力に JSON Lines を渡して呼ぶ。選んだ番号を出力し、無ければ何も出力しない
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const number = pickPatchMilestone(parseMilestoneLines(readFileSync(0, 'utf8')));
  if (number !== null) console.log(number);
}
