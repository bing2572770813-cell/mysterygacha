# 符号抽卡

**抽一张符号，看看它想说什么。**

一个纯静态的神秘学符号收集卡牌游戏：撕开一包、抽到一张卡、收进图鉴。没有后端、没有账号、没有内购，进度就存在你自己的浏览器里。

<p>
  <a href="https://bing2572770813-cell.github.io/mysterygacha/"><img alt="在线试玩" src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E8%AF%95%E7%8E%A9-bing2572770813--cell.github.io-2f6f4f?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/node-%E2%89%A5%2020-339933?style=flat-square">
  <img alt="依赖" src="https://img.shields.io/badge/%E8%BF%90%E8%A1%8C%E6%97%B6%E4%BE%9D%E8%B5%96-0-8a7a5c?style=flat-square">
  <img alt="首屏" src="https://img.shields.io/badge/%E9%A6%96%E5%B1%8F%20gzip-157%20KB-6b7280?style=flat-square">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-4b5563?style=flat-square">
</p>

[![CI](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/ci.yml/badge.svg)](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/ci.yml)
[![Deploy](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/deploy.yml/badge.svg)](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/deploy.yml)

<img src="docs/screenshot.webp" alt="一张卡的样子" width="360">

## 目录

- [这是什么](#这是什么)
- [特性](#特性)
- [快速开始](#快速开始)
- [玩法与数值](#玩法与数值)
- [工程结构](#工程结构)
- [数据管线](#数据管线)
- [质量保障](#质量保障)
- [性能基线](#性能基线)
- [部署](#部署)
- [内容与考据](#内容与考据)
- [路线图](#路线图)
- [许可与免责](#许可与免责)

## 这是什么

800 张卡、21 个体系、23 个符号系统、19 个传统。塔罗大小阿卡纳、所罗门七十二柱、六十四卦、二十四卢恩、卡巴拉质点、炼金流程、埃及圣书体、道教与中华信仰、美索不达米亚、中美洲历法、北欧九界、印度密教……每张卡是一枚符号，带体系、元素、行星、金属、颜色、数字、方位与释义。

页面的神秘感来自材料本身：文献里的符号、它们的编号、出处与异名。不编设定、不写世界观、不给符号附会能力——氛围交给排版与纸面，内容交给文献。

## 特性

- **零运行时依赖**：原生 ES 模块、无框架、无打包器；生产环境把 11 个普通脚本合并成一个 `lib.js`，首屏 23 个请求。
- **完全离线**：Service Worker 缓存壳与卡面，断网也能打开并抽卡；缓存名带内容哈希，发版自动作废。
- **数据驱动**：卡池由 `tools/src/*.json` 编译产出，构建期校验字段、id 唯一、套装引用、字形可渲染，不达标直接失败。
- **可测的纯逻辑**：抽卡、经济、委托、奖杯、合成、时间轴都在 `js/core/` 与 `js/ui/`，可在 node 里逐抽复现（RNG 注入）。
- **可访问性**：对比度 ≥ 4.5:1、跳转链接、`dialog` 语义、`prefers-reduced-motion` 降级、键盘全流程。
- **有预算**：首屏 gzip 200 KB、冷启动、CLS、LCP、交互延迟都写成脚本预算，超了 CI 直接红。

## 快速开始

需要 Node ≥ 20。仓库里没有安装步骤——`npm install` 甚至不需要跑（唯一的开发期可选依赖是浏览器自检用的 `playwright-core`）。

```bash
npm run dev     # 编译卡池 + 组装 dist + 起本地服务 http://127.0.0.1:8899
npm run verify  # 一把梭：回归 + 冒烟 + 界面 + 离线 + 交互边界 + 性能预算（约 50 秒）
```

`npm run dev` 用的是 `tools/serve.mjs`：带 gzip、正确 MIME，可选 HTTP/2（`--http2`）。页面用 `fetch` 读卡池，所以必须经静态服务器打开，双击 `index.html` 会被 CORS 拦下。

## 玩法与数值

撕包免费、不限次；抽到的卡进图鉴，重复卡按档位拆成星辰。

| 项目 | 数值 |
| --- | --- |
| 卡池 | 800 张：N 244 / R 240 / SR 192 / SSR 96 / UR 28 |
| 概率（Lv1） | N 51% / R 30% / SR 14% / SSR 4% / UR 1%，随等级收敛到 39/30/20/8/3 |
| 保底 | 10 抽内 SR+、50 抽内 SSR+；首张 UR 前 50 抽、之后 80 抽；某套只差 1–2 张时该套卡包必出缺的那张 |
| 商店 | 十连 100、稀有包 250（R+）、成套包 60–200（按套大小）、定向兑换为随机价三倍 |
| 回收 | N 1 / R 2 / SR 5 / SSR 20 / UR 100 星辰 |
| 目标 | 每日 3 个委托、15 个奖杯、四档收集里程碑、21 套成套奖励、30 条合成配方（含二级链） |

`npm run sim` 用真实抽卡引擎跑一遍进度模拟，用来量「内容有多长」：只靠免费单抽收齐 800 张，中位 **7987 抽**（约 6.7 小时，按 3 秒一抽）；前 100 张只要 110 抽，最后 100 张要 6071 抽。

## 工程结构

```
js/game.js      入口：取卡池 → 建存档 → 启动（其余模块动态载入）
js/core/        纯逻辑，无 DOM：抽卡、经济、卡池、委托、奖杯、合成
js/ui/          呈现：卡面、字形、卡背、WebGL 卡包、演出时间轴
js/app/         应用层：存档结算、卡面详情、抽卡演出、分享图、路由、六个视图
css/            样式（paper 主题 + 子页面）
tools/          构建、审计、自检、测量、图像与字体管线
test/           node 单测（core + app）
data/           编译产物（卡池、套装分片、审计报告）
img/            卡面图（cards/）、缩略图（thumbs/）、体系图版（plates/）
fonts/          Noto 子集（woff2）与 OFL 许可文本
docs/           设计记录、卡面图源记录、验收清单
deploy/         静态托管的 _headers
```

## 数据管线

```bash
tools/src/*.json ──build-pool──▶ data/cards.json + index.json + sets/*.json ──build-site──▶ dist/
```

`build-pool.mjs` 负责编译与校验（字段、id 唯一、套装存在、名字不重复、字形可渲染、配方引用），任何一条不过就让构建失败。`build-site.mjs` 负责发布形态：剥掉不展示的字段、把卡池压成列式 `pool.json`（字段名只写一次）、把索引内联进 HTML、注入 17 条 `modulepreload`、合并 11 个普通脚本为 `js/lib.js`、算内容哈希写进 `sw.js`、随字体带 `OFL.txt`。

图像管线：`fetch-card-art.mjs` 取公有领域图 → `art-upscale.mjs` 归一到 480px → `make-thumbs.py` 生成 180px 缩略图（`asset-audit.mjs` 双向核对原图、缩略图与卡池清单）。

## 质量保障

```bash
npm run verify   # 下面六组一次跑完
```

| 自检 | 覆盖 | 项数 |
| --- | --- | --- |
| 回归 `npm run check` | 构建、模块接线、单元测试、内容审计、资产核对、体积、组装 dist | 36 条单测 |
| 冒烟 `npm run smoke` | 部署形态：HTTP 状态、注入是否正确、卡池可解析、页面与字体可达、SW 版本号 | 19 |
| 界面 `npm run ui` | 真浏览器走五个视图、抽卡、详情、设置、以及两条错误路径 | 25 |
| 离线 `npm run offline` | SW 接管、断网可开、非成功响应不入缓存 | 7 |
| 交互边界 `npm run edges` | 连点只抽一次、弹层快捷键、演出收尾、禁用存储、无 SW | 10 |
| 性能预算 `npm run perf` | 冷启动、请求数、CLS、LCP、交互延迟、二次加载 | 7 |

浏览器自检需要 `playwright-core` 与本机 chromium（`npm i --no-save playwright-core@1.49.0`，或用 `MYSTICA_CHROME` 指一个 chrome）。缺了它们，那几组显示成 `◌ 跳过` 并单独计数，不会算成通过；CI 里设 `MYSTICA_REQUIRE_BROWSER=1`，跳过直接变失败。

调试开关：`?sw=1` 本地注册 Service Worker、`?nosw` 关闭、`?nogl` 走 CSS 卡包兜底、`?nostore` 模拟禁用存储；`?act=perf|ur|ten|card|flow|view` 走确定性的自检钩子（多数钩子只在 localhost 生效）。

## 性能基线

本地 `serve.mjs` + 限速 150ms / 1.25MBps，与线上传输形态一致（gzip）：

| 指标 | 实测 | 预算 |
| --- | --- | --- |
| 首屏 | 29 个文件、477 KB 原始、**157 KB gzip** | 200 KB gzip |
| 冷启动可交互 | 1.18 s / 23 个请求 | 1.6 s / 40 |
| CLS | 0.0000 | 0.05 |
| LCP | 1.02 s | 1.6 s |
| 最慢交互（开卡片） | 80 ms | 200 ms |
| 二次加载（SW） | 49 ms | 500 ms |

构成：卡池 293 KB（68 gzip）、脚本 78 KB（32）、页面与入口 69 KB（20）、字体 37 KB。全部写入 `tools/perf-budget.mjs` 与 `tools/size-audit.mjs` 的预算，超了退非零。

## 部署

- `.github/workflows/deploy.yml`：构建 → 单测 → 内容审计 → 组装 dist → GitHub Pages（push、手动、每 6 小时兜底）。
- `.github/workflows/ci.yml`：`check` 跑回归与冒烟；`browser` 装 chromium 后跑一次完整 `verify`。
- `dist/` 是纯静态目录，丢到任意静态托管都能跑；`deploy/_headers` 供支持该语法的托管读取。

## 内容与考据

- 来源逐条记录在 [sources.html](sources.html)、`img/cards/manifest.json` 与 `docs/卡面图源记录.md`。
- 卡面 310 张用公有领域图像（大英博物馆、维基共享、Wellcome 等），其余用 Unicode 字形或程序绘制的几何符印，不翻印任何出版物。
- 定位是符号学史与文化图鉴：不提供仪式步骤、咒语发音或召唤流程，也不做功效承诺。

## 路线图

见 [ROADMAP.md](ROADMAP.md)。当前三条主线：剩余 490 张卡的图像覆盖、存档版本迁移链、分发形态（Web App Manifest / `og:image` / 视图可链接）。

## 许可与免责

代码 MIT，见 [LICENSE](LICENSE)。字体为 Noto Sans 子集，SIL Open Font License 1.1，许可证随站分发（`dist/fonts/OFL.txt`）。图像素材为公有领域，来源见上文。

个人非商业项目，仅作符号学与文化史的娱乐化呈现。
