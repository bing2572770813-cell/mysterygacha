// 严格发版脚本：跑回归检查 → 校验干净的 main 分支 → 推送 origin main → 触发 GitHub Actions deploy。
// 用法：node tools/deploy.mjs [--dry-run]
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, hasFlag } from './lib/common.mjs';

export function defaultRunner(cmd, args, { cwd = ROOT, capture = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    shell: false,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  return {
    status: res.status,
    signal: res.signal ?? null,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    error: res.error ?? null,
  };
}

function formatCommand(cmd, args) {
  return [cmd, ...args].join(' ');
}

function failCode(res) {
  if (typeof res?.status === 'number' && res.status !== 0) return res.status;
  return 1;
}

function isSuccess(res) {
  return Boolean(res) && !res.error && res.status === 0;
}

function formatFailureDetail(res) {
  if (res?.error) return res.error.message || String(res.error);
  if (res?.signal) return `进程被信号终止：${res.signal}`;
  const stderr = String(res?.stderr || '').trim();
  if (stderr) return stderr;
  const stdout = String(res?.stdout || '').trim();
  if (stdout) return stdout;
  return `退出码 ${failCode(res)}`;
}

export function runDeploy({
  dryRun = false,
  runner = defaultRunner,
  cwd = ROOT,
  execPath = process.execPath,
  log = console.log,
  error = console.error,
} = {}) {
  // 1. 发版前回归检查（不经 shell 插值）
  const regArgs = ['tools/regression.mjs'];
  const regRes = runner(execPath, regArgs, { cwd, capture: false });
  if (!isSuccess(regRes)) {
    const code = failCode(regRes);
    error(`发版中止：回归检查未通过（${formatCommand(execPath, regArgs)}）：${formatFailureDetail(regRes)}`);
    return { ok: false, code, step: 'regression' };
  }

  // 2. 校验当前处于 main 分支
  const branchArgs = ['rev-parse', '--abbrev-ref', 'HEAD'];
  const branchRes = runner('git', branchArgs, { cwd, capture: true });
  if (!isSuccess(branchRes)) {
    const code = failCode(branchRes);
    error(`发版中止：无法获取当前 Git 分支（${formatCommand('git', branchArgs)}）：${formatFailureDetail(branchRes)}`);
    return { ok: false, code, step: 'branch' };
  }
  const branch = String(branchRes.stdout || '').trim();
  if (branch !== 'main') {
    error(`发版中止：当前分支为 "${branch || '(unknown)'}"，仅允许在干净的 main 分支执行发版。`);
    return { ok: false, code: 1, step: 'branch' };
  }

  // 3. 校验工作区完全干净（不自动 git add / commit）
  const statusArgs = ['status', '--porcelain'];
  const statusRes = runner('git', statusArgs, { cwd, capture: true });
  if (!isSuccess(statusRes)) {
    const code = failCode(statusRes);
    error(
      `发版中止：无法检查 Git 工作区状态（${formatCommand('git', statusArgs)}）：${formatFailureDetail(statusRes)}`
    );
    return { ok: false, code, step: 'status' };
  }
  const dirtyLines = String(statusRes.stdout || '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (dirtyLines.length > 0) {
    error('发版中止：工作区存在未提交或未跟踪的改动（本脚本不会自动暂存或提交，请先显式提交或清理）：');
    for (const line of dirtyLines) {
      error(`  ${line}`);
    }
    return { ok: false, code: 1, step: 'status' };
  }

  if (dryRun) {
    log('dry-run 通过：回归检查与干净 main 分支校验均已通过，已跳过 git push 与 gh workflow run。');
    return { ok: true, code: 0, dryRun: true };
  }

  // 4. 推送 main 分支
  const pushArgs = ['push', 'origin', 'main'];
  const pushRes = runner('git', pushArgs, { cwd, capture: false });
  if (!isSuccess(pushRes)) {
    const code = failCode(pushRes);
    error(`发版中止：推送失败（${formatCommand('git', pushArgs)}）：${formatFailureDetail(pushRes)}`);
    return { ok: false, code, step: 'push' };
  }

  // 5. 触发 GitHub Actions deploy 工作流
  const workflowArgs = ['workflow', 'run', 'deploy', '--ref', 'main'];
  const workflowRes = runner('gh', workflowArgs, { cwd, capture: false });
  if (!isSuccess(workflowRes)) {
    const code = failCode(workflowRes);
    error(
      `发版中止：触发 GitHub Actions 失败（${formatCommand('gh', workflowArgs)}）：${formatFailureDetail(workflowRes)}`
    );
    return { ok: false, code, step: 'workflow' };
  }

  log('发版已触发：main 已推送并已派发 deploy 工作流。');
  return { ok: true, code: 0, dryRun: false };
}

const isMain = Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const result = runDeploy({ dryRun: hasFlag('--dry-run') });
  process.exit(result.code);
}
