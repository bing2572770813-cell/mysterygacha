# 符号抽卡（Symbol Gacha）

**线上：<https://bing2572770813-cell.github.io/mysterygacha/>**　仓库：`bing2572770813-cell/mysterygacha`

一个纯静态的「神秘学符号收集卡牌」小游戏。撕开卡包，抽到一张符号卡：体系、元素、行星、金属、颜色、数字、方位、释义、出处，外加一句戏仿台词。没有后端、没有账号，存档在浏览器 localStorage 里，可以导出导入。

当前卡池 **800 张 / 21 套 / 30 条合成配方**：塔罗（78）、所罗门七十二柱（72）、道教与中华信仰（68）、六十四卦（64）、北欧九界（62）、印度与密教（50）、中美洲（45）、炼金术基础（40）、卡巴拉质点（40）、埃及圣书体（36）、非洲与加勒比（35）、东亚信仰（35）、凯尔特神话（32）、美索不达米亚（30）、斯拉夫神话（25）、二十四卢恩（24）、欧甘字母（20）、波利尼西亚（20）、因纽特（15）、七金属（7）、散见符号（2）。

按体系分类：中国（卦象、符箓、河图洛书、五行）· 欧洲（炼金、塔罗、所罗门、行星金属）· 北欧（卢恩、九界）· 凯尔特（欧甘）· 埃及（圣书体）· 印度（脉轮、种子字、曼陀罗）· 卡巴拉（质点与字母）。

## 视觉

第二代配色把「深色玻璃柜」换成了「纸卡摊在浅色桌面上」：四角粉紫青绿的柔光底、纸纹点阵、渐变衬线标题、悬浮的封蜡纸包、胶囊按钮，卡面是有铜边的米色纸牌，稀有度只改描边与光泽（R 蓝 / SR 紫 / SSR 金 / UR 虹彩），符印与字形按稀有度上色。

这套语言参考了同类型的对标作品（`../ref/ani-style.css`，MIT）——取的是色彩系统、层次与卡面构造的思路，没有复制它的文案与素材。

## 部署

```bash
node tools/build-pool.mjs    # 生成 data/（index + 分片）
node tools/build-site.mjs    # 组装 dist/（44 个文件，约 676KB）
```

把 `dist/` 整个目录传到任意静态托管即可（Cloudflare Pages / GitHub Pages / 对象存储）。`dist/` 不含源数据、测试、工具链与原始字体。

- Cloudflare Pages：构建命令 `node tools/build-pool.mjs && node tools/build-site.mjs`，输出 `dist`，缓存与安全头见 `deploy/_headers`。
- GitHub Pages：仓库自带 `.github/workflows/deploy.yml`，推 tag 时自动跑构建、单测、审计再发布。
- 发版前跑 `node tools/regression.mjs`：构建 → 单测 → 审计 → 组 dist → 产物检查，全绿才算能发。
- 也可以走 npm 脚本：`npm run build` / `npm test` / `npm run audit` / `npm run report` / `npm run smoke` / `npm run check`。

## 运行

不需要构建、不需要依赖。任选一种：

```bash
python -m http.server 8899
# 浏览器打开 http://127.0.0.1:8899/
```

或者用任意静态服务器指向本目录（因为用了 `fetch` 读卡池，直接双击 `index.html` 会被 CORS 拦）。

## 玩法

