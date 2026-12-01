# CorridorPilot — Technical Specification & Hackathon Rubric Map

**Hackathon:** Agents Open for Business (Celo × Loops House) — `https://www.loops.house/agents-open-for-business`  
**Deadline:** Mon Dec 7, 2026, 09:00 UTC (**AskBots Round 2 automated GitHub issue review: Fri Dec 4, 2026**)  
**Winner Announcement:** Fri Dec 11, 2026 ($5,000 paid in CELO; max 2 winning tracks = **$1,750 USD**)

---

## 1. Strategic Track Selection (Max $1,750 Ceiling)

A single project may enter all 4 tracks and win up to **2 tracks**. We stack the **two highest-EV, highest-ceiling, zero-KYC/zero-card tracks** as our primary targets, while cleanly integrating **Self Agent ID** as a live identity gate (recommended across all tracks + unlocks Track 3 bonus optionality if mainnet passport registration is completed before Dec 7):

| Priority | Track | Prizes | Why Selected |
|---|---|---|---|
| **Primary #1** | **Stablecoin Corridors (Textile FX)** | **1st $1,000 · 2nd $600 · 3rd $400** (3 paid slots) | Highest prize ceiling ($1,000 1st); keyless Textile FX v2 RFQ verified LIVE on Celo Mainnet (`42220`) across `USD₮ → wBRL / cNGN / IDRX / wARS / wCOP` with deep live maker liquidity ($7.7k–$393k USDT depth) and ~2 bps protocol fee. |
| **Primary #2** | **Altana Smart Agentic Wallets** | **1st $750 (+25k XP) · 2nd $250 (+10k XP)** + **5k XP review** | 2nd highest prize ($750 1st); pure TypeScript SDK (`@altananetwork/sdk`), natively deploys Celo Mainnet KeyStore wallets (`0x83b3...`), auto-registers ERC-8004 (`0x8004A169...`), natively embeds ERC-8021 `appCode` attribution tags, enforces onchain spend caps / contract allowlists / 1-tx revoke, and supports `fetchWithX402`. |
| **Bonus #3** | **Self Agent ID: Verified Agent Payments** | 1st $700 · 2nd $300 | Built directly into our x402 invoice/settlement gate using `@selfxyz/agent-sdk` (`SelfAgentVerifier` + live `agent-api.self.xyz/api/agent/info/42220/:id` reads). Strengthens execution & innovation across Tracks 1 & 2, and qualifies for Track 3 once a mainnet passport registration is scanned in the Self app. |

---

## 2. Product Concept: CorridorPilot

**CorridorPilot** is an **Autonomous Cross-Border Contractor Settlement Agent** built for remote founders and global micro-agencies operating in `USD₮` who pay international contractors in local stablecoins (`wBRL`, `cNGN`, `IDRX`, `wARS`, `wMXN`, `wCOP`) on **Celo Mainnet**.

### End-to-End Job Flow
1. **Non-Custodial Treasury & Scoped Delegation (Altana Smart Agentic Wallet):**
   - The treasury owner creates an Altana Smart Account on Celo Mainnet (`42220`) funded with `USD₮` and `CELO`.
   - The owner grants CorridorPilot a scoped **Session Key** with:
     - **Onchain Spend Cap:** e.g. `25 USD₮ / day` (`25_000_000` raw 6-decimal units) + `0.20 CELO / day` for relay gas fees.
     - **Onchain Contract Allowlist:** ONLY `USD₮`, Textile `LimitOrderReactor` (`0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`), and approved local payout stablecoins (`cNGN`, `IDRX`, `wBRL`, `wARS`, `wMXN`, `wCOP`).
     - **Expiry:** Time-bounded session (e.g. 24h / 7d).
     - **x402 Payment Rail Permissions:** `x402Tokens: [USDC, USDT]` so the agent can pay x402 APIs inside its spend cap.
