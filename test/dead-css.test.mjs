import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// tools/dead-css.mjs 单元测试：覆盖未用选择器、未用 :root 自定义属性、注释剥离、可达 JS 遍历与动态前缀白名单。
import { test } from 'node:test';
import { DYNAMIC, auditDeadCss, stripHtmlComments, stripJsComments } from '../tools/dead-css.mjs';
import { fromRoot } from '../tools/lib/common.mjs';

function withTempFixture(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'dead-css-test-'));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const full = join(dir, relPath);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf8');
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(root) {
  return spawnSync(process.execPath, [fromRoot('tools/dead-css.mjs'), '--root', root], {
    encoding: 'utf8',
  });
}

test('仓库当前状态：仅放行 r-/tier-、排除不可达 JS、零未用选择器与零未用 :root 自定义属性', () => {
  assert.deepEqual(DYNAMIC, ['r-', 'tier-']);

  const res = auditDeadCss();
  assert.deepEqual(res.deadSelectors, []);
  assert.deepEqual(res.deadCustomProps, []);
  assert.ok(res.selectorCount > 200, '应扫描到完整样式表选择器');
  assert.ok(res.customPropCount >= 30, '应扫描到 :root 自定义属性');
  assert.ok(!res.reachableJs.includes('js/core/synth.js'), '不可达模块 js/core/synth.js 不应纳入扫描');
  assert.ok(!res.reachableJs.includes('js/core/prng.js'), '不可达模块 js/core/prng.js 不应纳入扫描');
  assert.ok(res.reachableJs.includes('js/game.js'), '入口模块 js/game.js 应可达');
  assert.ok(res.reachableJs.includes('js/ui/astrolabe.js'), '动态导入模块 js/ui/astrolabe.js 应可达');

  const cli = spawnSync(process.execPath, [fromRoot('tools/dead-css.mjs')], { encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /疑似没人用 0 个/);
});

test('未用选择器检测：原放行前缀（recipe-/card-/mat-/is-）不再被豁免且 CLI 返回退出码 1', () => {
  withTempFixture(
    {
      'css/style.css': `
        .used-box { color: red; }
        .recipe-test { color: blue; }
        .card-unused { color: green; }
        .mat { display: flex; }
        .is-orphan { opacity: 0; }
        #dead-id { margin: 0; }
      `,
      'index.html': '<div class="used-box"></div><script type="module" src="js/main.js"></script>',
      'js/main.js': 'export const ok = true;\n',
    },
    (dir) => {
      const res = auditDeadCss({ root: dir });
      assert.deepEqual(
        res.deadSelectors.map((d) => `${d.kind}:${d.name}`),
        ['class:recipe-test', 'class:card-unused', 'class:mat', 'class:is-orphan', 'id:dead-id']
      );

      const cli = runCli(dir);
      assert.equal(cli.status, 1);
      assert.match(cli.stdout, /疑似没人用 5 个/);
      assert.match(cli.stdout, /\.recipe-test/);
      assert.match(cli.stdout, /\.card-unused/);
    }
  );
});

test(':root 自定义属性检测：抓出未引用令牌并支持 CSS / HTML / 可达 JS 的 var(--*) 引用', () => {
  withTempFixture(
    {
      'css/style.css': `
        :root {
          --used-css: #111;
          --used-html: #222;
          --used-js: #333;
          --used-fallback: #444;
          --unused-style: #555;
        }
        .box { color: var(--used-css); background: var(--used-fallback, #fff); }
      `,
      'css/page.css': `
        :root {
          --used-css: #aaa;
          --unused-page: #bbb;
        }
        .note { color: var(--used-html); }
      `,
      'index.html': `
        <style>.box { border-color: var(--used-html); }</style>
        <div class="box note"></div>
        <script type="module" src="js/main.js"></script>
      `,
      'js/main.js': `
        const css = '.x { color: var(--used-js); }';
        export { css };
      `,
    },
    (dir) => {
      const res = auditDeadCss({ root: dir });
      assert.deepEqual(res.deadSelectors, []);
      assert.deepEqual(res.deadCustomProps, [
        { file: 'css/style.css', name: '--unused-style' },
        { file: 'css/page.css', name: '--used-css' },
        { file: 'css/page.css', name: '--unused-page' },
      ]);

      const cli = runCli(dir);
      assert.equal(cli.status, 1);
      assert.match(cli.stdout, /css\/style\.css: --unused-style/);
      assert.match(cli.stdout, /css\/page\.css: --unused-page/);
    }
  );
});

test('注释剥离：JS 与 HTML 注释不能掩盖死选择器/死变量/不可达脚本，同时保留 JS 字符串字面量', () => {
  assert.equal(
    stripJsComments(`const s = "http://example.com /* keep */"; // drop\n/* drop2 */\nconst t = '/* keep2 */';`),
    `const s = "http://example.com /* keep */"; \n\nconst t = '/* keep2 */';`
  );
  assert.equal(stripHtmlComments('<div>ok</div><!-- <span class="ghost"></span> -->'), '<div>ok</div>');

  withTempFixture(
    {
      'css/style.css': `
        :root {
          --in-comment: #111;
          --in-string: #222;
        }
        .in-js-line-comment { color: red; }
        .in-js-block-comment { color: blue; }
        .in-html-comment { color: green; }
        .in-string-with-slashes { color: var(--in-string); }
        .from-commented-script { color: purple; }
      `,
      'index.html': `
        <!-- <div class="in-html-comment" style="color: var(--in-comment)"></div> -->
        <!-- <script src="js/commented.js"></script> -->
        <script type="module" src="js/main.js"></script>
      `,
      'js/main.js': `
        // .in-js-line-comment var(--in-comment)
        /* .in-js-block-comment */
        const cls = "http://x.test /* not-a-comment */ in-string-with-slashes";
        export { cls };
      `,
      'js/commented.js': `export const cls = 'from-commented-script';\n`,
    },
    (dir) => {
      const res = auditDeadCss({ root: dir });
      assert.deepEqual(
        res.deadSelectors.map((d) => d.name),
        ['in-js-line-comment', 'in-js-block-comment', 'in-html-comment', 'from-commented-script']
      );
      assert.deepEqual(res.deadCustomProps, [{ file: 'css/style.css', name: '--in-comment' }]);
      assert.deepEqual(res.reachableJs, ['js/main.js']);
    }
  );
});

test('可达 JS 图遍历：追踪静态 import、export ... from 与动态 import(...)，忽略不可达模块', () => {
  withTempFixture(
    {
      'css/style.css': `
        :root {
          --from-unreachable: #123;
          --from-dynamic: #456;
        }
        .from-static { color: red; }
        .from-reexport { color: blue; }
        .from-dynamic { color: var(--from-dynamic); }
        .from-unreachable { color: green; }
      `,
      'index.html': '<script type="module" src="js/entry.js"></script>',
      'js/entry.js': `
        import {
          staticCls,
        } from './static-dep.js';
        export { reexportCls } from './reexport-dep.js';
        export const loadLazy = () => import('./dynamic-dep.js');
        export { staticCls };
      `,
      'js/static-dep.js': `export const staticCls = 'from-static';\n`,
      'js/reexport-dep.js': `export const reexportCls = 'from-reexport';\n`,
      'js/dynamic-dep.js': `export const dynamicCls = 'from-dynamic var(--from-dynamic)';\n`,
      'js/unreachable.js': `export const dead = 'from-unreachable var(--from-unreachable)';\n`,
    },
    (dir) => {
      const res = auditDeadCss({ root: dir });
      assert.deepEqual(
        res.deadSelectors.map((d) => d.name),
        ['from-unreachable']
      );
      assert.deepEqual(res.deadCustomProps, [{ file: 'css/style.css', name: '--from-unreachable' }]);
      assert.deepEqual(res.reachableJs.sort(), [
        'js/dynamic-dep.js',
        'js/entry.js',
        'js/reexport-dep.js',
        'js/static-dep.js',
      ]);
    }
  );
});

test('动态前缀白名单：仅放行 r- 与 tier-，不产生误报', () => {
  withTempFixture(
    {
      'css/style.css': `
        .r-SSR { color: gold; }
        .r-UR { color: crimson; }
        .tier-UR { border-color: crimson; }
        .tier-SR { border-color: purple; }
        .not-exempt { opacity: 1; }
      `,
      'index.html': '<script type="module" src="js/main.js"></script>',
      'js/main.js': 'export const ok = true;\n',
    },
    (dir) => {
      const res = auditDeadCss({ root: dir });
      assert.deepEqual(
        res.deadSelectors.map((d) => d.name),
        ['not-exempt']
      );
      assert.deepEqual(res.deadCustomProps, []);
    }
  );
});
