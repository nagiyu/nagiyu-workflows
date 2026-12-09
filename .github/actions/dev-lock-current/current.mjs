// dev-lock-current の中身。dev に載っているブランチとコミットを、`{リポジトリ名}/current` に書く

export function currentKey(repository) {
  return `${repository}/current`;
}

export function currentBody({ branch, commit }) {
  return `${JSON.stringify({ branch, commit }, null, 2)}\n`;
}
