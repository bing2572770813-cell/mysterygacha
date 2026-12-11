# 符号抽卡

纯静态的神秘学符号收集卡牌游戏。撕开卡包抽一张符号卡，收进图鉴；没有后端、没有账号，存档在浏览器里。

[![Deploy](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/deploy.yml/badge.svg)](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/deploy.yml)

**线上：<https://bing2572770813-cell.github.io/mysterygacha/>**

<img src="docs/screenshot.webp" alt="卡面" width="340">

800 张卡、21 个体系（塔罗、所罗门七十二柱、道教、六十四卦、北欧九界、印度密教、中美洲、炼金术、卡巴拉、埃及圣书体等）。311 张卡面用真实图像，其余用 Unicode 字符或程序绘制的符印。

## 玩法

- 撕包免费不限次；十连 100 星辰，第 10 抽保 SR+；稀有包只出 R+；套装包按张数 60–200。
- Lv1 概率 N 51 / R 30 / SR 14 / SSR 4 / UR 1，随等级向 39/30/20/8/3 收敛；10 抽保 SR+、50 抽保 SSR+，首张 UR 前 50 抽、之后 80 抽。
- 重复卡拆成星辰，新卡收录；图鉴按八册切换、可筛选排序；每日委托、奖杯、成套奖励、30 条合成配方。

## 开发

原生 ES 模块，零依赖、零打包。

```bash
npm run dev     # 构建 + http://127.0.0.1:8899（gzip + 正确 MIME）
npm run verify  # 一把梭：回归 + 冒烟 + 界面 + 离线 + 交互边界 + 性能预算（约 50 秒）
npm test        # 36 条单元测试（纯逻辑 + 状态层）
npm run lint    # 模块接线自检（import 的名字必须有对应 export）
npm run size    # 首屏体积，按 gzip 算预算
npm run perf    # 启动/交互预算：冷启动、CLS、LCP、交互延迟、二次加载
npm run sim     # 玩法进度模拟：只靠免费单抽要多少次才能收齐 800 张、长尾卡在哪一档
npm run check   # 构建 → 接线 → 单测 → 审计 → 资产 → 体积 → 组 dist
npm run ui      # 真浏览器走一遍五个视图与错误态（25 项）
npm run offline # Service Worker：刷新走缓存、断网也能开
npm run edges   # 交互边界与容错：连点、快捷键、遮罩收尾、禁用存储、无 SW（10 项）
npm run smoke -- --url https://bing2572770813-cell.github.io/mysterygacha
```

四组浏览器自检需要 `playwright-core` 与本机 chromium（`npm i --no-save playwright-core@1.49.0`，或用 `MYSTICA_CHROME` 指一个 chrome）。缺了它们，`verify` 把这几组显示成 ◌ 跳过并单独计数，不会算成 ✔；CI 里设 `MYSTICA_REQUIRE_BROWSER=1`，跳过直接变失败。所有自检共用 `tools/serve.mjs`（gzip、正确 MIME、可选 HTTP/2），量到的传输形态与线上一致。

当前基线（本地 gzip 服务 + 限速 150ms / 1.25MBps）：首屏 29 个文件、477 KB 原始、157 KB gzip；冷启动 1.18s、23 个请求；CLS 0；LCP 1.0s；最慢交互 80ms；二次加载 49ms。慢速 3G（400ms / 50KBps）下可交互 4.9s。数字都写在 `tools/perf-budget.mjs` 与 `tools/size-audit.mjs` 的预算里，超了会直接退非零。

构成：卡池单文件 293 KB（gzip 68）、脚本 78 KB（32）、页面与入口 69 KB（20）、字体 37 KB。字体只带实际用到的符号子集，Egyptian、Runic、Hebrew、Devanagari、Symbols 各一份。

线上走 Service Worker：静态资源 stale-while-revalidate，页面导航 network-first，所以发版后立刻拿到新页，而重复访问的卡面、卡池、字体都从本地缓存出。缓存名带内容哈希，换版本自动作废。本地调试默认不注册，要验证加 `?sw=1`。

页面用 `fetch` 读卡池，需经静态服务器打开，双击 `index.html` 会被 CORS 拦。

```
js/core/   抽卡、经济、卡池、委托、奖杯、合成（纯逻辑，可在 node 里测）
js/ui/     卡面、字形、卡背、卡包、时间轴
js/app/    存档结算、卡面标记、抽卡演出、路由与五个视图、接线与启动
js/game.js 入口：取数据 → 建卡池 → 建存档 → 启动
tools/src/ 卡池源数据；tools/ 构建、审计、回归、冒烟、界面自检、质量体检
img/       卡面图与体系图版
test/ docs/ 测试与设计记录
```

发布走 `.github/workflows/deploy.yml`：构建 → 单测 → 审计 → 组 `dist/` → GitHub Pages。`dist/` 也可直接丢到任意静态托管。

## 许可

代码 MIT（见 `LICENSE`）；图像与文本素材授权另计，来源记录在 `img/cards/manifest.json` 与 `docs/卡面图源记录.md`。







