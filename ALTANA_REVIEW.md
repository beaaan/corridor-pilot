# Altana Smart Agentic Wallets — Builder Technical Review (`@altananetwork/sdk@1.2.0` on Celo Mainnet)

**Project:** CorridorPilot (Autonomous Cross-Border Contractor Settlement Agent)  
**Altana KeyStore Wallet Address:** `0xCAB0f2AEC22484F18Fa8F31B6917AF87eeB5904a` (Celo Mainnet `42220`)  
**SDK Version Tested:** `@altananetwork/sdk@1.2.0` + `viem@2.58.8` + `@celo/attribution-tags@0.7.0`

---

## Summary
We integrated `@altananetwork/sdk` on **Celo Mainnet (`42220`)** alongside **Textile FX v2**, **ERC-8004**, **ERC-8021 Attribution Tags**, and **Celo's native x402 facilitator** to build a non-custodial cross-border contractor settlement desk. Overall, Altana's EIP-7702 + standalone Celo KeyStore architecture (`0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c`) delivered the cleanest session-key developer experience we have tested on EVM — especially because the smart account shares the exact admin EOA address, removing counterfactual funding confusion.

Below are concrete strengths and actionable engineering improvements we discovered during hands-on integration.

---

## What Worked Exceptionally Well
1. **EIP-7702 Address Parity on Celo (`createWallet`):**
   - Creating a wallet for `CELO` (`42220`) resolves immediately to the admin EOA address. Funding the wallet from Celo's hackathon faucets (`CELO` + `USD₮`) works with zero special counterfactual deployment steps.
2. **Selector-Scoped ERC-8004 Session Permissions (`erc8004RegisterPermissions`):**
   - Inspecting `dist/erc8004.d.ts` revealed a thoughtful security design: `erc8004RegisterPermissions(chainId)` scopes permissions strictly by function selector (`register`, `setAgentURI`) rather than a `{ to: registry }` catch-all that would allow a compromised session to call `transferFrom` or `setApprovalForAll` on the agent's ERC-721 identity NFT.
3. **Native ERC-8021 `appCode` + Multi-Code Support:**
   - Passing `appCode: ["corridor_pilot", "celo_638c10fecaeb"]` on `createClient()` automatically tags executed intents while keeping `altana` first, and `@celo/attribution-tags`'s `verifyTx` decodes `Orchestrator.execute` intents seamlessly.
4. **x402 Spend-Cap Guard in `fetchWithX402`:**
   - Having `fetchWithX402` enforce the session's daily token spend cap *before* signing ERC-1271 Permit2/EIP-3009 authorizations closes an important real-world loophole where off-chain signed x402 payments bypass `execute()`.

---

## Concrete Friction Points & Suggestions for Improvement
1. **Docs vs. TypeScript Signature Mismatch for `erc8004AgentCount` & `getErc8004Agent`:**
   - Most `createClient()` methods accept an options object (`{ wallet, signer, chainId }`), whereas the standalone ERC-8004 read helpers take **positional arguments**: `erc8004AgentCount(network, owner)` and `getErc8004Agent(network, agentId)` (and `Erc8004RegistrationFile` does not accept `x402Support` or `active` top-level fields even though Celo's EIP-8004 docs highlight those fields).
   - **Suggestion:** Expose `client.getAgentIdentity(agentId)` and `client.agentIdentityCount(owner)` directly on the `createClient()` instance using the same options-object convention, and allow optional `x402Support?: boolean` / `active?: boolean` passthrough fields on `Erc8004RegistrationFile`.
2. **`createWallet()` Latency on First Call (~5s):**
   - In our Vitest suite against `CELO` (`42220`), `client.createWallet({ signer })` exceeded Vitest's default 5,000ms timeout due to the round-trip to `relay.altana.network`.
   - **Suggestion:** Document expected relay latency for `createWallet` and consider exposing a pure offline `deriveWalletAddress(signer)` helper (or lazy relay registration on first `execute`/`grantSession`) for fast test suites and SSR apps.
3. **Relay Fee Deduction From Native Spend Cap Footgun (Good Warning, Better Guardrail):**
   - The docs clearly warn that setting a near-zero native CELO cap causes relay bundle rejections (`statusCode 300`) because relay fees draw from the native spend cap.
   - **Suggestion:** Add a `minRecommendedGasCap` helper or emit a clear pre-flight warning inside `grantSession()` when a caller grants an ERC-20 spend cap (e.g., `USDT`) without an accompanying native gas cap or `feeToken` override.
4. **Explicit Celo Stablecoin Fee-Currency Presets:**
   - Because Celo has 18-decimal fee-currency adapters for `USDT`/`USAT` that share the same `symbol()` as the 6-decimal canonical tokens, exporting verified `CELO_TOKENS` constants (`USDC`, `USDT`, `wBRL`, `cNGN`, etc.) alongside `CELO` in `@altananetwork/sdk` would prevent 10^12 decimal mistakes in `grantSession` spend limits.
5. **KeyStore Explorer Deep Link & Session Status Webhook:**
   - Adding a lightweight `client.getSessionStatus({ wallet, session, chainId })` read helper returning `{ active, revoked, expiresAt, remainingSpendByToken }` would let treasury dashboards render live onchain spend-cap progress bars with a single SDK call instead of manual RPC reads.
6. **Celo Mainnet KeyStore Registration Fee vs. Hackathon Faucet Sizing (`quoteGrantSession` Live Finding):**
   - Running `client.quoteGrantSession()` live on Celo Mainnet (`42220`) on Dec 1, 2026 reported `~18.56 CELO` needed for initial admin + session KeyStore registration (`9.28 CELO` per key, `~$1.10 USD` total at `$0.0594/CELO`), whereas the hackathon CELO faucet (`PM2M4C`) drips `0.25 CELO`.
   - **Suggestion:** Document the exact Celo Mainnet KeyStore registration fee prominently on `docs.altana.network/concepts/networks` (and surface the USD equivalent alongside the CELO amount in `quoteGrantSession` errors) so builders know upfront to fund ~20 CELO (`~$1.20`) before running `grantSession()`.

---

*Submitted by the CorridorPilot team for the Altana Smart Agentic Wallets track (`Agents Open for Business` — Celo × Loops House).*
