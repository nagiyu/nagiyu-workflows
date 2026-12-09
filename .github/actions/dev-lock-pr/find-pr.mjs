// dev-lock-pr の判定。push の先頭コミットをマージコミットに持つ PR を、PR の一覧から選ぶ

// merge_commit_sha は、マージの方式によらず、マージで base に載ったコミットを指す。
// merge ではマージコミット、squash ではまとめたコミット、rebase では載せ直した最後のコミットになる
export function selectMergedPull(pulls, sha) {
  return pulls.find((p) => p.merged_at && p.merge_commit_sha === sha) ?? null;
}

// GitHub の API を呼ぶ。request は (path) => Promise<JSON>
export async function findPull({ request, eventName, sha, branch, prNumber }) {
  if (prNumber) {
    if (!/^[1-9][0-9]*$/.test(prNumber)) throw new Error(`pr-number が PR の番号ではありません: ${prNumber}`);
    const pull = await request(`pulls/${prNumber}`);
    return { found: true, number: pull.number, headRef: pull.head.ref };
  }
  if (eventName !== 'push') {
    throw new Error(`push 以外のきっかけ (${eventName}) では、pr-number を渡してください`);
  }
  // マージした直後の PR は、更新がいちばん新しいので、先頭の 1 ページに入る
  const query = new URLSearchParams({ state: 'closed', base: branch, sort: 'updated', direction: 'desc', per_page: '100' });
  const pull = selectMergedPull(await request(`pulls?${query}`), sha);
  if (!pull) return { found: false, number: '', headRef: '' };
  return { found: true, number: pull.number, headRef: pull.head.ref };
}
