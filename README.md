# 符号抽卡 · Symbol Gacha

一个纯静态的神秘学符号收集卡牌游戏。撕开卡包，抽到一张符号卡：体系、元素、行星、金属、颜色、数字、方位、释义，外加一句戏仿台词。没有后端、没有账号，存档只存在浏览器里。

[![Deploy](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/deploy.yml/badge.svg)](https://github.com/bing2572770813-cell/mysterygacha/actions/workflows/deploy.yml)
[![tests](https://img.shields.io/badge/tests-23%20passing-brightgreen)](#测试)
[![license](https://img.shields.io/badge/license-MIT%20%2B%20content%20terms-blue)](LICENSE)

**线上：<https://bing2572770813-cell.github.io/mysterygacha/>**

<img src="docs/screenshot.webp" alt="卡面截图" width="380">

## 这是什么

800 张符号卡，21 个体系：塔罗 78、所罗门七十二柱 72、道教与中华信仰 68、六十四卦 64、北欧九界 62、印度与密教 50、中美洲 45、炼金术基础 40、卡巴拉质点 40、埃及圣书体 36、非洲与加勒比 35、东亚信仰 35、凯尔特神话 32、美索不达米亚 30、斯拉夫神话 25、二十四卢恩 24、欧甘字母 20、波利尼西亚 20、因纽特 15、七金属 7、散见符号 2。

其中 311 张卡面用的是真实图像（塔罗用 1910 年 Rider–Waite 原图、七十二柱用封印图、北欧用 18 世纪冰岛抄本插图等），其余用 Unicode 字符或按传统结构规则程序绘制的符印；21 个体系各有一张体系图版。

## 功能

- **抽卡**：撕包免费且不限次数；十连 100 星辰（第 10 抽保 SR）；稀有包只出 R+；各套装包按张数定价。
- **概率与保底**：Lv1 时 N 51% / R 30% / SR 14% / SSR 4% / UR 1%，随等级向 39/30/20/8/3 逼近；10 抽保 SR+、50 抽保 SSR+，首张 UR 前 50 抽、之后 80 抽。
- **收集**：图鉴按八个分册切换，稀有度筛选、体系分组、搜索、排序，每页 60 张翻页；重复卡拆解成星辰。
- **进度**：等级与升级宝箱、每日三个委托、15 个奖杯、21 套成套奖励、30 条合成配方（含二级链条）。
- **市场**：每日三张货架（首张免费）、每 6 小时轮换三张、卡包与十连、单卡定向兑换。
- **表现**：WebGL 卡包（片元着色器做封口棱线、流光与体积，不可用时退回 CSS）、程序化 SVG 卡背、SSR 以上演出时间轴、WebAudio 现场合成音效、单卡与十连存图。
- **无障碍**：空格撕包、可见焦点、`prefers-reduced-motion` 下关闭动效、低端机自动降级。

## 技术

零运行时依赖、零打包：原生 ES 模块 + 原生 DOM，构建脚本只做数据组装与静态注入。

| 层 | 位置 | 说明 |
| --- | --- | --- |
| 抽卡引擎 | `js/core/draw.js` | 保底推进、按包出卡、成套保底、十连末位保底，随机数注入，可在 node 里逐抽复现 |
| 经济数值 | `js/core/economy.js` | 等级概率、保底阈值、回尘、定价、等级曲线，纯函数 |
| 卡池 | `js/core/pool.js` | 按档位/套装/元素建索引，按包取卡不跨包 |
| 委托 / 奖杯 / 合成 | `js/core/{quests,trophy,synth}.js` | 纯逻辑，与 UI 解耦 |
| 界面 | `js/ui/*.js` + `js/game.js` | 卡面渲染、字形、卡背、卡包、时间轴与全部视图 |

卡池数据在 `tools/src/*.json`，构建时生成 `data/index.json` 与 21 个分片；抽卡、结算、存档都在前端完成。

## 开发

```bash
npm run dev      # 构建 + 起本地服务器 http://127.0.0.1:8899
```

不需要装依赖（仓库没有 runtime deps）。也可以直接：

```bash
node tools/build-pool.mjs   # tools/src/*.json → data/
node tools/build-site.mjs   # 组装 dist/
python -m http.server 8899  # 任意静态服务器指向仓库根目录
```

页面用 `fetch` 读卡池，直接双击 `index.html` 会被 CORS 拦住。

### 脚本

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 生成卡池与 `dist/` |
| `npm test` | 23 条单元测试（卡池结构、概率、保底、合成、用图完整性） |
| `npm run audit` | 内容审计：字段缺失、重复、引用层级 |
| `npm run report` | 体积、对比度、指标报告 |
| `npm run smoke` | 15 项 HTTP 冒烟（可加 `--url` 指向线上） |
| `npm run check` | 发版回归：构建 → 单测 → 审计 → 组 dist → 产物检查 |
| `npm run deploy` | 组装并触发 GitHub Actions 发布 |

性能测量：`node tools/perf-server.mjs` 起一个会接收测量结果的静态服务器，页面加 `?act=perf` 会输出十连、图鉴重建、卡详情等耗时。

## 目录

```
js/core/      抽卡、经济、卡池、委托、奖杯、合成的纯逻辑
js/ui/        卡面、字形、卡背、卡包、时间轴
js/game.js    状态、视图与交互
tools/src/    卡池源数据（800 张）与引用、字形映射
tools/        构建、审计、回归、冒烟、性能测量
img/          卡面图（311 张）与体系图版（21 张）
test/         单元测试
docs/         设计记录、调研、验收清单、图源记录
css/ index.html 等   页面与样式
```

## 部署

GitHub Pages，由 `.github/workflows/deploy.yml` 完成：构建 → 单测 → 审计 → 组 `dist/` → 发布。推 tag 或手动 `gh workflow run deploy` 触发。

也可以把 `dist/` 传到任意静态托管（Cloudflare Pages 构建命令 `npm run build`，输出 `dist`；缓存与安全头见 `deploy/_headers`）。

## 测试

```bash
npm run check   # 构建 + 23 条单测 + 内容审计 + dist 检查
npm run smoke -- --url https://bing2572770813-cell.github.io/mysterygacha
```

冒烟覆盖首页、图鉴、市场、来源页、字体、`_headers` 与文件数范围；测量钩子只在 localhost 或 `file://` 下生效，线上不可触发。

## 数据与图像

卡池按体系分类整理，稀有度依据写在数据里；卡面图像来自公有领域与 CC 授权素材，具体到每张图的记录在 `img/cards/manifest.json`，体系图版在 `img/plates/plates.json`。构建过程不修改原图，只做缩放与格式转换。

## 许可

代码 MIT（见 `LICENSE`）；卡池文本与图像素材的授权另计，第三方素材归原作者，详见 `LICENSE` 与 `docs/卡面图源记录.md`。
