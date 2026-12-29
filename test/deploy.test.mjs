// 严格发版脚本单测：验证回归拦截、干净 main 分支校验、dry-run 与失败短路行为。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runDeploy } from '../tools/deploy.mjs';
import { fromRoot } from '../tools/lib/common.mjs';

function createMockRunner(handlers) {
  const calls = [];
  const runner = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const key = [cmd, ...args].join(' ');
    const handler = handlers[key];
    if (!handler) {
      throw new Error(`未预期的命令调用：${key}`);
    }
    return typeof handler === 'function' ? handler(cmd, args, opts) : handler;
  };
  return { calls, runner };
}

test('回归检查失败时立即非零退出，不执行 git / push / gh', () => {
  const execPath = '/usr/bin/node';
  const errors = [];
  const { calls, runner } = createMockRunner({
    [`${execPath} tools/regression.mjs`]: { status: 1, stdout: '', stderr: '', error: null },
  });

  const res = runDeploy({
    execPath,
    runner,
    log: () => {},
    error: (msg) => errors.push(msg),
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 1);
  assert.equal(res.step, 'regression');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['tools/regression.mjs']);
  assert.ok(errors.some((m) => m.includes('tools/regression.mjs')));
});

test('非 main 分支时中止发版，不暂存、不推送、不触发工作流', () => {
  const execPath = '/usr/bin/node';
  const errors = [];
  const { calls, runner } = createMockRunner({
    [`${execPath} tools/regression.mjs`]: { status: 0, stdout: '', stderr: '', error: null },
    'git rev-parse --abbrev-ref HEAD': { status: 0, stdout: 'feature/test-branch\n', stderr: '', error: null },
  });

  const res = runDeploy({
    execPath,
    runner,
    log: () => {},
    error: (msg) => errors.push(msg),
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 1);
  assert.equal(res.step, 'branch');
  assert.deepEqual(
    calls.map((c) => [c.cmd, ...c.args]),
    [
      [execPath, 'tools/regression.mjs'],
      ['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
    ]
  );
  assert.ok(errors.some((m) => m.includes('feature/test-branch') && m.includes('main')));
});

test('工作区存在未提交或未跟踪文件时中止发版且不自动暂存', () => {
  const execPath = '/usr/bin/node';
  const errors = [];
  const { calls, runner } = createMockRunner({
    [`${execPath} tools/regression.mjs`]: { status: 0, stdout: '', stderr: '', error: null },
    'git rev-parse --abbrev-ref HEAD': { status: 0, stdout: 'main\n', stderr: '', error: null },
    'git status --porcelain': {
      status: 0,
      stdout: ' M package.json\n?? notes.txt\n',
      stderr: '',
      error: null,
    },
  });

  const res = runDeploy({
    execPath,
    runner,
    log: () => {},
    error: (msg) => errors.push(msg),
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 1);
  assert.equal(res.step, 'status');
  assert.deepEqual(
    calls.map((c) => [c.cmd, ...c.args]),
    [
      [execPath, 'tools/regression.mjs'],
      ['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
      ['git', 'status', '--porcelain'],
    ]
  );
  assert.ok(errors.some((m) => m.includes('notes.txt')));
  assert.ok(errors.some((m) => m.includes('package.json')));
});

test('--dry-run 在干净 main 分支仅运行回归与 Git 校验，不推送也不触发工作流', () => {
  const execPath = '/usr/bin/node';
  const logs = [];
  const { calls, runner } = createMockRunner({
    [`${execPath} tools/regression.mjs`]: { status: 0, stdout: '', stderr: '', error: null },
    'git rev-parse --abbrev-ref HEAD': { status: 0, stdout: 'main\n', stderr: '', error: null },
    'git status --porcelain': { status: 0, stdout: '', stderr: '', error: null },
  });

  const res = runDeploy({
    dryRun: true,
    execPath,
    runner,
    log: (msg) => logs.push(msg),
    error: () => {},
  });

  assert.equal(res.ok, true);
  assert.equal(res.code, 0);
  assert.equal(res.dryRun, true);
  assert.deepEqual(
    calls.map((c) => [c.cmd, ...c.args]),
    [
      [execPath, 'tools/regression.mjs'],
      ['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
      ['git', 'status', '--porcelain'],
    ]
  );
  assert.ok(logs.some((m) => m.includes('dry-run')));
});

test('干净 main 分支按顺序执行回归、分支校验、状态校验、推送与工作流派发', () => {
  const execPath = '/usr/bin/node';
  const logs = [];
  const { calls, runner } = createMockRunner({
    [`${execPath} tools/regression.mjs`]: { status: 0, stdout: '', stderr: '', error: null },
    'git rev-parse --abbrev-ref HEAD': { status: 0, stdout: 'main\n', stderr: '', error: null },
    'git status --porcelain': { status: 0, stdout: '', stderr: '', error: null },
    'git push origin main': { status: 0, stdout: '', stderr: '', error: null },
    'gh workflow run deploy --ref main': { status: 0, stdout: '', stderr: '', error: null },
  });

  const res = runDeploy({
    execPath,
    runner,
    log: (msg) => logs.push(msg),
    error: () => {},
  });

  assert.equal(res.ok, true);
  assert.equal(res.code, 0);
  assert.deepEqual(
    calls.map((c) => [c.cmd, ...c.args]),
    [
      [execPath, 'tools/regression.mjs'],
      ['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
      ['git', 'status', '--porcelain'],
      ['git', 'push', 'origin', 'main'],
      ['gh', 'workflow', 'run', 'deploy', '--ref', 'main'],
    ]
  );
  assert.ok(logs.length > 0);
});

test('git push 失败时立即非零退出，不触发 gh workflow run', () => {
  const execPath = '/usr/bin/node';
  const errors = [];
  const { calls, runner } = createMockRunner({
    [`${execPath} tools/regression.mjs`]: { status: 0, stdout: '', stderr: '', error: null },
    'git rev-parse --abbrev-ref HEAD': { status: 0, stdout: 'main\n', stderr: '', error: null },
    'git status --porcelain': { status: 0, stdout: '', stderr: '', error: null },
    'git push origin main': { status: 128, stdout: '', stderr: 'fatal: could not push', error: null },
  });

  const res = runDeploy({
    execPath,
    runner,
    log: () => {},
    error: (msg) => errors.push(msg),
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 128);
  assert.equal(res.step, 'push');
  assert.equal(calls.length, 4);
  assert.ok(errors.some((m) => m.includes('git push origin main')));
});

test('gh 缺失或未鉴权时在推送后报告失败命令并非零退出', () => {
  const execPath = '/usr/bin/node';
  for (const ghResult of [
    {
      status: null,
      stdout: '',
      stderr: '',
      error: Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' }),
    },
    { status: 1, stdout: '', stderr: 'gh: not logged in', error: null },
  ]) {
    const errors = [];
    const { calls, runner } = createMockRunner({
      [`${execPath} tools/regression.mjs`]: { status: 0, stdout: '', stderr: '', error: null },
      'git rev-parse --abbrev-ref HEAD': { status: 0, stdout: 'main\n', stderr: '', error: null },
      'git status --porcelain': { status: 0, stdout: '', stderr: '', error: null },
      'git push origin main': { status: 0, stdout: '', stderr: '', error: null },
      'gh workflow run deploy --ref main': ghResult,
    });

    const res = runDeploy({
      execPath,
      runner,
      log: () => {},
      error: (msg) => errors.push(msg),
    });

    assert.equal(res.ok, false);
    assert.notEqual(res.code, 0);
    assert.equal(res.step, 'workflow');
    assert.equal(calls.length, 5);
    assert.ok(errors.some((m) => m.includes('gh workflow run deploy --ref main')));
  }
});

test('package.json 使用 node tools/deploy.mjs 且将 deploy 单测接入 test 脚本', () => {
  const pkg = JSON.parse(readFileSync(fromRoot('package.json'), 'utf8'));
  assert.equal(pkg.scripts.deploy, 'node tools/deploy.mjs');
  assert.ok(pkg.scripts.test.includes('test/deploy.test.mjs'));
});
