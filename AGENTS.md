# AGENTS.md

Guidelines for contributors and coding agents working on `mysterygacha`.

## Architecture Guardrails

- **Zero runtime dependencies**: Do not add `"dependencies"` to `package.json`. Dev-only tooling belongs in `"devDependencies"` with exact pinned versions.
- **Static `dist/` bundle**: `tools/build-site.mjs` copies only static runtime assets into `dist/`. Never ship `node_modules/`, build scripts, or dev configs into `dist/`.
- **Generated artifacts**: `dist/`, `node_modules/`, and generated `data/` outputs (`data/cards.json`, `data/index.json`, `data/sets/`, `data/audit.json`, `data/unicode-inventory.json`) are excluded from version control and linters.

## One-Time Local Setup

Install pinned JavaScript dev dependencies (Biome), Ruff, and pre-commit hooks:

```bash
npm ci
pipx install ruff==0.17.6
pipx install pre-commit
pre-commit install
```

Once installed, `pre-commit` runs automatically on staged files before every commit:
- **Biome** (`biome check`) on `js/**/*.js`, `tools/**/*.mjs`, `test/**/*.mjs`, `css/**/*.css`, and `sw.js`
- **Ruff** (`ruff-check` and `ruff-format --check`) on `tools/*.py`
- **Module wiring check** (`node tools/lint-imports.mjs`) on `js/**/*.js`

To run all pre-commit hooks manually across the repository:

```bash
pre-commit run --all-files
```

## Verification Commands (Matching CI)

Run these commands locally before opening a pull request. They match the `check` job in `.github/workflows/ci.yml`:

```bash
# 1. Lint JS, CSS, Python, and ES module wiring (Biome + Ruff + lint-imports)
npm run lint

# 2. Verify formatting across JS, CSS, and Python (Biome + Ruff)
npm run format:check

# 3. Auto-format JS, CSS, and Python files if format:check fails
npm run format

# 4. Run unit tests only
npm test

# 5. Full regression suite (build pool, lint-imports, unit tests, content audit, asset audit, build dist, size budget)
npm run check

# 6. Static dist deployment smoke tests
npm run smoke
```

## Additional Commands

- `npm run build` — Rebuild card pool (`tools/build-pool.mjs`) and static `dist/` (`tools/build-site.mjs`).
- `npm run dev` — Build and start local preview server at `http://127.0.0.1:8899`.
- `npm run verify` — Run full verification including browser checks (requires Chromium / Playwright).
