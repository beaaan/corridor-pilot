import { describe, expect, it } from "vitest";
import { parseUnits, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  AltanaSessionPolicyGuard,
  getCorridorContractAllowlist,
  initAltanaWallet,
} from "../src/core/altana.js";
import {
  appendAttributionToCalldata,
  codeFromRepo,
  decodeCalldataAttribution,
  resolveAttributionConfig,
} from "../src/core/attribution.js";
import { buildRipioRampUrl, CELO_CONTRACTS, CELO_MAINNET_TOKENS } from "../src/core/config.js";
import {
  buildErc8004RegistrationJson,
  decodeCorridorAgentUri,
  encodeCorridorAgentUri,
  erc8004Registry,
  inspectErc8004Status,
  withErc8004Registration,
} from "../src/core/erc8004.js";
import { fetchSelfAgentInfo, verifySelfAgentAccess } from "../src/core/selfId.js";
import {
  checkTextileHealth,
  previewCorridorQuote,
  signTextileTakerControl,
} from "../src/core/textile.js";
import { CorridorPilotEngine } from "../src/core/agentEngine.js";
import { createCorridorApp } from "../src/server/app.js";

describe("ERC-8021 Attribution Tags (@celo/attribution-tags + @altananetwork/sdk)", () => {
  it("derives deterministic repo code and encodes/decodes without double-tagging", () => {
    const derived = codeFromRepo("beaaan/corridor-pilot");
    expect(derived).toBe("celo_638c10fecaeb");

    const attr = resolveAttributionConfig({
      githubRepo: "beaaan/corridor-pilot",
      appCode: "corridor_pilot",
      loopsCode: derived,
    });
    expect(attr.matchesRepo).toBe(true);
    expect(attr.codes).toEqual(["corridor_pilot", "celo_638c10fecaeb"]);

    const baseCalldata = "0xa9059cbb00000000000000000000000000000000000000000000000000000001" as Hex;
    const tagged = appendAttributionToCalldata(baseCalldata, attr.codes);
    const taggedAgain = appendAttributionToCalldata(tagged, attr.codes);
    expect(taggedAgain).toBe(tagged);

    const decoded = decodeCalldataAttribution(tagged);
    expect(decoded.celoDecoded?.codes).toEqual(["corridor_pilot", "celo_638c10fecaeb"]);
    expect(decoded.altanaDecoded?.codes).toEqual(["corridor_pilot", "celo_638c10fecaeb"]);
  });
});

describe("Altana Smart Agentic Wallet & Session Policy Guard", () => {
  it("initializes real Altana EIP-7702 smart wallet on Celo Mainnet (42220)", async () => {
    const pk = generatePrivateKey();
    const eoa = privateKeyToAccount(pk);
    const { wallet } = await initAltanaWallet(pk, "mainnet");
    expect(wallet.address.toLowerCase()).toBe(eoa.address.toLowerCase());
  }, 20_000);

  it("enforces contract allowlist, daily USDT spend cap, expiry, and 1-tx emergency revoke", () => {
    const allowlist = getCorridorContractAllowlist();
    const guard = new AltanaSessionPolicyGuard({
      id: "sess_test",
      walletAddress: "0xCAB0f2AEC22484F18Fa8F31B6917AF87eeB5904a",
      sessionPublicKey: "0x995500531d378327617ceaB17a860D1f787612c0",
      chainId: 42220,
      dailyUsdtCapRaw: parseUnits("20", 6).toString(),
      dailyUsdtCapHuman: "20",
      dailyUsdtSpentRaw: "0",
      dailyUsdtSpentHuman: "0",
      dailyCeloGasCapHuman: "0.2",
      allowedContracts: allowlist,
      x402EnabledTokens: ["USDC", "USDT"],
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      status: "active",
      mode: "local-simulation",
    });

    // Allowed target within cap
    const ok = guard.evaluateCall({
      targetContract: CELO_CONTRACTS.mainnet.textileLimitOrderReactor,
      usdtSpendRaw: parseUnits("12", 6),
    });
    expect(ok.allowed).toBe(true);
    guard.recordSpend(parseUnits("12", 6));

    // Unallowlisted contract rejected
    const badTarget = guard.evaluateCall({
      targetContract: "0x000000000000000000000000000000000000dEaD",
      usdtSpendRaw: parseUnits("1", 6),
    });
    expect(badTarget.allowed).toBe(false);
    expect(badTarget.reasonCode).toBe("CONTRACT_NOT_ALLOWLISTED");

    // Daily spend cap exceeded (12 + 10 > 20)
    const overCap = guard.evaluateCall({
      targetContract: CELO_CONTRACTS.mainnet.textileLimitOrderReactor,
      usdtSpendRaw: parseUnits("10", 6),
    });
    expect(overCap.allowed).toBe(false);
    expect(overCap.reasonCode).toBe("SPEND_CAP_EXCEEDED");

    // Expired session rejected
    const expired = guard.evaluateCall({
      targetContract: CELO_CONTRACTS.mainnet.textileLimitOrderReactor,
      usdtSpendRaw: parseUnits("1", 6),
      nowMs: Date.now() + 7200_000,
    });
    expect(expired.allowed).toBe(false);
    expect(expired.reasonCode).toBe("SESSION_EXPIRED");

    // Regrant + Emergency Revoke stops immediate next call
    guard.regrant({ dailyUsdtCapHuman: "25", durationSeconds: 3600 });
    expect(
      guard.evaluateCall({
        targetContract: CELO_CONTRACTS.mainnet.textileLimitOrderReactor,
        usdtSpendRaw: parseUnits("5", 6),
      }).allowed,
    ).toBe(true);

    guard.revoke();
    const afterRevoke = guard.evaluateCall({
      targetContract: CELO_CONTRACTS.mainnet.textileLimitOrderReactor,
      usdtSpendRaw: parseUnits("1", 6),
    });
    expect(afterRevoke.allowed).toBe(false);
    expect(afterRevoke.reasonCode).toBe("SESSION_REVOKED");
  });
});

