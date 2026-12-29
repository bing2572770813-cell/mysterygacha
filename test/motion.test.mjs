// js/ui/motion.js 弱化动效偏好检测单元测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Motion = require('../js/ui/motion.js');

test('Motion.prefersReducedMotion：SSR/Node 安全、异常隔离与多源检测', () => {
  assert.deepEqual(Object.keys(Motion).sort(), ['QUERY', 'prefersReducedMotion']);
  assert.equal(Motion.QUERY, '(prefers-reduced-motion: reduce)');

  // 纯 Node 环境（无 window / document / matchMedia）不抛错且返回 false
  assert.equal(Motion.prefersReducedMotion(), false);
  assert.equal(Motion.prefersReducedMotion(null), false);
  assert.equal(Motion.prefersReducedMotion(123), false);
  assert.equal(Motion.prefersReducedMotion({ root: null, document: null }), false);

  // 抛错的 matchMedia / classList / getter 均安全降级为 false
  const throwingRoot = {
    get matchMedia() {
      throw new Error('blocked');
    },
  };
  const throwingDoc = {
    get body() {
      throw new Error('no body');
    },
    documentElement: {
      classList: {
        contains() {
          throw new Error('broken classList');
        },
      },
    },
  };
  assert.equal(Motion.prefersReducedMotion({ root: throwingRoot, document: throwingDoc }), false);

  // matchMedia 返回 null 或非对象时不抛错
  assert.equal(Motion.prefersReducedMotion({ root: { matchMedia: () => null }, document: null }), false);

  // 正确识别系统偏好、body.reduce-motion、documentElement.reduce-motion 与 dataset.reduceMotion
  assert.equal(Motion.prefersReducedMotion({ mql: { matches: true }, document: null }), true);
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia: () => ({ matches: false }) },
    document: { body: { classList: { contains: k => k === 'reduce-motion' } } },
  }), true);
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia: () => ({ matches: false }) },
    document: { documentElement: { dataset: { reduceMotion: 'true' } } },
  }), true);
});
