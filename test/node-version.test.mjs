import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import {
  checkFile,
  checkRepo,
  formatError,
  kindOf,
  parseBaseMajor,
  scanDockerfile,
  scanSource,
} from '../.github/actions/node-version/check-node-version.mjs';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** { 相対パス: 中身 } からリポジトリに見立てた一時ディレクトリを作り、ファイルの一覧も返す */
function makeRepo(files) {
  const root = mkdtempSync(join(tmpdir(), 'node-version-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  const paths = Object.keys(files);
  const listFiles = (dir) =>
    dir === '.' ? paths : paths.filter((p) => p.startsWith(`${dir.replace(/\/$/, '')}/`));
  return { root, listFiles };
}

describe('parseBaseMajor', () => {
  test('メジャーを読む', () => {
    assert.equal(parseBaseMajor('26\n'), '26');
    assert.equal(parseBaseMajor('v26.13.0'), '26');
  });

  test('読めなければ null', () => {
    assert.equal(parseBaseMajor('lts/*'), null);
  });
});

describe('scanDockerfile', () => {
  test('各種イメージのタグからメジャーを読む', () => {
    const content = [
      'FROM node:26-alpine AS base',
      'FROM public.ecr.aws/lambda/nodejs:26 AS lambda',
      'FROM mcr.microsoft.com/devcontainers/javascript-node:26-bookworm',
    ].join('\n');
    const { found, unknown } = scanDockerfile(content);
    assert.deepEqual(found.map((f) => f.major), ['26', '26', '26']);
    assert.equal(unknown.length, 0);
  });

  test('前のステージを指す FROM は対象外', () => {
    const { found, unknown } = scanDockerfile('FROM node:26-slim AS base\nFROM base AS builder\nFROM builder');
    assert.equal(found.length, 1);
    assert.equal(unknown.length, 0);
  });

  test('版を読めない外部イメージの FROM は読めない箇所になる', () => {
    const { unknown } = scanDockerfile('FROM ubuntu:22.04\n');
    assert.equal(unknown.length, 1);
    assert.equal(unknown[0].line, 1);
  });

  test('タグが変数の Node イメージは読めない箇所になる', () => {
    const { unknown } = scanDockerfile('FROM node:${VER}\n');
    assert.equal(unknown.length, 1);
  });

  test('ARG NODE_VERSION があれば Node を持たない FROM は通し、ARG を読む', () => {
    const { found, unknown } = scanDockerfile('FROM mcr.microsoft.com/playwright:v1.60.0-jammy AS base\nARG NODE_VERSION=26.13.0\n');
    assert.deepEqual(found.map((f) => [f.line, f.major]), [[2, '26']]);
    assert.equal(unknown.length, 0);
  });
});

describe('scanSource', () => {
  test('Runtime.NODEJS_XX_X からメジャーを読む', () => {
    const { found, unknown } = scanSource('a\nconst r = lambda.Runtime.NODEJS_22_X;\n');
    assert.deepEqual(found.map((f) => [f.line, f.major, f.label]), [[2, '22', 'Runtime.NODEJS_22_X']]);
    assert.equal(unknown.length, 0);
  });

  test('文字列の nodejsXX.x からメジャーを読む', () => {
    const { found } = scanSource(`runtime: 'nodejs26.x', b: "nodejs24.x", c: \`nodejs20.x\``);
    assert.deepEqual(found.map((f) => f.major), ['26', '24', '20']);
  });

  test('メジャー版を書かない指定は読めない箇所になる', () => {
    const { found, unknown } = scanSource('lambda.Runtime.NODEJS_LATEST');
    assert.equal(found.length, 0);
    assert.deepEqual(unknown.map((u) => u.label), ['Runtime.NODEJS_LATEST']);
  });

  test('ほかのランタイムは対象外', () => {
    const { found, unknown } = scanSource('lambda.Runtime.PYTHON_3_13; "python3.13"; "nodejs"');
    assert.equal(found.length + unknown.length, 0);
  });
});

describe('kindOf', () => {
  test('Dockerfile と CDK のコードを見分ける', () => {
    assert.equal(kindOf('Dockerfile'), 'dockerfile');
    assert.equal(kindOf('services/web/Dockerfile'), 'dockerfile');
    assert.equal(kindOf('infra/lib/stack.ts'), 'source');
    assert.equal(kindOf('infra/bin/app.mjs'), 'source');
    assert.equal(kindOf('infra/lib/stack.d.ts'), null);
    assert.equal(kindOf('Dockerfile.dev'), null);
    assert.equal(kindOf('README.md'), null);
  });
});

describe('checkFile', () => {
  test('メジャーが違えば行番号つきで落ちる', () => {
    const { count, errors } = checkFile('a/Dockerfile', '# c\nFROM node:24-alpine AS base\n', 'dockerfile', '.node-version', '26');
    assert.equal(count, 1);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].line, 2);
    assert.match(errors[0].message, /24/);
  });

  test('Lambda のランタイムのメジャーが違えば落ちる', () => {
    const { errors } = checkFile('infra/edge.ts', 'Runtime.NODEJS_22_X', 'source', '.node-version', '26');
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /Runtime\.NODEJS_22_X/);
  });
});