describe("ERC-8004 Agent Identity on Celo Mainnet", () => {
  it("matches canonical Celo Mainnet registry and round-trips registration URI", async () => {
    expect(erc8004Registry(42220)).toBe("0x8004A169FB4a3325136EB29fA0ceB6D2e539a432");

    const file = buildErc8004RegistrationJson({
      baseUrl: "https://corridor-pilot.example",
      altanaWallet: "0xCAB0f2AEC22484F18Fa8F31B6917AF87eeB5904a",
      attributionCodes: ["corridor_pilot", "celo_638c10fecaeb"],
    });
    const bound = withErc8004Registration(file, 42n, 42220);
    const uri = encodeCorridorAgentUri(bound);
    expect(uri.startsWith("data:application/json;base64,")).toBe(true);

    const decoded = decodeCorridorAgentUri(uri);
    expect(decoded.name).toBe("CorridorPilot");
    expect(decoded.registrations[0].agentId).toBe(42);
    expect(decoded.registrations[0].agentRegistry).toBe(
      "eip155:42220:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
    );

    const liveStatus = await inspectErc8004Status({
      walletAddress: "0xCAB0f2AEC22484F18Fa8F31B6917AF87eeB5904a",
      network: "mainnet",
    });
    expect(liveStatus.registryAddress).toBe("0x8004A169FB4a3325136EB29fA0ceB6D2e539a432");
  }, 20_000);
});

describe("Textile FX v2 Live Celo Mainnet Integration", () => {
  it("fetches live Celo Mainnet health & corridor previews (USDT->wBRL, USDT->cNGN)", async () => {
    const health = await checkTextileHealth();
    expect(health.ok).toBe(true);

    const [brl, ngn] = await Promise.all([
      previewCorridorQuote("wBRL", "10"),
      previewCorridorQuote("cNGN", "10"),
    ]);

    expect(brl.status).toBe("preview");
    expect(Number(brl.buyAmountHuman)).toBeGreaterThan(20);
    expect(brl.sellToken).toBe(CELO_MAINNET_TOKENS.USDT.address);

    expect(ngn.status).toBe("preview");
    expect(Number(ngn.buyAmountHuman)).toBeGreaterThan(5000);

    const rampUrl = buildRipioRampUrl({
      currency: "wARS",
      amountHuman: "10000",
      recipientAddress: "0x4b1e1e01FceBA616031AFB07ff5183330dB244B5",
    });
    expect(rampUrl).toContain("https://ramp.ripio.com/");
    expect(rampUrl).toContain("chain=42220");
    expect(rampUrl).toContain("token=WARS");
  }, 20_000);

  it("signs valid EIP-712 Textile TakerControl proof-of-control", async () => {
    const acc = privateKeyToAccount(generatePrivateKey());
    const proof = await signTextileTakerControl(acc, 42220);
    expect(proof.nonce).toMatch(/^0x[a-f0-9]{64}$/);
    expect(proof.signature).toMatch(/^0x[a-f0-9]{130}$/);
    expect(Math.abs(Date.now() - proof.issuedAt)).toBeLessThan(10_000);
  });
});