- **撕一包**：免费，无限次；空格键也可以。
- **十连**：100 星辰，第 10 抽保 SR。
- **稀有包**：250 星辰，只出 R 及以上；各套装包 60 星辰。
- **概率**：Lv1 时 N 51% / R 30% / SR 14% / SSR 4% / UR 1%，随等级向 N 39 / SR 20 / SSR 8 / UR 3 逼近。
- **保底**：10 抽内保 SR+，50 抽内保 SSR+，首张 UR 前 50 抽、之后 80 抽。
- **回收**：重复卡拆成星辰（N1 / R2 / SR5 / SSR20 / UR100），新卡收录 +10。
- **档案室**：收集里程碑（25%/50%/75%/100% 四档奖励）；每日三个委托（按日期生成，保证每天都有一张抽卡类）；成套可领星辰奖励；30 条合成配方，含二级链条（第五原质→金液、黑鸦+溶解→白鹰、王冠+理解→Ein Sof、三神器→天照、锤+手套→托尔）。
- **市场**：每天三张货架（第一张免费）+ 每六小时轮换的三张（带倒计时），另有卡包与十连。
- **存档**：底部「存档数据」可导出文本、下载 JSON、导入、清除。
- **卡包是 WebGL 画的**：程序化网格做出枕形鼓起，片元着色器算封口棱线、斜向流光、星点、左右明暗与体积；鼠标在舞台上移动会让卡包轻微视差倾斜。撕开时顶部封口一带向上飞散、包体收缩淡出，同时 Canvas 粒子迸出。WebGL 不可用时自动退回 CSS 卡包（可加 `?nogl=1` 强制验证这条兜底路径）。
- **揭示分级**：所有稀有度都会先显示卡背再翻转；SSR 及以上走「先演后翻」的时间轴（演出 → 翻牌 → 音效，约 1.7 秒），右下角有「跳过」按钮，点背景也能跳。卡背是按稀有度程序绘制的 SVG 纹样，无图片资源。
- **音效**：WebAudio 现场合成（撕包、翻牌、购买、奖杯、成套各有音型），无音频文件；页脚可开关，状态存进存档。
- **低端机降级**：`prefers-reduced-motion` 或内存/核心数偏低时，跳过演出与翻牌动画，直接显示结果。
- **存图**：结果页「存图」出单卡 PNG（520×820），十连层「存图」出 5×2 网格长图（1080×760，带水印）。
- **图鉴**：八个分册（中国/欧洲/北陆/地中海/亚洲/新大陆/非洲/散见）横向切换，稀有度药丸筛选、全部/已收藏/按体系三种标签；全部与收藏每页 60 张带翻页，按体系则按 19 个体系分组并显示各自收录进度。
- **无障碍**：空格撕包、按钮可见焦点、`prefers-reduced-motion` 下关闭动效。

## 目录

```
index.html            页面骨架
css/style.css         全部样式（深色 + 稀有度配色 + 响应式）
js/core/pool.js       卡池纯逻辑：按档位与卡包抽卡、套装查询（node 可跑）
js/core/economy.js    概率曲线、保底、回收价、等级曲线、商店定价（node 可跑）
js/core/synth.js      配方校验与结算（node 可跑）
js/core/trophy.js     奖杯条件表（node 可跑）
js/core/quests.js     每日委托：池子、按日期挑选、进度累加（node 可跑）
js/ui/face.js         卡面渲染：Unicode 字形 + 程序化 SVG 符印
js/ui/pack3d.js       WebGL 糖纸卡包：程序化网格 + 片元着色，无贴图
js/ui/timeline.js     演出时间轴：按毫秒编排、可整段跳过（node 可跑）
js/ui/cardback.js     卡背纹样：按稀有度程序绘制的 SVG
js/ui/glyphs.js       符印家族：13 套按传统书写法的程序化符印
js/game.js            视图与状态接线
data/cards.json       编译产物（开发用整包：单测与审计读这个）
data/index.json       部署用索引：元数据 + 套装 + 配方 + 分片清单（约 6KB）
data/sets/*.json      部署用分片：每套一个文件，共 21 个约 469KB
tools/build-pool.mjs  把 tools/src/*.json 编译成 data/cards.json
tools/src/*.json      人工维护的卡池源数据
tools/build-site.mjs  组装可部署目录 dist/（只带运行时文件）
tools/regression.mjs   发版回归：构建/单测/审计/dist/产物检查
tools/smoke.mjs       部署形态 HTTP 冒烟（13 项）
tools/report.mjs      体积构成与页面指标体检

docs/                 内容复核记录、可访问性记录、v1.0 验收清单
tools/build-symbol-inventory.py   Unicode 符号底表导出（盘点用）
about.html             关于
sources.html           数据来源与许可
privacy.html           隐私说明
404.html               404 页
test/core.test.mjs    11 个纯逻辑单测
shots/                无头浏览器截图（自检留档）
```

## 加卡 / 改卡

