# 部署说明

`dist/` 是一个完全静态的目录（44 个文件、约 676KB），两种托管方式都能直接用。

```bash
node tools/build-pool.mjs   # 生成 data/index.json 与 data/sets/
node tools/build-site.mjs   # 组装 dist/
```

## Cloudflare Pages

```
构建命令：node tools/build-pool.mjs && node tools/build-site.mjs
输出目录：dist
```

`build-site.mjs` 会把 `deploy/_headers` 复制到 `dist/_headers`，无需手工操作。它用于设置缓存与安全头（含一条 CSP）：

- `data/sets/*`、`fonts/sub/*` 长缓存（immutable）
- `index.html` 不缓存，保证发版即生效
- 基础安全头：`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy`、`X-Frame-Options: DENY`、`Cross-Origin-Opener-Policy`、`Cross-Origin-Resource-Policy` 与 `Content-Security-Policy`（含 `frame-ancestors 'none'`、`object-src 'none'`、`frame-src 'none'`，兼容模块脚本、WebGL/Canvas/WebAudio 与分享图 `data:`/`blob:` URL）

## GitHub Pages

仓库带一份 `.github/workflows/deploy.yml`：推 tag 或手动触发时跑构建、单测、审计，然后把 `dist/` 发到 Pages。第一次部署需要在仓库 Settings → Pages 里把来源设为 GitHub Actions。

## 本地预览部署形态

```bash
node tools/build-site.mjs
cd dist && python -m http.server 8898
```

打开 <http://127.0.0.1:8898/> 应当与开发目录一致，但只有运行时文件。

## 发版前检查

```bash
node tools/regression.mjs          # 构建 → 单测 → 审计 → 组 dist → 产物检查
node tools/smoke.mjs --python python   # 对 dist 起服务，跑 13 项 HTTP 检查
```

`smoke.mjs` 也可以指向已有服务：`node tools/smoke.mjs --url https://你的域名`，发版后用它验证线上。

浏览器层（交互）的检查用无头浏览器手动跑一遍：

```bash
msedge --headless=new --window-size=430,940 --virtual-time-budget=9000 \
  --dump-dom "https://你的域名/?smoke=phone&act=draw" | findstr card-name
```

`?smoke=phone&act=` 支持 `draw` / `ten` / `binder` / `archive` / `market` / `trophy` / `quests` / `ur` / `share` / `tenshare`。


## 已知：push 不触发 Actions

实测本账号（`bing2572770813-cell`）向该仓库 push 后**不会**产生 `push` 事件的 workflow run——Actions 处于启用、工作流文件正确、权限正常，但 `?event=push` 的 run 数为 0。因此部署走两条路：

1. 手动：`gh workflow run deploy --ref main`（或 `npm run deploy`，它会把 dist 组好、提交、推送并发起部署）。
2. 兜底：工作流带 `schedule: 0 */6 * * *`，每六小时若无手动部署也会重建一次。