describe('checkRepo', () => {
  test('そろっていれば通る', () => {
    const { root, listFiles } = makeRepo({
      '.node-version': '26\n',
      Dockerfile: 'FROM node:26-alpine\n',
      'infra/lib/stack.ts': 'lambda.Runtime.NODEJS_26_X',
      'README.md': 'Runtime.NODEJS_22_X',
    });
    const result = checkRepo({ root, nodeVersionFile: '.node-version', directory: '.', listFiles });
    assert.equal(result.ok, true);
    assert.match(result.summary, /2 件/);
  });

  test('Dockerfile が無くても Lambda のランタイムがあれば検査する', () => {
    const { root, listFiles } = makeRepo({
      '.node-version': '26\n',
      'lib/edge.ts': 'lambda.Runtime.NODEJS_22_X',
    });
    const result = checkRepo({ root, nodeVersionFile: '.node-version', directory: '.', listFiles });
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].path, 'lib/edge.ts');
  });

  test('検査の対象が無ければ落ちる', () => {
    const { root, listFiles } = makeRepo({ '.node-version': '26\n', 'src/a.ts': 'export {}' });
    const result = checkRepo({ root, nodeVersionFile: '.node-version', directory: '.', listFiles });
    assert.equal(result.ok, false);
  });

  test('基準のファイルが無い、または読めなければ落ちる', () => {
    const { root, listFiles } = makeRepo({ '.nvmrc': 'lts/*\n', Dockerfile: 'FROM node:26\n' });
    assert.equal(checkRepo({ root, nodeVersionFile: '.node-version', directory: '.', listFiles }).ok, false);
    const unreadable = checkRepo({ root, nodeVersionFile: '.nvmrc', directory: '.', listFiles });
    assert.equal(unreadable.ok, false);
    assert.equal(unreadable.errors[0].path, '.nvmrc');
  });

  test('ルートの外を指すパスは落ちる', () => {
    const { root, listFiles } = makeRepo({ '.node-version': '26\n', Dockerfile: 'FROM node:26\n' });
    assert.equal(checkRepo({ root, nodeVersionFile: '../.node-version', directory: '.', listFiles }).ok, false);
    assert.equal(checkRepo({ root, nodeVersionFile: '.node-version', directory: '..', listFiles }).ok, false);
    assert.equal(checkRepo({ root, nodeVersionFile: '.node-version', directory: 'missing', listFiles }).ok, false);
  });

  test('directory の配下だけを見る', () => {
    const { root, listFiles } = makeRepo({
      '.node-version': '26\n',
      'a/Dockerfile': 'FROM node:26\n',
      'b/Dockerfile': 'FROM node:24\n',
    });
    assert.equal(checkRepo({ root, nodeVersionFile: '.node-version', directory: 'a', listFiles }).ok, true);
  });
});

describe('formatError', () => {
  test('ファイルと行があれば注釈に付ける', () => {
    assert.equal(formatError({ path: 'a', line: 2, message: 'm' }), '::error file=a,line=2::m');
    assert.equal(formatError({ path: 'a', message: 'm' }), '::error file=a::m');
    assert.equal(formatError({ message: 'm' }), '::error::m');
  });
});
