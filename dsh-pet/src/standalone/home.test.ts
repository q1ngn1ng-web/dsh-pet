/**
 * 独立模式 home 选择的单测（选择是纯函数，初始化才碰磁盘）。
 *
 * 为什么值得单独钉：home 选错的表现是「配置改了没生效」或「DSH 里一关，独立模式也没了」，
 * 都是要跑起来才看得见的症状；而这两件事完全可以在这里用临时目录钉死。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { LOCAL_HOME_DIR_NAME, chooseHome, describeHomeSource, prepareHome } from './home.ts';

describe('chooseHome —— 数据目录的优先级', () => {
  const cwd = join('C:', 'work', 'dsh-pet');
  const defaultHome = join('C:', 'Users', 'me', '.dsh');

  test('--home 最优先，相对路径按当前目录解析', () => {
    const choice = chooseHome({ flag: 'pet-data', local: true, cwd, localExists: true, defaultHome });
    assert.equal(choice.home, join(cwd, 'pet-data'));
    assert.equal(choice.source, 'flag');
  });

  test('--home 的绝对路径原样使用', () => {
    const absolute = join('D:', 'pet-data');
    const choice = chooseHome({ flag: absolute, local: false, cwd, localExists: false, defaultHome });
    assert.equal(choice.home, absolute);
    assert.equal(choice.source, 'flag');
  });

  test('本地 home 一旦存在就自动优先，不必每次带 --local', () => {
    const choice = chooseHome({ local: false, cwd, localExists: true, defaultHome });
    assert.equal(choice.home, join(cwd, LOCAL_HOME_DIR_NAME));
    assert.equal(choice.source, 'local');
  });

  test('既没参数也没有本地目录 → 共享 home', () => {
    const choice = chooseHome({ local: false, cwd, localExists: false, defaultHome });
    assert.equal(choice.home, defaultHome);
    assert.equal(choice.source, 'default');
  });

  test('横幅文案区分三种来源', () => {
    assert.match(describeHomeSource('flag'), /--home/);
    assert.match(describeHomeSource('local'), /当前目录/);
    assert.match(describeHomeSource('default'), /共享/);
  });
});

describe('prepareHome —— 首次 --local 的初始化', () => {
  test('新建本地 home，并把共享配置复制一份（之后两边互不影响）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-pet-home-'));
    try {
      const sharedUserFile = join(dir, 'shared', 'dsh-pet', 'main-config.jsonc');
      mkdirSync(join(dir, 'shared', 'dsh-pet'), { recursive: true });
      writeFileSync(sharedUserFile, '{ "pets": [] }');
      const cwd = join(dir, 'project');
      mkdirSync(cwd);

      const prepared = prepareHome({ options: { local: true }, cwd, defaultHome: join(dir, 'shared'), sharedUserFile });

      assert.equal(prepared.source, 'local');
      assert.equal(prepared.created, true);
      assert.equal(prepared.copiedFrom, sharedUserFile);
      assert.equal(
        readFileSync(join(cwd, LOCAL_HOME_DIR_NAME, 'dsh-pet', 'main-config.jsonc'), 'utf8'),
        '{ "pets": [] }',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('本地配置已存在：不覆盖，也不再报告复制', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-pet-home-'));
    try {
      const cwd = join(dir, 'project');
      mkdirSync(join(cwd, LOCAL_HOME_DIR_NAME, 'dsh-pet'), { recursive: true });
      const localFile = join(cwd, LOCAL_HOME_DIR_NAME, 'dsh-pet', 'main-config.jsonc');
      writeFileSync(localFile, '{ "pets": [{ "id": "main" }] }');
      const sharedUserFile = join(dir, 'shared.jsonc');
      writeFileSync(sharedUserFile, '{ "pets": [] }');

      const prepared = prepareHome({ options: { local: true }, cwd, defaultHome: dir, sharedUserFile });

      assert.equal(prepared.created, false);
      assert.equal(prepared.copiedFrom, undefined);
      assert.match(readFileSync(localFile, 'utf8'), /"main"/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('没有共享配置时也能建出本地 home（首次安装的路径）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-pet-home-'));
    try {
      const cwd = join(dir, 'project');
      mkdirSync(cwd);
      const prepared = prepareHome({ options: { local: true }, cwd, defaultHome: join(dir, 'shared') });
      assert.equal(prepared.created, true);
      assert.equal(prepared.copiedFrom, undefined);
      assert.equal(existsSync(prepared.home), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('不选本地时绝不建目录（不污染当前工作目录）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-pet-home-'));
    try {
      const cwd = join(dir, 'project');
      mkdirSync(cwd);
      const prepared = prepareHome({ options: { local: false }, cwd, defaultHome: join(dir, 'shared') });
      assert.equal(prepared.source, 'default');
      assert.equal(existsSync(join(cwd, LOCAL_HOME_DIR_NAME)), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
