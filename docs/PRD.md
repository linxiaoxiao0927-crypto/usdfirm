# USDFirm (`usdfirm.com`) — Product Requirements Document (PRD)

> **Module Identity**: `BU-02 FinMatrix · Compartment 3 — USDF Stablecoin Protocol & Reserve Anchor`
> **Domain**: `https://www.usdfirm.com`
> **Brand Notice**: Upgraded from legacy `asdcoin` stablecoin designation to **`USDFirm` (`USDF` / `uUSDF` Skill Gas)**. (Note: `asdcoin.com` now serves exclusively as the official backup portal for `itiscoin.com`.)
> **Compliance Firewall**: Strictly governs `USDF` mint/burn issuance, 3-of-5 MultiSig Timelock governance, Proof-of-Reserves (PoR) transparency, and ring-fenced liquidity bridges. Zero exchange order matching (`itisdeal.com`) and zero retail consumer wallet/payment hosting (`xpayes.com`).

---

## 1. Executive Summary & Protocol Scope

`usdfirm.com` is the **foundational USD-pegged stablecoin issuance and Proof-of-Reserves (PoR) protocol** of ShineMight OS. Its mandate is to maintain over-collateralized (`>= 100%`) reserve integrity across institutional custodial cash, overnight Federal Reserve repo, and short-term US Treasury Bills, while exposing deterministic mint/burn, timelock governance, and ring-fenced cross-compartment liquidity bridges.

### Core Protocol Tenets
1. **Reserve-Backed Issuance (`USDF` & `uUSDF`)**: Every circulating `USDF` (`6` decimals on EVM `USDF.sol`) is backed by audited short-duration T-Bills and segregated cash/repo reserves tracked by `UsdfReserveEngine` and anchored on-chain via `ProofOfReservesFeed.sol`.
2. **3-of-5 MultiSig 24h Timelock**: Large mint operations (`> $2,000,000` USD) and protocol parameter changes must pass 3-of-5 signer approval and an immutable 86,400-second (`MIN_DELAY = 1 days`) timelock (`USDFTimelockController.sol` / `multisig-timelock.ts`).
3. **Physical Segregation from Exchange Contagion**: Unauthorized external trading desks calling `/api/v1/usdfirm/mint` are explicitly blocked (`ERR_COMPLIANCE_FIREWALL_USE_SEGREGATED_BRIDGE`) and routed solely through the `$20M` hard-capped `SegregatedMmBridge` (`/api/v1/usdfirm/bridge/segregated-mm`).

---

## 2. Four-Compartment Firewall Boundaries

| Compartment | Domain | Ownership Boundary |
| :--- | :--- | :--- |
| **USDFirm Stablecoin Protocol** | **`usdfirm.com`** | `USDF` mint/burn lifecycle, PoR reserve attestation, 3-of-5 MultiSig Timelock, depeg risk monitor & circuit breaker, double-entry reserve/escrow ledger, ring-fenced HMAC bridges |
| **Payment & Wallet Gateway** | `xpayes.com` | Retail/merchant wallets, vIBANs, KYC/AML onboarding, fiat on/off-ramp (`bridge/xpayes`) |
| **Exchange** | `itisdeal.com` | Spot, perpetuals, options, copy-trading orderbook matching (`bridge/segregated-mm` `$20M` hard cap) |
| **Treasury & Governance** | `itiscoin.com` / `asdcoin.com` | Internal 1:1 USD netting hub, T-Bill/RWA yield vaults, governance tokenomics (`ITISC`/`ASD`) |

---

## 3. Functional Requirements

