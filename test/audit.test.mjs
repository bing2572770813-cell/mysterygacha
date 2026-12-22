import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AUDIT_SCRIPT = join(ROOT, 'tools', 'audit.mjs');

function makeCard(overrides = {}) {
  return {
    id: 'test-card-1',
    name_cn: '测试符号甲',
    system: '测试体系',
    element: '火',
    planet: '太阳',
    metal: '金',
    color: '红',
    number: '1',
    direction: '东',
    meaning: '这是一段足够长的测试释义文案，满足内容审计最小字数要求。',
    flavor: '足够长的台词文案。',
    source: '测试典籍文献',
    rarity: 'SSR',
    ...overrides,
  };
}

function runAuditWithData(data, extraArgs = []) {
  const dir = mkdtempSync(join(tmpdir(), 'mystica-audit-test-'));
  try {
    mkdirSync(join(dir, 'tools'), { recursive: true });
    mkdirSync(join(dir, 'data'), { recursive: true });
    const auditCopy = join(dir, 'tools', 'audit.mjs');
    copyFileSync(AUDIT_SCRIPT, auditCopy);
    writeFileSync(join(dir, 'data', 'cards.json'), JSON.stringify(data));

    const res = spawnSync(process.execPath, [auditCopy, ...extraArgs], {
      cwd: dir,
      encoding: 'utf8',
    });

    let jsonOut = null;
    const jsonIdx = extraArgs.indexOf('--json');
    if (jsonIdx !== -1) {
      const jsonPath = extraArgs[jsonIdx + 1] || join(dir, 'data', 'audit.json');
      if (existsSync(jsonPath)) {
        jsonOut = JSON.parse(readFileSync(jsonPath, 'utf8'));
      }
    }

    return { status: res.status, stdout: res.stdout, stderr: res.stderr, jsonOut };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('内容审计：真实卡池仅有 info 提示时返回退出码 0', () => {
  const res = spawnSync(process.execPath, [AUDIT_SCRIPT], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(res.status, 0, `期望退出码 0，实际 ${res.status}：\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /审计 \d+ 张：error 0 \/ warn 0 \/ info \d+/);
});

test('内容审计：仅有 info 发现时返回退出码 0', () => {
  const res = runAuditWithData({
    cards: [
      makeCard({
        id: 'info-only-1',
        element: '—',
        planet: '—',
        metal: '—',
        color: '—',
        number: '—',
        direction: '—',
      }),
    ],
    sets: [{ id: 'set-1', name: '测试套装', cards: ['info-only-1'] }],
  });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /审计 1 张：error 0 \/ warn 0 \/ info [1-9]\d*/);
});

test('内容审计：存在 error 时返回退出码 1', () => {
  const res = runAuditWithData({
    cards: [makeCard({ id: 'err-1', source: '' })],
    sets: [{ id: 'set-1', name: '测试套装', cards: ['err-1'] }],
  });
  assert.equal(res.status, 1);
  assert.match(res.stdout, /审计 1 张：error 1 \/ warn 0 \/ info \d+/);
  assert.match(res.stdout, /\[error\] err-1: 出处缺失/);
});

test('内容审计：存在 warn 时返回退出码 1', () => {
  const res = runAuditWithData({
    cards: [makeCard({ id: 'warn-1', meaning: '太短了' })],
    sets: [{ id: 'set-1', name: '测试套装', cards: ['warn-1'] }],
  });
  assert.equal(res.status, 1);
  assert.match(res.stdout, /审计 1 张：error 0 \/ warn 1 \/ info \d+/);
  assert.match(res.stdout, /\[warn\] warn-1: 释义过短/);
});

test('内容审计：--json 在失败退出码 1 时仍写入报告文件', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mystica-audit-json-'));
  const reportPath = join(dir, 'report.json');
  try {
    const res = runAuditWithData(
      {
        cards: [
          makeCard({ id: 'both-1', source: '', meaning: '太短了' }),
        ],
        sets: [{ id: 'set-1', name: '测试套装', cards: ['both-1'] }],
      },
      ['--json', reportPath],
    );
    assert.equal(res.status, 1);
    assert.match(res.stdout, /审计 1 张：error 1 \/ warn 1 \/ info \d+/);
    assert.match(res.stdout, /写入 /);
    assert.ok(res.jsonOut, '失败时应已写入 JSON 报告');
    assert.equal(res.jsonOut.total, 1);
    assert.ok(res.jsonOut.findings.some(f => f.level === 'error' && f.id === 'both-1'));
    assert.ok(res.jsonOut.findings.some(f => f.level === 'warn' && f.id === 'both-1'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
