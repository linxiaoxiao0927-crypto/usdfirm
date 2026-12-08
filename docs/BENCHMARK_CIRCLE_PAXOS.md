# USDFirm (`usdfirm.com`) — Comparative Benchmark: Circle USDC × Paxos

> **Scope**: `BU-02 FinMatrix · Compartment 3 — Stablecoin Protocol & Reserve Matrix` (`usdfirm.com`)
> **Benchmarks**: **Circle (USDC / CCTP / Reserve Transparency)** × **Paxos (USDP / PYUSD / Regulated Trust Custody & Mint Controls)**

---

## 1. Benchmark Matrix Overview

| Capability Dimension | Circle (USDC) | Paxos (USDP / PYUSD) | USDFirm (`usdfirm.com`) |
| :--- | :--- | :--- | :--- |
| **Reserve Portfolio Composition** | Circle Reserve Fund (short-dated US Treasuries, overnight reverse repos, cash at G-SIBs) | 100%+ cash, US Treasury bills, overnight reverse Treasury repos in bankruptcy-remote trust accounts | US Treasury 1-3M & 4-Week T-Bills (`BNY Mellon` / `State Street`), Fed Overnight Repo (`FRBNY`/`JPMorgan`), FDIC multi-bank cash sweep |
| **Attestation & PoR Verification** | Monthly Big-4 third-party attestations + weekly reserve reports | Monthly public attestation reports + on-chain supply controls | Real-time Proof-of-Reserves API (`/api/v1/usdfirm/por`), SHA-256 Merkle Root (`rust-core/src/merkle_por.rs`), and on-chain `ProofOfReservesFeed.sol` (`IAggregatorV3`) |
| **On-Chain Compliance Controls** | ERC-20 `FiatToken` with `blacklist` & `pause` admin roles | ERC-20/Solana SPL with freeze/wipe compliance & supply caps | `USDF.sol` (`6` decimals, `isBlacklisted` OFAC blocklist, `Pausable` emergency freeze, `onlyTimelock` minter authorization) |
| **Governance & Key Security** | Corporate operational multisig + role separation | Regulated trust company HSM / multi-party approvals | **3-of-5 MultiSig + Mandatory 24h Timelock** (`USDFTimelockController.sol`, `MIN_DELAY = 1 days`) for `> $2M` mints & cap changes |
| **Liquidity Bridge Isolation** | Circle Mint institutional onboarding + CCTP burn-and-mint | Direct institutional creation/redemption + exchange partners | **Segregated Dual-Bridge Model**: `XPayesBridge` (HMAC + `paymentRef` idempotency) & `SegregatedMmBridge` (`$20M` hard risk cap) |
| **Double-Entry & Gas Economy** | External L1/L2 gas fees | External L1/L2 gas fees | Built-in `Double-Entry Ledger` (`DEBIT === CREDIT`) + `uUSDF` micro-gas metering for `Skill_01`–`Skill_06` |

---

## 2. Design Patterns Adopted from Circle & Paxos

### 2.1 Reserve & Transparency Standards (Circle Reserve Fund + Paxos Attestations)
- **Strict Asset Eligibility**: Following Circle and Paxos standards, USDFirm restricts backing assets in `prisma/schema.prisma` (`ReserveAssetType`) exclusively to `US_TREASURY_BILL`, `FDIC_CASH_DEPOSIT`, `OVERNIGHT_REPO`, and `FED_RESERVE_CASH`—zero volatile crypto collateral or unhedged credit exposure.
- **On-Chain Oracle + Off-Chain Merkle Auditability**: `ProofOfReservesFeed.sol` implements Chainlink's `IAggregatorV3` (`latestRoundData()`) alongside `latestMerkleRoot`, allowing downstream protocols (`xpayes.com`, `itiscoin.com`) to verify reserve backing programmatically before accepting mint inflows.

### 2.2 Operational Safeguards & Risk Segregation (Paxos Control Plane)
- **Mandatory Time-Delayed Privilege Escalation**: Even if a single operational API credential is compromised, `UsdfMintBurnEngine` automatically routes any mint exceeding `$2,000,000` into `UsdfMultiSigTimelock` (`QUEUED_TIMELOCK`, 24-hour delay, 3-of-5 signatures), mirroring institutional custodian separation of duties.
- **Circuit Breaker on Peg / Ratio Deviation**: `UsdfRiskMonitor` continuously checks `reserveRatioPct` and `depegDeltaBps`. Any drop below `100.0%` collateralization or `> 1%` simulated/observed peg drift immediately trips `circuitBreakerActive` (`EMERGENCY_FREEZE`).
- **Ring-Fenced Market-Maker Bridge**: Learning from historical exchange-stablecoin commingling failures, `usdfirm.com` blocks direct exchange desk minting (`ERR_COMPLIANCE_FIREWALL_USE_SEGREGATED_BRIDGE`) and limits secondary liquidity buffers to `$20,000,000` via `SegregatedMmBridge`.

---

## 3. Compliance & Yield Disclaimer

- In line with regulated payment-stablecoin norms (e.g., MiCA / NYDFS Paxos guidance), **reserve T-Bill yields belong to protocol reserve management/custodial operations and do NOT constitute a guaranteed APY or risk-free deposit return to retail USDF holders**.
- All primary mint/redeem participants remain subject to KYB/KYC, OFAC screening, and regional regulatory eligibility.