| ID | Feature Module | Requirements & Acceptance Criteria |
| :--- | :--- | :--- |
| **FR-01** | **Real-Time Proof-of-Reserves (`PorAttestationDashboard.tsx`, `/api/v1/usdfirm/por`)** | Publish reserve breakdown (`US_TREASURY_BILL`, `OVERNIGHT_REPO`, `FDIC_CASH_DEPOSIT`), collateral ratio (`102.97%` seeded baseline: `$173.5M` reserves / `$168.5M` circulating), custodian names, and SHA-256 Merkle Root. |
| **FR-02** | **Institutional Mint & Burn (`MintBurnPanel.tsx`, `/api/v1/usdfirm/mint`, `/burn`)** | Enforce OFAC/sanctions blacklist screening (`isBlacklisted`), whitelist partner verification (`ALLOWED_MINT_PARTNERS`), `5 bps` mint fee / `3 bps` burn fee, daily mint cap (`$25M` seeded baseline), and automatic 24h timelock queueing for mints `> $2M`. |
| **FR-03** | **3-of-5 MultiSig Timelock (`MultiSigTimelockPanel.tsx`, `/api/v1/usdfirm/multisig`)** | Allow authorized signers (`5` roles: Custody Officer, Chief Compliance Director, XPayes Rep, SecOps Key, Independent Risk Officer) to propose, confirm (`threshold = 3`), and execute queued operations after `delaySeconds >= 86400`. |
| **FR-04** | **Depeg Risk Monitor & Circuit Breaker (`RiskMonitorPanel.tsx`, `/api/v1/usdfirm/risk`)** | Track `currentPegUsd`, `depegDeltaBps`, `reserveRatioPct`, and `dailyMintVolumeUsd`. Trigger `WARNING` (`reserveRatioPct < 101%` or `depegDeltaBps > 50`) or `EMERGENCY_FREEZE` (`reserveRatioPct < 100%` or peg deviation `> 1%` / circuit breaker active), plus tamper-evident SHA-256 `UsdfAuditTrail`. |
| **FR-05** | **HMAC-Signed Segregated Bridges (`BridgeStatusPanel.tsx`, `/bridge/xpayes`, `/bridge/segregated-mm`)** | Verify HMAC-SHA256 payload signatures; enforce `paymentRef` idempotency on XPayes settlements and strict nonce replay protection + `$20M` hard cap (`maxAllowedBufferUsdf`) on segregated market-maker liquidity buffers. |
| **FR-06** | **Double-Entry Ledger & 4-Flow Escrow (`/api/v1/ledger`, `/escrow`, `/gas`, `/swap`)** | Maintain strict `DEBIT === CREDIT` trial balance (`ledger-engine.ts`), `uUSDF` micro-gas burn across `Skill_01`–`Skill_06`, and atomic 4-Flow escrow (`LOCKED_IN_TRANSIT` -> `SETTLED_SPLIT`). |
| **FR-07** | **Firewall Self-Check & 4-Hop Trace (`FirewallSelfCheckCard.tsx`, `ClearingTraceInspector.tsx`)** | Provide live runtime compliance verification (`/api/v1/usdfirm/firewall-check`) and trace hop inspection (`/api/v1/usdfirm/trace`) with Zero-Fake error handling. |
| **FR-08** | **Mobile-First 120Hz Native Shell** | Wrap `RootLayout` via `MatrixNativeShell` (`@matrix/native-ui` `<NativeShell useThemeVars maxWidth="full">`), `SwipeTabFrame`, `LiquidGlassTabBar`, and strict `zh`/`en` localization (`usdfirm/i18n.tsx`). |

---

## 4. Non-Functional Requirements & Testing Gate

1. **Automated Unit & API Verification**: Maintain `vitest` test coverage (`src/lib/__tests__/*.test.ts`) across ledger invariants, crypto hash chaining, mint/burn timelock enforcement, segregated bridge caps, OFAC blocking, and API route contracts.
2. **Zero-Fake Policy**: Never fabricate PoR attestations, worker bundles, or trace hops; unreachable worker endpoints return explicit `errorCode` states (`initialBundleErrorCode`).
3. **Strict Localization**: All UI alerts and API errors resolve via `useUsdfirmLocale().resolveError(...)`.

---

## 5. Risk Disclosures & Jurisdiction Restrictions

- **Stablecoin Peg & Reserve Risks (No Guaranteed Value or Risk-Free Yield)**: `USDF` is a reserve-backed protocol asset, not legal tender or FDIC-insured bank money. Holding `USDF` confers zero guaranteed APY or principal insurance; redemption remains subject to custodial bank settlement windows, US Treasury market liquidity, smart-contract/operational risks, and protocol circuit breakers.
- **OFAC & Jurisdictional Gating**: Minting and primary redemption are restricted to KYB-verified institutional partners and permitted jurisdictions. Blacklisted/sanctioned addresses are blocked both off-chain (`UsdfMintBurnEngine`) and on-chain (`USDF.sol`).