describe("Self Agent ID Live Verification & Access Gate", () => {
  it("verifies live Celo Mainnet Self Agent #1 and rejects unverified callers", async () => {
    const info = await fetchSelfAgentInfo(1, "mainnet");
    expect(info?.isVerified).toBe(true);
    expect(info?.hasHumanProof).toBe(true);
    expect(info?.isProofFresh).toBe(true);

    const allowed = await verifySelfAgentAccess({
      method: "POST",
      url: "http://localhost:3042/api/invoices/INV-2026-101/settle",
      rawBody: "{}",
      agentIdHeader: "1",
      network: "mainnet",
    });
    expect(allowed.allowed).toBe(true);
    expect(allowed.httpStatus).toBe(200);

    const rejected = await verifySelfAgentAccess({
      method: "POST",
      url: "http://localhost:3042/api/invoices/INV-2026-101/settle",
      rawBody: "{}",
      network: "mainnet",
    });
    expect(rejected.allowed).toBe(false);
    expect(rejected.httpStatus).toBe(403);
  }, 20_000);
});

describe("CorridorPilot HTTP API + Celo Native x402 v2 Server Flow", () => {
  it("returns genuine HTTP 402 challenge on /api/x402/corridor-quote and enforces end-to-end guardrails", async () => {
    const engine = new CorridorPilotEngine();
    const { app } = createCorridorApp(engine);

    // 1. Live Celo x402 v2 challenge check
    const x402Res = await app.request("/api/x402/corridor-quote?currency=wBRL&amount=10");
    expect(x402Res.status).toBe(402);
    const paymentHeader =
      x402Res.headers.get("payment-required") || x402Res.headers.get("x-payment-required");
    expect(paymentHeader).toBeTruthy();
    const decoded402 = JSON.parse(Buffer.from(paymentHeader!, "base64").toString("utf8"));
    expect(decoded402.x402Version).toBe(2);
    expect(decoded402.accepts.length).toBe(3); // USDC, USDT, wBRL
    const networks = decoded402.accepts.map((a: { network: string }) => a.network);
    expect(networks.every((n: string) => n === "eip155:42220")).toBe(true);

    // 2. Unverified agent rejected on settlement (403)
    const unverifiedRes = await app.request("/api/invoices/INV-2026-101/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ executeOnchain: false }),
    });
    expect(unverifiedRes.status).toBe(403);
    const unverifiedJson = await unverifiedRes.json();
    expect(unverifiedJson.policyResult.reasonCode).toBe("SELF_ID_UNVERIFIED");

    // 3. Verified Self Agent #1 settles INV-2026-101 ($5 wBRL) and INV-2026-102 ($8 cNGN)
    const settle1 = await app.request("/api/invoices/INV-2026-101/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-self-agent-id": "1" },
      body: JSON.stringify({ executeOnchain: false }),
    });
    expect(settle1.status).toBe(200);
    const s1Json = await settle1.json();
    expect(s1Json.invoice.status).toBe("settled");
    expect(s1Json.invoice.estimatedLocalPayout).toContain("wBRL");

    const settle2 = await app.request("/api/invoices/INV-2026-102/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-self-agent-id": "1" },
      body: JSON.stringify({ executeOnchain: false }),
    });
    expect(settle2.status).toBe(200);

    // 4. Oversized INV-2026-104 ($18 wARS) exceeds remaining $12 cap -> 403 SPEND_CAP_EXCEEDED
    const overCapRes = await app.request("/api/invoices/INV-2026-104/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-self-agent-id": "1" },
      body: JSON.stringify({ executeOnchain: false }),
    });
    expect(overCapRes.status).toBe(403);
    const overCapJson = await overCapRes.json();
    expect(overCapJson.policyResult.reasonCode).toBe("SPEND_CAP_EXCEEDED");

    // 5. Emergency revoke stops subsequent settlement immediately -> 403 SESSION_REVOKED
    const revRes = await app.request("/api/session/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ executeOnchain: false }),
    });
    expect(revRes.status).toBe(200);

    const postRevoke = await app.request("/api/invoices/INV-2026-103/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-self-agent-id": "1" },
      body: JSON.stringify({ executeOnchain: false }),
    });
    expect(postRevoke.status).toBe(403);
    const postRevokeJson = await postRevoke.json();
    expect(postRevokeJson.policyResult.reasonCode).toBe("SESSION_REVOKED");
  }, 30_000);
});
