// dev-lock-pr の入口。デプロイの対象の PR を引き、GITHUB_OUTPUT と step summary に書く
import { appendFileSync } from 'node:fs';
import { findPull } from './find-pr.mjs';

const api = process.env.GITHUB_API_URL || 'https://api.github.com';
const repo = process.env.GITHUB_REPOSITORY;

async function request(path) {
  const res = await fetch(`${api}/repos/${repo}/${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${process.env.DEV_LOCK_PR_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) throw new Error(`GitHub API ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

try {
  const result = await findPull({
    request,
    eventName: process.env.GITHUB_EVENT_NAME,
    sha: process.env.GITHUB_SHA,
    branch: process.env.GITHUB_REF_NAME,
    prNumber: process.env.DEV_LOCK_PR_NUMBER,
  });
  const message = result.found
    ? `PR #${result.number} (${result.headRef}) をデプロイの対象にします。`
    : `${process.env.GITHUB_SHA} をマージコミットに持つ PR がありません。デプロイせずに終わります。`;
  console.log(message);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `found=${result.found}\npr-number=${result.number}\nhead-ref=${result.headRef}\n`,
    );
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
} catch (error) {
  console.error(`::error::${error.message}`);
  process.exit(1);
}
