# CorridorPilot — Autonomous Cross-Border Contractor Settlement Agent on Celo Mainnet

**Hackathon:** [Agents Open for Business (Celo × Loops House)](https://www.loops.house/agents-open-for-business)  
**Target Tracks:**
1. **Stablecoin Corridors (Textile FX)** — Live `USD₮ → wBRL / cNGN / IDRX / wARS / wCOP / wMXN` RFQ conversions & external local-currency contractor payouts on Celo Mainnet (`42220`)
2. **Altana Smart Agentic Wallets** — Non-custodial EIP-7702 Altana wallet on Celo Mainnet with onchain daily USD₮ spend cap, 8-contract allowlist, session expiry, ERC-8021 attribution, and 1-tx emergency revoke kill switch
3. **Self Agent ID: Verified Agent Payments** — Human-proof identity gate via `@selfxyz/agent-sdk` (`SelfAgentVerifier` + live Celo Mainnet registry checks) rejecting unverified bots before settlement, paired with Celo's native **x402 v2** payment rail

---

## Named User & Real Job Done

**User:** **Meridian Remote Studio** — a distributed product engineering studio holding operating treasury in **USD₮** on Celo while paying international contractors in Brazil (**wBRL**), Nigeria (**cNGN**), Indonesia (**IDRX**), Argentina (**wARS**), and Colombia (**wCOP**).

**The Problem:** Manual cross-border contractor payouts force founders either to hand an autonomous agent an unbounded hot wallet (catastrophic blast radius) or manually wire/convert funds every sprint across fragmented FX rails.

**How CorridorPilot Solves It:**
1. **Scoped Non-Custodial Delegation (Altana):** Treasury owner creates an **Altana Smart Agentic Wallet** on Celo Mainnet and grants CorridorPilot a time-bounded session key enforcing a **$25/day USD₮ spend cap**, **0.20 CELO/day relay-fee cap**, and an **8-contract allowlist** (`USD₮`, Textile `LimitOrderReactor`, `wBRL`, `cNGN`, `IDRX`, `wARS`, `wCOP`, `wMXN`). Any out-of-policy call or overspend reverts onchain, and **1-tx Emergency Revoke** halts the agent instantly.
2. **Human-Backed Access Control (Self Agent ID + x402):** Contractor agents and callers hitting the settlement API must prove a real human stands behind them via **Self Agent ID** (`src/core/selfId.ts:81-150`, verifying raw request body signatures or live `agent-api.self.xyz/api/agent/info/42220/:id` proofs). Unverified bots are rejected with `403 SELF_ID_UNVERIFIED`. Paid corridor quote attestations are metered over **Celo's native x402 v2 facilitator** (`src/core/x402.ts:147-159`), accepting `USDC`, `USD₮` (EIP-3009), and `wBRL` (Permit2).
3. **Live Mainnet FX & Local Payout (Textile FX + Ripio Ramps):** CorridorPilot fetches real-time Celo Mainnet quotes from **Textile FX v2** (`src/core/textile.ts:74-156`), requests firm keyless EIP-712 `TakerControl` quotes (`src/core/textile.ts:187-237`), appends our **ERC-8021** Loops House attribution tag (`src/core/attribution.ts:62-71`), executes the `LimitOrderReactor` swap, transfers local stablecoins directly to the external contractor wallet, and generates a 1-click **Ripio Off-Ramp** link for Latin American `wFIAT` recipients (`src/core/config.ts:154-166`).
4. **Discoverable Onchain Identity (ERC-8004):** Registers a self-verifying EIP-8004 v1 AgentIdentity NFT on Celo Mainnet (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) via two-phase registration (`src/cli/register-erc8004.ts`).

---

## Architecture

```mermaid
flowchart LR
    Owner["Treasury Owner\n(Admin Signer)"] -->|"grantSession (cap + allowlist + expiry)\nrevokeSession (1-tx kill switch)"| Altana["Altana Smart Wallet\nCelo KeyStore 0x83b3..."]
    Caller["Contractor / Agent"] -->|"GET /api/x402/corridor-quote\nHTTP 402 (USDC / USDT / wBRL)"| X402["Celo Native x402\napi.x402.celo.org"]
    Caller -->|"POST /api/invoices/:id/settle\nSelf Agent ID Headers"| SelfGate["Self Agent ID Gate\nSelfAgentVerifier"]
    SelfGate -->|"Verified Human Proof"| Engine["CorridorPilot Engine\nERC-8004 + ERC-8021"]
    SelfGate -.->|"Unverified Bot -> 403"| Reject["Blocked & Logged"]
    Engine -->|"Keyless EIP-712 RFQ v2\n(includeAttribution: false)"| Textile["Textile FX Reactor\n0xa9AA...C235b3"]
    Engine -->|"Tagged execute()\nERC-8021 Suffix"| Altana
    Altana -->|"Swap USD₮ -> Local Stablecoin"| Textile
    Textile -->|"wBRL / cNGN / IDRX / wARS / wCOP"| Contractor["External Contractor Wallet\n+ Ripio Off-Ramp Link"]
```

---

## Verified Celo Mainnet (`42220`) Contracts & Endpoints

| Protocol | Mainnet Contract / Endpoint | Source File |
|---|---|---|
| **ERC-8004 Identity Registry** | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` | [`src/core/erc8004.ts`](src/core/erc8004.ts) |
| **Altana KeyStore** | `0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c` | [`src/core/altana.ts`](src/core/altana.ts) |
| **Altana KeyStoreController** | `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6` | [`src/core/altana.ts`](src/core/altana.ts) |
| **Textile LimitOrderReactor** | `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` | [`src/core/textile.ts`](src/core/textile.ts) |
| **Textile FX API v2** | `https://api.textilecredit.com/v2` | [`src/core/textile.ts`](src/core/textile.ts) |
| **Celo x402 Facilitator** | `https://api.x402.celo.org` | [`src/core/x402.ts`](src/core/x402.ts) |
| **Self Agent ID API** | `https://agent-api.self.xyz/api/agent/info/42220/<id>` | [`src/core/selfId.ts`](src/core/selfId.ts) |
| **ERC-8021 Attribution Tags** | `@celo/attribution-tags` + `@altananetwork/sdk` `appCode` | [`src/core/attribution.ts`](src/core/attribution.ts) |
| **Corridor Stablecoins** | `USD₮`, `USDC`, `wBRL`, `cNGN`, `IDRX`, `wARS`, `wCOP`, `wMXN` | [`src/core/config.ts`](src/core/config.ts) |

---

## Quickstart & Judge Reproduction Guide

### Prerequisites
- Node.js `>= 22` or Bun `>= 1.3`

### 1. Install & Run Live Tests (Zero Secrets Needed)
```bash
bun install        # or npm install
bun run typecheck  # strict TypeScript verification
bun run test       # runs unit + LIVE Celo Mainnet Textile FX, Altana, ERC-8004, x402, and Self ID tests
```

### 2. Inspect Live Celo Mainnet Stablecoin Corridors via CLI
```bash
bun run cli:corridors 10
```
Fetches live Celo Mainnet (`42220`) maker quotes and liquidity depth across `wBRL`, `cNGN`, `IDRX`, `wARS`, `wCOP`, and `wMXN` directly from `https://api.textilecredit.com/v2/rfq/preview`.

### 3. Launch the Interactive Treasury Operations Desk
```bash
cp .env.example .env
bun run start
# Open http://localhost:3042
```

Inside the dashboard you can reproduce **every single track requirement** in under 60 seconds:
1. **Live Textile FX Corridors:** Change the USD₮ size and click **Refresh Live Quotes** to pull live Celo Mainnet rates & depth.
2. **Self Agent ID Rejection Demo:** Switch caller mode to **Unverified Bot (No Proof)** and click **Settle via Textile FX** → blocked with `403 SELF_ID_UNVERIFIED`.
3. **Verified Corridor Payout:** Switch to **Verified Self Agent (#1 Mainnet)** and settle Lucas (`$5 → wBRL`) and Chidi (`$8 → cNGN`) → watch live local stablecoin payout, ERC-8021 attribution codes, Ripio Off-Ramp deep link, and Altana daily cap meter advance (`$13 / $25 USD₮`).
4. **Altana Spend Cap Enforcement:** Click settle on Mateo (`$18 → wARS`) → blocked with `403 SPEND_CAP_EXCEEDED`.
5. **Altana Contract Allowlist Enforcement:** Click **Probe Unallowlisted Contract Attack** → blocked with `403 CONTRACT_NOT_ALLOWLISTED`.
6. **Altana 1-Tx Emergency Kill Switch:** Click **Emergency Revoke (1-Tx Kill)** → session status flips to `REVOKED` → settling Rina immediately fails with `403 SESSION_REVOKED`.
7. **Live Celo x402 HTTP 402 Challenge & ERC-8004 Inspector:** Click **Probe Live HTTP 402 Challenge** to inspect the live `PAYMENT-REQUIRED` header (`USDC`, `USDT`, `wBRL` on `eip155:42220`) and **View ERC-8004 Registration JSON**.

### 4. Execute Full Live Celo Mainnet Proof Sequence (When Funded)
Configure `.env` with your Loops House attribution code (`LOOPS_ATTRIBUTION_CODE`), `ADMIN_PRIVATE_KEY`, and `DEFAULT_CONTRACTOR_RECIPIENT` (wallet funded with `>= 0.05 CELO` + `>= 1.2 USDT` on Celo Mainnet):
```bash
bun run mainnet:register-8004   # Two-phase ERC-8004 registration on Celo Mainnet
bun run mainnet:demo wBRL 1.2   # Grant Altana session -> tagged Textile FX swap -> external payout -> verifyTx -> revokeSession
```
All confirmed CeloScan links and ERC-8021 `verifyTx` proofs are automatically written to `MAINNET_PROOFS.md`.

---

## Security & Attribution Discipline
- **Zero Hardcoded Secrets:** `.wallets/`, `.env`, `*.key`, and `*secret*` are strictly gitignored.
- **No Double-Tagging:** Textile FX firm quote calls explicitly pass `includeAttribution: false`, and `appendAttributionToCalldata()` checks `fromDataSuffix()` before appending so our Loops House ERC-8021 tag is always clean and verifiable via `verifyTx()`.
- **USDT-Safe Approval Reset:** `src/core/textile.ts` checks standing allowance against `takerPays` and performs `approve(reactor, 0n)` before raising a non-zero allowance, plus enforces a strict `Date.now() < Date.parse(quote.expiresAt)` clock check before broadcasting.
- **Raw Body Self Agent ID Verification:** `src/server/app.ts:116` captures `await c.req.text()` verbatim before JSON parsing so cryptographic signature checks in `SelfAgentVerifier` never break on key-ordering drift.
- **Exact Celo Stablecoin Addresses:** Never uses Celo's 18-decimal USDT/USAT fee-currency adapters; strictly uses the 6-decimal canonical token contracts with authoritative EIP-712 domains (`"Tether USD"` v1, `"USDC"` v2, Permit2 `assetTransferMethod: "permit2"` for `wFIAT` / `cNGN`).

---

## License
MIT