2. **Agent Discovery & Trust (ERC-8004 + Self Agent ID):**
   - CorridorPilot registers its **ERC-8004** Identity NFT on Celo Mainnet (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) with verifiable metadata URI and endpoints (discoverable on `8004scan.io`).
   - Incoming x402 settlement requests & contractor invoice submissions are checked via **Self Agent ID** (`SelfAgentVerifier` + raw-body cryptographic signature check + onchain/REST human-proof freshness check):
     - **Verified human-backed agent:** Approved for instant autonomous FX quoting and settlement up to session cap.
     - **Unverified / sybil agent:** Rejected with `403 AGENT_NOT_VERIFIED` and structured remediation reason (demonstrated live in UI and demo video).
3. **x402 Micropayment Rail (Celo Native x402 Facilitator):**
   - CorridorPilot exposes a real **x402 v2 Seller API** (`@x402/hono` + `@x402/core` + `@x402/evm` → `https://api.x402.celo.org`) pricing verified FX corridor quotes / invoice attestation receipts in `USDC`/`USD₮` (EIP-3009) or `wBRL`/`wARS`/`cNGN` (Permit2 with `assetTransferMethod: "permit2"`).
   - CorridorPilot also acts as an **x402 Buyer** (via Altana `fetchWithX402` or `@x402/fetch`) to pay for upstream services (including optional `usebuy.ai` calls) inside its daily spend cap.
4. **Live FX Conversion & Local-Currency Payout (Textile FX v2 RFQ):**
   - Calls `POST https://api.textilecredit.com/v2/rfq/preview` across active Celo Mainnet corridors (`USD₮ → wBRL / cNGN / IDRX / wARS / wCOP`) to inspect live maker rates, spread, and liquidity depth.
   - Requests a firm quote via `POST https://api.textilecredit.com/v2/rfq/request` using EIP-712 `TakerControl` proof of control (keyless — no API key required; leaves `includeAttribution` off so our Loops House ERC-8021 tag is the sole app code).
   - Checks `allowance(taker, reactor)` (with USDT-safe zero reset if non-zero & insufficient), verifies `Date.now() < Date.parse(quote.expiresAt)`, broadcasts tagged `transactions.swap`, reports `txHash` to `POST /v2/rfq/{rfqId}/submit`, and transfers the converted local stablecoin directly to the external contractor recipient wallet + generates a Ripio off-ramp link (`ramp.ripio.com`) for wFIAT recipients.
5. **Attribution Tagging (ERC-8021) & Cryptographic Verification:**
   - Every transaction sent by CorridorPilot carries our Loops House ERC-8021 attribution tag via `@celo/attribution-tags` (`withAttribution(code)` / `toDataSuffix(code)`) and Altana `appCode: ["corridor_pilot", loopsCode]`.
   - Startup assertion checks `codeFromRepo("beaaan/<repo>")` against configured code so mismatched codes fail fast.
   - Post-execution verifier calls `verifyTx({ client, hash })` and `parseAttribution(tx.input)` to prove onchain tag presence.
6. **Emergency Kill Switch & Onchain Policy Enforcement Demo:**
   - Attempting an unauthorized contract call or an amount exceeding the daily `USD₮` spend cap is blocked by Altana's onchain validator / SDK spend-cap guard.
   - Clicking **Emergency Revoke** calls `client.revokeSession({ wallet, signer: admin, session })` (1 tx on Celo KeyStore); the agent's very next execution attempt reverts onchain immediately.

---

## 3. Verified Live Mainnet Contract Addresses & Endpoints (Celo `42220`)

