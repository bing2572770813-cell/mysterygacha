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

仓库带一份 `.github/workflows/deploy.yml`：

1. `build`：运行完整回归 `npm run check`（包含卡池构建、模块接线自检、单元测试、内容审计、图像资产体检、组装 `dist/` 与首屏体积预算）以及本地冒烟 `npm run smoke`，全部通过后才上传 Pages 产物。
2. `deploy`：仅在此作业授予 `pages: write` 与 `id-token: write` 权限，通过 `actions/deploy-pages@v4` 发布到 GitHub Pages。
3. `verify-live`：在 `deploy` 完成后，使用 `node tools/smoke.mjs --url <page_url>` 验证线上站点（自动去除末尾斜杠并重试传播期瞬时失败）。
4. `release`（仅 `v*` 标签触发）：打包已验证的 `dist/` 为 `mysterygacha-<tag>.tar.gz`，生成 `SHA256SUMS.txt`，使用 `actions/attest-build-provenance@v2` 签发构建溯源证明，并附加到对应的 GitHub Release。

第一次部署需要在仓库 Settings → Pages 里把来源设为 GitHub Actions。

由于 GitHub Pages 会忽略 `_headers` 文件，`build-site.mjs` 会以 `deploy/_headers` 为单一来源，在构建时向 5 个 HTML 页面（`index.html`、`about.html`、`privacy.html`、`sources.html`、`404.html`）的 `<head>` 注入 `<meta http-equiv="Content-Security-Policy">`（自动剔除 `<meta>` 不支持的 `frame-ancestors` 等指令）与 `<meta name="referrer" content="strict-origin-when-cross-origin">` 作为浏览器端回退。

> 注意：仅限 HTTP 响应头的安全策略（`X-Frame-Options`、`frame-ancestors`、`X-Content-Type-Options`、`Permissions-Policy`、`Cross-Origin-Opener-Policy`、`Cross-Origin-Resource-Policy`）无法通过 HTML `<meta>` 标签在 GitHub Pages 上生效；如需完整 HTTP 安全头强制执行，请使用支持 `_headers` 的托管平台（如 Cloudflare Pages）或在前端接入反向代理。

### 验证版本产物与溯源（`v*` Tag）

```bash
sha256sum -c SHA256SUMS.txt
gh attestation verify mysterygacha-v1.0.0.tar.gz --repo bing2572770813-cell/mysterygacha
```

## 分支保护规则（`main`）

为防止未经检查的提交直接进入 `main`，请在仓库 `Settings → Branches → Branch protection rules` 为 `main` 分支启用保护：

- **Require a pull request before merging**：禁止直接向 `main` 推送，所有改动通过 Pull Request 合入。
- **Require status checks to pass before merging**：启用状态检查并勾选 `CI` 工作流中的 `check` 作业（`.github/workflows/ci.yml`）。

也可使用 GitHub CLI 配置：

```bash
gh api --method PUT repos/bing2572770813-cell/mysterygacha/branches/main/protection \
  -H "Accept: application/vnd.github+json" \
  --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["check"]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": 0
  },
  "restrictions": null
}
EOF
```

## 本地预览部署形态

```bash
node tools/build-site.mjs
cd dist && python -m http.server 8898
```

打开 <http://127.0.0.1:8898/> 应当与开发目录一致，但只有运行时文件。

## 发版前检查

```bash
npm run check   # 完整回归：构建 → 接线 → 单测 → 审计 → 资产 → dist → 体积预算
npm run smoke   # 对 dist 起本地服务，跑 HTTP 冒烟检查
```

`smoke.mjs` 也可以指向已有服务：`node tools/smoke.mjs --url https://你的域名`（无需本地 `dist/`，自动去除末尾斜杠并重试瞬时失败），发版后用它验证线上。

浏览器层（交互）的检查用无头浏览器手动跑一遍：

```bash
msedge --headless=new --window-size=430,940 --virtual-time-budget=9000 \
  --dump-dom "https://你的域名/?smoke=phone&act=draw" | findstr card-name
```

`?smoke=phone&act=` 支持 `draw` / `ten` / `binder` / `archive` / `market` / `trophy` / `quests` / `ur` / `share` / `tenshare`。


## 已知：push 不触发 Actions

实测本账号（`bing2572770813-cell`）向该仓库 push 后**不会**产生 `push` 事件的 workflow run——Actions 处于启用、工作流文件正确、权限正常，但 `?event=push` 的 run 数为 0。因此改动通过 Pull Request 合入受保护的 `main` 后，部署走两条路：

1. 手动：`gh workflow run deploy --ref main`（或 `npm run deploy`，它会先在本地跑完 `npm run check && npm run smoke`，再触发 `main` 分支的部署工作流，不直接向 `main` 推送）。
2. 兜底：工作流带 `schedule: 0 */6 * * *`，每六小时若无手动部署也会重建一次。
