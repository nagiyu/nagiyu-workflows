// CI の共通のイメージのタグの一覧を GHCR から取り、1 行の JSON を標準出力に書く。collect.sh が結果のファイルへ書き出す。
// 成功は {"tags":[...]}、失敗は {"error":"<理由>"}。どちらも exit 0 にして、判定と本文の側 (main.mjs) で取得失敗として知らせる
import { ERROR_MESSAGES, fetchCiImageTags } from './ci-image.mjs';

try {
  console.log(JSON.stringify({ tags: await fetchCiImageTags() }));
} catch (error) {
  console.log(JSON.stringify({ error: ERROR_MESSAGES.TAGS_FETCH_FAILED(error?.message ?? String(error)) }));
}
