# Changelog

## [1.1.1](https://github.com/zelenia-labs/marketalerts/compare/v1.1.0...v1.1.1) (2026-12-30)


### Bug Fixes

* **deploy:** drop workingDirectory since artifact strips web prefix ([#31](https://github.com/zelenia-labs/marketalerts/issues/31)) ([4181767](https://github.com/zelenia-labs/marketalerts/commit/4181767339bc240ae48d3cc034ed28877d5b46e5))

## [1.1.0](https://github.com/zelenia-labs/marketalerts/compare/v1.0.0...v1.1.0) (2026-12-30)


### Features

* **deploy:** migrate web dashboard from GitHub Pages to Cloudflare Workers Static Assets ([#29](https://github.com/zelenia-labs/marketalerts/issues/29)) ([85fd8f8](https://github.com/zelenia-labs/marketalerts/commit/85fd8f81410963b1a3fdfdb1b837afc5d2de3f13))

## 1.0.0 (2026-12-29)


### Features

* add monorepo core, sanitized snapshot, and GitHub Pages app ([#15](https://github.com/zelenia-labs/marketalerts/issues/15)) ([97ac454](https://github.com/zelenia-labs/marketalerts/commit/97ac4541ad73d4ef06b8ed570549c731f49c2930))
* add SMA200 trend context, 52-week drawdown rule, and enriched ntfy alerts ([#7](https://github.com/zelenia-labs/marketalerts/issues/7)) ([9d99aee](https://github.com/zelenia-labs/marketalerts/commit/9d99aee77dc4e60dd0c25724e0d21fa2a53b035c))
* initial market-alert-worker for VOO and VEU ([cb6e57e](https://github.com/zelenia-labs/marketalerts/commit/cb6e57ee4fd8dba4f238330bb04b5706be46a522))
* **web:** replace simulator with selectable cards and 2-pane RSI oversold chart ([#17](https://github.com/zelenia-labs/marketalerts/issues/17)) ([df4bd16](https://github.com/zelenia-labs/marketalerts/commit/df4bd16c0992247bc21c1f4456cd281dc4618fba))


### Bug Fixes

* avoid Illegal invocation on native fetch in Cloudflare workerd ([#6](https://github.com/zelenia-labs/marketalerts/issues/6)) ([887df39](https://github.com/zelenia-labs/marketalerts/commit/887df39b45ac729b725d92db5fb850da47b72304))
* harden alert persistence, health tracking, HTTP methods, and upgrade vitest ([#2](https://github.com/zelenia-labs/marketalerts/issues/2)) ([9742d9c](https://github.com/zelenia-labs/marketalerts/commit/9742d9c0415869892d0522088874eb033b3afe44))
* resolve architecture audit findings (EDT cron, health isolation, ntfy safety, coverage, dry-run) ([#4](https://github.com/zelenia-labs/marketalerts/issues/4)) ([8512e4e](https://github.com/zelenia-labs/marketalerts/commit/8512e4e838d1c85e5bddc35fe8740b803120f58e))
