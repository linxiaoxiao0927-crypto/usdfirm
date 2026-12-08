# USDFirm (`usdfirm.com`) — Technical Architecture Specification

> **Repository**: `bu-02-finmatrix/usdfirm`
> **Stack**: Next.js 15 (App Router) + React 19 + TypeScript (Strict) + Tailwind CSS v4 + Prisma (PostgreSQL) + Vitest + `@matrix/native-ui`
> **On-Chain & Rust Layers**: Solidity (`contracts/*.sol`), Rust Merkle PoR (`rust-core/`), Solana Anchor Escrow (`programs/asdcoin_escrow/`)

---

## 1. System Topology

```text
+-------------------------------------------------------------------+
| Frontend Layer (Next.js 15 App Router + @matrix/native-ui)        |
|  - src/app/layout.tsx -> UsdfirmLocaleProvider -> MatrixNativeShell|
|  - Routes: /, /usdfirm, /vault, /escrow, /skills-gas, /federation,|
|            /developer                                             |
|  - Components: ClearingConsoleClient, UsdfirmProtocolHub,         |
|    PorAttestationDashboard, MintBurnPanel, MultiSigTimelockPanel, |
|    RiskMonitorPanel, BridgeStatusPanel, FirewallSelfCheckCard     |
+------------------------------+------------------------------------+
                               | Server Actions / REST API v1
                               v
+-------------------------------------------------------------------+
| Next.js API v1 Control Plane (src/app/api/v1/*)                   |
|  - /api/v1/usdfirm/{por,mint,burn,multisig,risk,state,trace,      |
|                     firewall-check,bridge/xpayes,                 |
|                     bridge/segregated-mm}                         |
|  - /api/v1/{ledger,escrow,gas,mint,swap,federation,chain,developer}|
+---------+--------------------+--------------------+---------------+
          |                    |                    |
          v                    v                    v
+------------------+  +------------------+  +-----------------------+
| Protocol Engines |  | Double-Entry &   |  | Cloudflare DO Worker  |
| (src/lib/usdfirm)|  | Escrow Engines   |  | (worker-client.ts)    |
| - reserve-engine |  | - ledger-engine  |  | Live edge PoR &       |
| - mint-burn      |  | - escrow-engine  |  | clearing state sync   |
| - multisig-tl    |  | - crypto-chain   |  +-----------------------+
| - risk-monitor   |  | - Prisma / PG    |
| - bridges/*      |  +------------------+
+---------+--------+
          |
          v
+-------------------------------------------------------------------+
| Cryptographic & Smart-Contract Verification Layer                 |
|  - contracts/USDF.sol (ERC-20, 6 dec, OFAC blacklist, Pausable)   |
|  - contracts/USDFTimelockController.sol (3-of-5, MIN_DELAY 24h)   |
|  - contracts/ProofOfReservesFeed.sol (Chainlink IAggregatorV3 PoR)|
|  - rust-core/src/merkle_por.rs + programs/asdcoin_escrow          |
+-------------------------------------------------------------------+
```

---

## 2. Core Engines & Data Model

### 2.1 USDF Protocol Engine (`src/lib/usdfirm/`)
| File | Core Logic |
| :--- | :--- |
| `reserve-engine.ts` | Tracks institutional reserve positions (`RSV-TBILL`, `912797HY7`, `RSV-CASH`, `CASH-FDIC-SWEEP-02`), calculates `reserveRatioPct`, and generates PoR attestations. |
| `mint-burn-engine.ts` | Validates `ALLOWED_MINT_PARTNERS`, blocks OFAC `blacklistedAddresses`, charges `5 bps` mint / `3 bps` burn fees, verifies daily cap via `UsdfRiskMonitor`, and queues mints `> $2M` into `UsdfMultiSigTimelock`. |
| `multisig-timelock.ts` | Enforces 3-of-5 signer quorum (`requiredConfirmations = 3`) and `delaySeconds >= 86400` before `EXECUTED` status. |
| `risk-monitor.ts` | Monitors `currentPegUsd`, `depegDeltaBps`, `reserveRatioPct`, and `dailyMintVolumeUsd`; trips `EMERGENCY_FREEZE` when collateral `< 100%` or peg deviates `> 1%`. |
| `bridges/xpayes-bridge.ts` | Authenticates `xpayes.com` fiat settlement callbacks via HMAC-SHA256 (`sha256=...`) with `processedRefs` idempotency. |
| `bridges/segregated-mm-bridge.ts` | Isolates market-maker buffer allocations with HMAC-SHA256, `processedNonces` anti-replay, and `$20,000,000` hard cap (`maxAllowedBufferUsdf`). |
| `audit-trail.ts` & `clearing-signer.ts` | Maintains append-only SHA-256 hash-chained protocol audit logs and signed clearing receipts. |

### 2.2 Double-Entry Ledger & Prisma Schema (`prisma/schema.prisma`, `src/lib/ledger-engine.ts`)
- **Account Types (`AccountType`)**: `ASSET_RESERVE`, `USER_WALLET`, `ESCROW_VAULT`, `SKILL_GAS_POOL`, `TREASURY_BURN`.
- **Zero-Discrepancy Invariant**: Every entry pairs `debitAccId` and `creditAccId` with unique `idempotencyKey`, optimistic `version` lock, and chained `txHash` (`crypto-chain-engine.ts`).
- **Four-Flow Escrow (`escrow-engine.ts`)**: Locks `USDF` in `ESCROW_VAULT` (`LOCKED_IN_TRANSIT`) referencing `setupyesEntity`, `taxyesRouteId`, `xpayesPayment`, and `uptoyesWaybill`, settling atomically upon fulfillment.

---

## 3. Smart Contracts & Rust Verification

1. **`contracts/USDF.sol`**: 6-decimal ERC-20 token; restricts minting to `isMinter` authorized by `timelockController`, enforces `notBlacklisted` on sender/recipient, and supports `onlyCompliance` emergency `paused` state.
2. **`contracts/USDFTimelockController.sol`**: Multi-sig governance queue (`MIN_DELAY = 1 days`, `MAX_DELAY = 30 days`) hashing `(target, data, delay, salt)`.
3. **`contracts/ProofOfReservesFeed.sol`**: Chainlink `IAggregatorV3` feed storing `latestRoundData()`, `totalReservesUsd`, and `latestMerkleRoot` updated only by `auditorOracle`.
4. **`rust-core/src/merkle_por.rs` & `programs/asdcoin_escrow/`**: Rust SHA-256 Merkle tree computation and Anchor program escrow state machine.

---

## 4. Security, Verification & Isolation

- **HTTP Security Headers (`next.config.mjs`)**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'`, `Strict-Transport-Security`, and `Cache-Control: no-store, max-age=0` on `/api/*`.
- **Test Verification**: `vitest` validates protocol invariants across 7 test suites (`src/lib/__tests__/*.test.ts`).
- **Compartment Isolation**: Zero code/database coupling with `itisdeal`, `xpayes`, `itiscoin`, or `asdcoin`; cross-compartment interactions pass solely through HMAC-verified HTTP bridge payloads.
