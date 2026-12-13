# `usdfirm` — Project Status (`PROJECT_STATUS.md`)

## Last Updated & Commit
- **Project**: `usdfirm` (USDF 稳定币)
- **BU & Skill**: `BU-02` (`bu-02-finmatrix/usdfirm`) · `-`
- **Freeze Status**: `FROZEN_FR`
- **Last Updated**: `2026-12-13`
- **Git Baseline**: `master @ aad16f2` (+ Public Wayback Snapshot `20261212232917`)

## Domain & Tech Stack
- **Domain**: `usdfirm.com`
- **Tech Stack**: Next.js 15.2.0, React 19, TypeScript 5.8, Tailwind CSS 4.0, Prisma 6.5, Zod 3.24, Rust (`Cargo.toml`)

## Completed
- Initialized baseline status tracking under ShineMight "1 + N" matrix sync (`FREEZE_REGISTRY.json` ref: `DEC-002`).
- Verified public `web.archive.org` Wayback archive snapshot (`last_ts=20261212232917`) for physical isolation compliance evidence (`需专业人士复核`).

## In Progress / Mock
- Frozen read-only per `FREEZE_REGISTRY.json` (`agentQuota=0`, `jurisdiction=overseas_usd`): 金融红线 (C4)：无稳定币发行/MSB/SVF 牌照，法律物理剥离并整站下线撤除公开招揽

## Blockers
- Frozen under `DEC-002` (`2026-12-11`); public site/content offline action required; high-PII audit required (`docs/PII_DATA_MAP_AND_RUNWAY.md`).

## Next 3 Priorities
1. **Compliance Offline/Gate (`P4`)**: Execute required public-site takedown or maintenance gate per `FREEZE_REGISTRY.json` (`offlineActionRequired: true`).
2. **PII Inventory & Scrub (`P3`)**: Complete `docs/PII_DATA_MAP_AND_RUNWAY.md` audit and purge/encrypt legacy PII.
3. **Unfreeze Prerequisite (`P0`)**: Re-evaluate only after `DEC-002` C1 cashflow target and Layer B PSP revenue milestones are met.