1. 在 `tools/src/` 里加条目（`runes.json`、`hexagrams.json`、`metals-tarot.json`，或新建一个文件并在 `build-pool.mjs` 里接上）。
2. `node tools/build-pool.mjs`
3. `node --test test/core.test.mjs`

构建脚本会自动补齐派生字段（六十四卦的五行与方位按京房八宫推、塔罗的元素与行星按韦特体系、稀有度按「声望提示 + 系统轮转配额」重排成金字塔），所以手工标注的稀有度只是参考，最终分布由脚本统一。

## 自检钩子

无头浏览器截图时用：

```
/?smoke=phone&act=draw      # 单抽
/?smoke=phone&act=ten       # 十连
/?smoke=phone&act=binder    # 图鉴
/?smoke=phone&act=archive   # 档案室
/?smoke=measure             # 把 viewport 与溢出元素写进 <title>
/?nogl=1                    # 强制关闭 WebGL 卡包，验证 CSS 兜底
```

`?smoke=phone` 会把内容宽度压到截图宽度，仅为无头截图服务，正常访问不受影响。

## 状态

已跑通并能日常玩：撕包（含动画与粒子）→ 结果卡 → 收藏 → 图鉴（筛选/标签/翻页）→ 成套领取 → 合成 → 奖杯 → 市场（货架/卡包/兑换）→ 存档导出导入。无头浏览器实测：单抽、十连（10 张、第 10 抽保 SR）、买卡包扣星辰并出卡、存档对话框、图鉴翻页（1/3、每页 60）、奖杯 15 条进度条，均通过；11 个纯逻辑单测全绿。320/360/390/430 四个宽度做过横向溢出审计，页面无溢出。

## 验收

- `node tools/regression.mjs`：构建 → 单测 → 审计 → 组 dist → 产物检查（5 项全绿才可发）
- `node tools/smoke.mjs`：对 dist 起服务跑 13 项 HTTP 检查，也支持 `--url` 验线上
- `node tools/report.mjs`：体积构成、gzip 估算、页面指标与首屏预算
- 兜底路径可手工验证：`?nogl=1`（关 WebGL）、`?nostore=1`（禁用 localStorage）
- 可访问性：对比度全部 ≥4.5:1、跳转链接、dialog 语义、`aria-current`、noscript 提示；详见 `docs/可访问性记录.md`

验收细节见 `docs/v1.0验收清单.md`。

## 已知限制

- 卡池 133 张，离「600 张」的目标还有距离；埃及圣书体、道教符箓、脉轮种子字目前只放了代表卡。
- 自绘符印是按 id 确定性生成几何封印，不是具体某张塔罗的传统图样（版权上这是刻意的：不翻印现代整理版插图）。
- 存档只在本机，清浏览器数据会归零，靠导出/导入兜底。
- 没有服务端，因此没有排行榜、没有礼物码、没有跨设备同步。
- 卡包是单层网格 + 片元着色的「类 3D」，没有真实法线与环境反射，撕开也只是顶点位移而非布料模拟；参考实现用的是更完整的 WebGL 管线。
- 演出是纯 CSS 的，没有参考实现那种逐帧时间轴；画面轻震在部分低端机上可能掉帧。
- 图鉴没有「按体系分组」的二级视图（参考有按作品分组）。

## 许可与声明

- 本站代码可自由取用修改；玩法结构致敬 [1000亿分之一 / 100bcards](https://github.com/eric-thy/100bcards)（MIT）。
- 符号取自公共领域文献与 Unicode 字形：`NotoSansRunic`、`NotoSansSymbols`、`NotoSansSymbols2`、`NotoSansHebrew`、`NotoSansDevanagari` 五支字体均为 SIL OFL；已用 `tools/subset-fonts.py` 按实际码位裁剪，`fonts/sub/` 共 53KB（原始 2.25MB 保留在 `fonts/` 作为裁剪源，部署只需带走 `fonts/sub`）。没有对应字形的符号（塔罗、符箓、埃及图像、欧甘等）由 `js/ui/face.js` 按 id 确定性生成几何符印。
- 释义与台词为本站撰写；不含任何仪式操作指导，不做功效承诺，定位是符号学史与文化图鉴的娱乐化呈现。
- 个人非商业项目。