| Component | Mainnet (`eip155:42220`) | Celo Sepolia (`eip155:11142220`) |
|---|---|---|
| **RPC** | `https://forno.celo.org` | `https://forno.celo-sepolia.celo-testnet.org` |
| **ERC-8004 Identity Registry** | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` | `0x8004A818BFB912233c491871b3d84c89A494BD9e` |
| **ERC-8004 Reputation Registry** | `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63` | `0x8004B663056A597Dffe9eCcC1965A193B7388713` |
| **Altana KeyStore** | `0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c` | *(handled by `@altananetwork/sdk` `CELO_SEPOLIA`)* |
| **Altana KeyStoreController** | `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6` | *(handled by `@altananetwork/sdk` `CELO_SEPOLIA`)* |
| **Altana Relay** | `https://relay.altana.network` | `https://relay.altana.network` |
| **Textile FX API v2** | `https://api.textilecredit.com/v2` | *(No Celo Sepolia reactor; mainnet Celo 42220 verified live)* |
| **Textile LimitOrderReactor** | `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` | N/A |
| **Celo x402 Facilitator** | `https://api.x402.celo.org` | `https://api.x402.sepolia.celo.org` |
| **Self Agent ID API** | `https://agent-api.self.xyz/api/agent/info/42220/<id>` | `https://agent-api.self.xyz/api/agent/info/11142220/<id>` |
| **USD₮ (6 dec, EIP-3009)** | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` (`Tether USD`, v1) | N/A |
| **USDC (6 dec, EIP-3009)** | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` (`USDC`, v2) | `0x01C5C0122039549AD1493B8220cABEdD739BC44E` (`USDC`, v2) |
| **cNGN (6 dec, Permit2)** | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` (`cNGN`, v1) | N/A |
| **IDRX (2 dec)** | `0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22` | N/A |
| **wARS (18 dec, Permit2)** | `0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D` (`Peso Argentino`, v1) | N/A |
| **wBRL (18 dec, Permit2)** | `0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0` (`Real Brasileño`, v1) | N/A |
| **wMXN (18 dec, Permit2)** | `0x337E7456B420bD3481e7FA61fA9850343d610d34` (`Peso Mexicano`, v1) | N/A |
| **wCOP (18 dec, Permit2)** | `0x8a1D45e102e886510e891d2Ec656a708991e2D76` (`Peso Colombiano`, v1) | N/A |

*(Live verified 2026-12-01: Textile FX preview returned live quotes on Celo Mainnet 42220 for `USD₮ → cNGN` [1,446.55], `IDRX` [18,363.84], `wARS` [1,741.48], `wBRL` [5.5678], `wCOP` [3,465.41]; `wMXN` currently `no_makers_online` so UI dynamically shows live corridor availability.)*

---

## 4. Rubric-to-Code Mapping (AskBots + Sponsor Judges)

| Requirement / Rubric Item | Weight / Gate | Concrete Implementation in Repo | Verification Test |
|---|---|---|---|
| **Public GitHub repo** (Nov 20+ original code, clean README, reproducible flow) | Mandatory + 25% Execution | Clean TypeScript monorepo (`src/core/*`, `src/server/*`, `src/cli/*`, `web/*`), comprehensive `README.md`, `.env.example`, zero secrets | `git status`, secret scan, `npm test` |
| **ERC-8004 Identity** on Celo Mainnet (`0x8004A169...`) | Mandatory (All 4 Tracks) | `src/core/erc8004.ts`: ABI + registration + onchain `ownerOf`/`tokenURI`/`getAgentWallet` reader + Altana `agentIdentity` config + `scripts/register-erc8004.ts` | Live mainnet read test against `0x8004A169...` + unit tests |
| **ERC-8021 Attribution Tag** on every tx | Mandatory (All 4 Tracks) | `src/core/attribution.ts`: wraps `@celo/attribution-tags` (`withAttribution`, `toDataSuffix`, `codeFromRepo`, `verifyTx`) + Altana `appCode` validation; appends tag to Textile `transactions.swap.data` (with Textile `includeAttribution: false`) | Unit tests encoding/decoding + `verifyTx` assertion |
| **Textile FX Conversion (Celo Mainnet)** in listed corridor + recipient outside team | Mandatory (Track 1) + 25% Traction | `src/core/textile.ts`: live `/v2/rfq/preview`, EIP-712 `TakerControl` proof signing, `/v2/rfq/request`, USDT-safe allowance reset, `expiresAt` guard, tagged `LimitOrderReactor` swap, `/v2/rfq/{id}/submit`, external contractor transfer + Ripio off-ramp link builder | Live Celo Mainnet `/v2/rfq/preview` integration tests + simulated execution & tag-append tests |
| **Altana Smart Agentic Wallet** + session key (spend cap, contract allowlist, expiry) + **1-tx revoke stopping agent** | Mandatory (Track 4) + 25% Execution | `src/core/altana.ts`: real `@altananetwork/sdk` `createClient({ chains: [CELO, CELO_SEPOLIA], appCode, agentIdentity })`, `createWallet`, `grantSession` (with `USD₮` cap + `LimitOrderReactor`/token allowlist + expiry + `x402Tokens`), `execute`, `revokeSession`, `fetchWithX402`, plus deterministic local policy simulator for dry-run demos | Unit tests for spend-cap rejection, unallowlisted target rejection, revoke-stops-next-call + live Altana SDK wallet creation check |
| **x402 Payment Protocol** (Celo Native Facilitator `api.x402.celo.org`) | Track 2/3 Gate + Bonus Real Use | `src/server/x402.ts`: Hono middleware using `@x402/hono`, `@x402/core`, `@x402/evm` pointed at `api.x402.celo.org` supporting both EIP-3009 (`USDC`/`USD₮`) and Permit2 local currencies (`wBRL`/`wARS`/`cNGN`), plus buyer client (`fetchWithX402` / `@x402/fetch`) | Live `/supported` check + HTTP 402 challenge/payment-header integration tests |
| **Self Agent ID Gate** (`SelfAgentVerifier` + verified vs unverified rejection) | Recommended Everywhere + Track 3 Gate | `src/core/selfId.ts`: `@selfxyz/agent-sdk` `SelfAgentVerifier` verifying raw request body + live `GET agent-api.self.xyz/api/agent/info/42220/:id` lookup; rejects unverified agents with `403 AGENT_NOT_VERIFIED` | Live mainnet demo agent `42220/1` check + verified vs unverified rejection tests |
| **Named User + Real Job Done** | **25% of Score (All Tracks)** | Built-in case study & interactive settlement workflow for real cross-border contractor payroll (with named persona, real corridor rates, audit receipts, and mainnet execution script ready for external recipient payout) | Playwright E2E test walking full dashboard + recorded demo video |
| **Altana Product Review (+5,000 XP bonus)** | Bonus XP | `ALTANA_REVIEW.md` documenting concrete engineering findings from integrating `@altananetwork/sdk` with Celo Mainnet + Textile FX + ERC-8021 | Reviewed for accuracy & concrete code references |

---

## 5. Exact Mainnet Execution & Minimal Human Handoff Checklist (Tracked in `HANDOFF.md`)

Because Loops House enrollment, X follows, faucet CAPTCHAs, and mainnet funding require a brief human touch, we automate 100% of the engineering, local testing, wallet generation, CLI scripts, dashboard, and demo recording overnight, and leave exact 1-minute steps in `HANDOFF.md`:
1. **Loops House Enrollment (`loops.house/agents-open-for-business`):** Enroll with our public GitHub repo URL + burner wallet address + x402 `payTo` address → copy issued Loops attribution code (`celo_...`) into `.env` (`LOOPS_ATTRIBUTION_CODE`).
2. **Claim Faucets & Top-Up ~$2–$5 `USD₮` on Celo Mainnet:**
   - CELO faucet (`0.25 CELO`): `https://app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585` (code `PM2M4C`)
   - USD₮ faucet (`0.10 USD₮`): `https://app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654` (code `QXO4ND`)
   - *(Note: Textile FX mainnet enforces a **$1.00 USD minimum notional** per swap, so sending ~$2–$5 USD₮ to our Altana wallet enables 2+ real tagged mainnet corridor swaps!)*
3. **Run `npm run mainnet:demo` (1 Command):** Executes live on Celo Mainnet: Altana `createWallet` → `grantSession` (with spend cap + allowlist + expiry) → ERC-8004 registration → live Textile FX tagged `USD₮ → wBRL` / `cNGN` swap → payout to external recipient → x402 payment → `revokeSession` + verified blocked retry → saves all verified CeloScan tx hashes into `MAINNET_PROOFS.md`!
4. **Follow `@Celo` and `@CeloDevs` on X** (mandatory rule) + optional x402 API key (`https://x402.celo.org` with GitHub sign-in for 100 free mainnet settlement credits) + optional Self App mainnet passport scan for Track 3.
5. **Register before Fri Dec 4** so **AskBots Round 2** posts automated judge feedback as GitHub issues on our repo, giving us 72 hours to address every single critique before Mon Dec 7 09:00 UTC!
