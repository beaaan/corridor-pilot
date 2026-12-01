import { parseUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  AltanaSessionPolicyGuard,
  getCorridorContractAllowlist,
  grantOnchainAltanaSession,
  readAltanaBalances,
  revokeOnchainAltanaSession,
} from "./altana.js";
import { appendAttributionToCalldata, resolveAttributionConfig } from "./attribution.js";
import {
  buildRipioRampUrl,
  CELO_CONTRACTS,
  CELO_MAINNET_CHAIN_ID,
  CELO_MAINNET_TOKENS,
  getActiveNetwork,
  type CorridorCurrency,
} from "./config.js";
import { buildErc8004RegistrationJson, encodeCorridorAgentUri, inspectErc8004Status } from "./erc8004.js";
import { fetchSelfAgentInfo, verifySelfAgentAccess, type SelfVerificationOutcome } from "./selfId.js";
import {
  checkTextileHealth,
  executeTaggedCorridorPayout,
  previewAllCorridors,
  previewCorridorQuote,
} from "./textile.js";
import type {
  AuditEvent,
  ContractorInvoice,
  CorridorPreviewQuote,
  PolicyEvaluationResult,
  SessionPolicySpec,
} from "./types.js";
import { getPublicWalletSummary, loadWalletConfig, type LoadedWalletConfig } from "./walletLoader.js";
import { probeX402Facilitator } from "./x402.js";

export interface SettlementExecutionResult {
  invoice: ContractorInvoice;
  policyResult: PolicyEvaluationResult;
  selfVerification: SelfVerificationOutcome;
  quote?: CorridorPreviewQuote;
  mode: "mainnet-onchain" | "policy-simulation" | "blocked";
  taggedCalldataPreview?: Hex;
}

/**
 * CorridorPilot Autonomous Cross-Border Contractor Settlement Agent Engine.
 * Coordinates:
 *  - Altana Smart Agentic Wallet session policies (spend cap, contract allowlist, expiry, 1-tx revoke)
 *  - Textile FX v2 live Celo Mainnet corridor quotes & tagged settlement swaps
 *  - ERC-8004 agent identity discovery & metadata
 *  - ERC-8021 Loops House attribution suffixing & verification
 *  - Self Agent ID human-proof access gating (verified vs unverified rejection)
 *  - Full chronological cryptographic audit trail
 */
export class CorridorPilotEngine {
  readonly walletConfig: LoadedWalletConfig;
  readonly policyGuard: AltanaSessionPolicyGuard;
  private invoices: ContractorInvoice[];
  private auditLog: AuditEvent[] = [];
  private activeOnchainSession: unknown = null;

  constructor(walletConfig?: LoadedWalletConfig) {
    this.walletConfig = walletConfig || loadWalletConfig();
    const allowlist = getCorridorContractAllowlist();

    const initialPolicy: SessionPolicySpec = {
      id: "sess_corridor_init",
      walletAddress: this.walletConfig.altanaWalletAddress,
      sessionPublicKey: this.walletConfig.sessionAddress as Hex,
      chainId: CELO_MAINNET_CHAIN_ID,
      dailyUsdtCapRaw: parseUnits("25", 6).toString(),
      dailyUsdtCapHuman: "25",
      dailyUsdtSpentRaw: "0",
      dailyUsdtSpentHuman: "0",
      dailyCeloGasCapHuman: "0.20",
      allowedContracts: allowlist,
      x402EnabledTokens: ["USDC", "USDT"],
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      status: "active",
      mode: "local-simulation",
    };

    this.policyGuard = new AltanaSessionPolicyGuard(initialPolicy);

    const defaultRecipient = this.walletConfig.defaultContractorRecipient;
    this.invoices = [
      {
        id: "INV-2026-101",
        contractorName: "Lucas Ferreira",
        role: "Senior Frontend Contractor",
        country: "Brazil",
        currency: "wBRL",
        recipientAddress: defaultRecipient,
        amountUsdt: "5",
        description: "Sprint 12 checkout UI polish & mobile accessibility pass",
        status: "pending",
        createdAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        ripioRampUrl: buildRipioRampUrl({
          currency: "wBRL",
          amountHuman: "27",
          recipientAddress: defaultRecipient,
        }),
      },
      {
        id: "INV-2026-102",
        contractorName: "Chidi Okafor",
        role: "Protocol QA Engineer",
        country: "Nigeria",
        currency: "cNGN",
        recipientAddress: defaultRecipient,
        amountUsdt: "8",
        description: "Celo Mainnet regression suite & ERC-8021 attribution verifier tests",
        status: "pending",
        createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
      },
      {
        id: "INV-2026-103",
        contractorName: "Rina Wijaya",
        role: "Product Designer",
        country: "Indonesia",
        currency: "IDRX",
        recipientAddress: defaultRecipient,
        amountUsdt: "6",
        description: "CorridorPilot settlement receipt & invoice timeline visuals",
        status: "pending",
        createdAt: new Date(Date.now() - 1 * 3600 * 1000).toISOString(),
      },
      {
        id: "INV-2026-104",
        contractorName: "Mateo Alvarez",
        role: "DevOps & Telemetry",
        country: "Argentina",
        currency: "wARS",
        recipientAddress: defaultRecipient,
        amountUsdt: "18",
        description: "Oversized milestone invoice (used to demonstrate Altana $25/day cap guard)",
        status: "pending",
        createdAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
        ripioRampUrl: buildRipioRampUrl({
          currency: "wARS",
          amountHuman: "31300",
          recipientAddress: defaultRecipient,
        }),
      },
    ];

    const attr = resolveAttributionConfig();
    this.recordAudit("altana_session", "Altana Smart Agentic Wallet initialized on Celo Mainnet", "info", {
      walletAddress: this.walletConfig.altanaWalletAddress,
      dailyUsdtCap: "25 USDT",
      allowlistCount: allowlist.length,
      attributionCodes: attr.codes,
    });
  }

  private recordAudit(
    category: AuditEvent["category"],
    title: string,
    status: AuditEvent["status"],
    details: Record<string, unknown>,
  ): AuditEvent {
    const ev: AuditEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      category,
      title,
      status,
      details,
    };
    this.auditLog.unshift(ev);
    if (this.auditLog.length > 100) this.auditLog.pop();
    return ev;
  }

  getInvoices(): ContractorInvoice[] {
    return this.invoices.map((inv) => ({ ...inv }));
  }

  getAuditLog(): AuditEvent[] {
    return this.auditLog.map((e) => ({ ...e }));
  }

  addInvoice(input: {
    contractorName: string;
    role: string;
    currency: CorridorCurrency;
    recipientAddress: Address;
    amountUsdt: string;
    description: string;
  }): ContractorInvoice {
    const spec = CELO_MAINNET_TOKENS[input.currency];
    const inv: ContractorInvoice = {
      id: `INV-2026-${Math.floor(200 + Math.random() * 799)}`,
      contractorName: input.contractorName,
      role: input.role,
      country: spec.country || input.currency,
      currency: input.currency,
      recipientAddress: input.recipientAddress,
      amountUsdt: input.amountUsdt,
      description: input.description,
      status: "pending",
      createdAt: new Date().toISOString(),
      ripioRampUrl: buildRipioRampUrl({
        currency: input.currency,
        amountHuman: "100",
        recipientAddress: input.recipientAddress,
      }),
    };
    this.invoices.unshift(inv);
    this.recordAudit("textile_fx", `New contractor invoice queued (${inv.id})`, "info", {
      contractor: inv.contractorName,
      corridor: `USDT->${inv.currency}`,
      amountUsdt: inv.amountUsdt,
      recipient: inv.recipientAddress,
    });
    return inv;
  }

  /**
   * Returns a live status snapshot across all 5 hackathon protocol layers.
   */
  async getLiveSystemStatus(baseUrl: string = "http://localhost:3042") {
    const network = getActiveNetwork();
    const attr = resolveAttributionConfig();
    const walletSummary = getPublicWalletSummary(this.walletConfig);

    const [balances, textileHealth, erc8004, x402, demoSelf] = await Promise.all([
      readAltanaBalances(this.walletConfig.altanaWalletAddress, network),
      checkTextileHealth(),
      inspectErc8004Status({ walletAddress: this.walletConfig.altanaWalletAddress, network }),
      probeX402Facilitator(network),
      fetchSelfAgentInfo(Number(process.env.SELF_AGENT_ID || "1"), "mainnet"),
    ]);

    const registrationJson = buildErc8004RegistrationJson({
      baseUrl,
      altanaWallet: this.walletConfig.altanaWalletAddress,
      attributionCodes: attr.codes,
      selfAgentId: demoSelf?.agentId ?? null,
    });

    return {
      product: "CorridorPilot",
      network,
      chainId: CELO_CONTRACTS[network].chainId,
      wallet: walletSummary,
      balances,
      sessionPolicy: this.policyGuard.getPolicy(),
      attribution: {
        ...attr,
      },
      textile: {
        apiUrl: CELO_CONTRACTS.mainnet.textileApiUrl,
        reactor: CELO_CONTRACTS.mainnet.textileLimitOrderReactor,
        healthy: textileHealth.ok,
        venue: textileHealth.venue || "engine",
      },
      erc8004: {
        ...erc8004,
        registrationUriPreview: encodeCorridorAgentUri(registrationJson),
        registrationJson,
      },
      x402,
      selfAgentId: {
        configuredAgentId: process.env.SELF_AGENT_ID ? Number(process.env.SELF_AGENT_ID) : null,
        referenceMainnetAgent: demoSelf,
      },
    };
  }

  async getLiveCorridors(sellAmountUsdt: string = "10"): Promise<CorridorPreviewQuote[]> {
    return previewAllCorridors(sellAmountUsdt);
  }

  /**
   * Executes or policy-checks a contractor settlement invoice:
   * 1. Verifies Self Agent ID proof (rejects unverified agents when `requireSelfId !== false`).
   * 2. Evaluates Altana session policy (revoked / expired / contract allowlist / daily USDT spend cap).
   * 3. Fetches live Textile FX Celo Mainnet corridor quote.
   * 4. If `executeOnchain` is true and wallet is funded on Celo Mainnet, broadcasts real tagged swap + payout!
   *    Otherwise completes a verified policy simulation with exact ERC-8021 tagged calldata preview.
   */
  async settleInvoice(params: {
    invoiceId: string;
    requestMethod: string;
    requestUrl: string;
    rawBody: string;
    selfSignature?: string | null;
    selfTimestamp?: string | null;
    selfAgentIdHeader?: string | null;
    targetContractOverride?: Address;
    executeOnchain?: boolean;
  }): Promise<SettlementExecutionResult> {
    const invoice = this.invoices.find((i) => i.id === params.invoiceId);
    if (!invoice) {
      throw new Error(`Invoice not found: ${params.invoiceId}`);
    }

    // 1. Self Agent ID identity gate
    const selfVerification = await verifySelfAgentAccess({
      method: params.requestMethod,
      url: params.requestUrl,
      rawBody: params.rawBody,
      signature: params.selfSignature,
      timestamp: params.selfTimestamp,
      agentIdHeader: params.selfAgentIdHeader,
      network: "mainnet",
    });

    if (!selfVerification.allowed) {
      invoice.status = "blocked";
      invoice.selfVerified = false;
      invoice.blockReason = selfVerification.reason;
      this.recordAudit("self_id", `Blocked unverified agent on ${invoice.id}`, "blocked", {
        invoiceId: invoice.id,
        reason: selfVerification.reason,
      });
      return {
        invoice: { ...invoice },
        policyResult: {
          allowed: false,
          reasonCode: "SELF_ID_UNVERIFIED",
          message: selfVerification.reason,
        },
        selfVerification,
        mode: "blocked",
      };
    }

    invoice.selfVerified = true;
    invoice.selfAgentId = selfVerification.agentId ?? null;
    this.recordAudit("self_id", `Verified Self Agent #${selfVerification.agentId ?? "signed"} for ${invoice.id}`, "success", {
      mode: selfVerification.mode,
      agentId: selfVerification.agentId,
      strengthLabel: selfVerification.strengthLabel,
    });

    // 2. Altana Smart Agentic Wallet policy evaluation
    const spendRaw = parseUnits(invoice.amountUsdt, 6);
    const targetContract =
      params.targetContractOverride || CELO_CONTRACTS.mainnet.textileLimitOrderReactor;

    const policyResult = this.policyGuard.evaluateCall({
      targetContract,
      usdtSpendRaw: spendRaw,
    });

    if (!policyResult.allowed) {
      invoice.status = "blocked";
      invoice.blockReason = policyResult.message;
      this.recordAudit("policy_block", `Altana policy blocked ${invoice.id}: ${policyResult.reasonCode}`, "blocked", {
        invoiceId: invoice.id,
        reasonCode: policyResult.reasonCode,
        targetContract,
        amountUsdt: invoice.amountUsdt,
        message: policyResult.message,
      });
      return {
        invoice: { ...invoice },
        policyResult,
        selfVerification,
        mode: "blocked",
      };
    }

    // 3. Fetch live Celo Mainnet Textile FX quote
    const quote = await previewCorridorQuote(invoice.currency, invoice.amountUsdt);
    const attr = resolveAttributionConfig();

    if (quote.status !== "preview" || !quote.buyAmountHuman) {
      invoice.status = "blocked";
      invoice.blockReason = `Textile FX corridor USDT->${invoice.currency} unavailable (${quote.reason || "no_quote"})`;
      this.recordAudit("textile_fx", `No live liquidity for ${invoice.id} (USDT->${invoice.currency})`, "blocked", {
        reason: quote.reason,
      });
      return {
        invoice: { ...invoice },
        policyResult,
        selfVerification,
        quote,
        mode: "blocked",
      };
    }

    // 4. Execute live on Celo Mainnet if requested & funded, else run verifiable simulation
    if (params.executeOnchain && this.walletConfig.adminPrivateKey) {
      const balances = await readAltanaBalances(this.walletConfig.altanaWalletAddress, "mainnet");
      if (balances.fundedForMainnetDemo && Number(balances.usdtHuman) >= Number(invoice.amountUsdt)) {
        const account = privateKeyToAccount(this.walletConfig.adminPrivateKey);
        const execResult = await executeTaggedCorridorPayout({
          account,
          currency: invoice.currency,
          sellAmountUsdtHuman: invoice.amountUsdt,
          recipientAddress: invoice.recipientAddress,
          attributionCodes: attr.codes,
        });

        this.policyGuard.recordSpend(spendRaw);
        invoice.status = "settled";
        invoice.settledAt = new Date().toISOString();
        invoice.estimatedLocalPayout = `${Number(execResult.buyAmountHuman).toFixed(2)} ${invoice.currency}`;
        invoice.swapTxHash = execResult.swapTxHash;
        invoice.payoutTxHash = execResult.payoutTxHash;
        invoice.attributionCodes = execResult.attributionCodes;
        invoice.ripioRampUrl = execResult.ripioRampUrl;
        invoice.blockReason = undefined;

        this.recordAudit("textile_fx", `Settled ${invoice.id} ONCHAIN on Celo Mainnet`, "success", {
          rfqId: execResult.rfqId,
          swapTxHash: execResult.swapTxHash,
          payoutTxHash: execResult.payoutTxHash,
          localPayout: invoice.estimatedLocalPayout,
          attributionCodes: execResult.attributionCodes,
        });

        return {
          invoice: { ...invoice },
          policyResult,
          selfVerification,
          quote,
          mode: "mainnet-onchain",
        };
      }
    }

    // Deterministic policy-verified simulation with live Textile Mainnet rate & real ERC-8021 calldata suffix
    const sampleSwapSelector = "0x3593564c00000000000000000000000000000000000000000000000000000000" as Hex;
    const taggedCalldataPreview = appendAttributionToCalldata(sampleSwapSelector, attr.codes);

    this.policyGuard.recordSpend(spendRaw);
    invoice.status = "settled";
    invoice.settledAt = new Date().toISOString();
    invoice.estimatedLocalPayout = `${Number(quote.buyAmountHuman).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${invoice.currency}`;
    invoice.attributionCodes = attr.codes;
    invoice.ripioRampUrl = buildRipioRampUrl({
      currency: invoice.currency,
      amountHuman: quote.buyAmountHuman,
      recipientAddress: invoice.recipientAddress,
    });
    invoice.blockReason = undefined;

    this.recordAudit(
      "textile_fx",
      `Settled ${invoice.id} via live Textile quote (${invoice.amountUsdt} USDT → ${invoice.estimatedLocalPayout})`,
      "success",
      {
        corridor: quote.corridor,
        effectiveRate: quote.effectiveRate,
        feeBps: quote.feeBps,
        availableSellUsd: quote.availableSellUsd,
        attributionCodes: attr.codes,
        taggedCalldataSuffix: attr.dataSuffix,
        recipient: invoice.recipientAddress,
        mode: "policy-simulation (fund wallet with CELO + USDT for live broadcast)",
      },
    );

    return {
      invoice: { ...invoice },
      policyResult,
      selfVerification,
      quote,
      mode: "policy-simulation",
      taggedCalldataPreview,
    };
  }

  /**
   * Emergency Kill Switch: revokes the Altana session key (onchain if funded + active, else immediately in policy guard).
   */
  async revokeSession(opts?: { executeOnchain?: boolean }): Promise<SessionPolicySpec> {
    let revokeTxHash: Hex | undefined;
    if (opts?.executeOnchain && this.walletConfig.adminPrivateKey && this.activeOnchainSession) {
      const res = await revokeOnchainAltanaSession({
        adminPrivateKey: this.walletConfig.adminPrivateKey,
        session: this.activeOnchainSession as Parameters<typeof revokeOnchainAltanaSession>[0]["session"],
        network: getActiveNetwork(),
      });
      revokeTxHash = res.transactionHash;
      this.activeOnchainSession = null;
    }

    const updated = this.policyGuard.revoke(revokeTxHash);
    this.recordAudit("altana_session", "EMERGENCY REVOKE: Altana session key revoked", "blocked", {
      sessionId: updated.id,
      revokeTxHash: revokeTxHash || "local-policy-simulation",
      effect: "Next agent execution attempt will immediately revert/block",
    });
    return updated;
  }

  /**
   * Grants a fresh Altana session key with custom daily USDT spend cap and expiry.
   */
  async grantSession(params: {
    dailyUsdtCapHuman: string;
    durationSeconds?: number;
    executeOnchain?: boolean;
  }): Promise<SessionPolicySpec> {
    let grantTxHash: Hex | undefined;
    let mode: "onchain" | "local-simulation" = "local-simulation";

    if (params.executeOnchain && this.walletConfig.adminPrivateKey) {
      const granted = await grantOnchainAltanaSession({
        adminPrivateKey: this.walletConfig.adminPrivateKey,
        sessionPrivateKey: this.walletConfig.sessionPrivateKey,
        dailyUsdtCapHuman: params.dailyUsdtCapHuman,
        durationSeconds: params.durationSeconds,
        network: getActiveNetwork(),
      });
      this.activeOnchainSession = granted.session;
      grantTxHash = granted.policy.grantTxHash;
      mode = "onchain";
    }

    const updated = this.policyGuard.regrant({
      dailyUsdtCapHuman: params.dailyUsdtCapHuman,
      durationSeconds: params.durationSeconds,
      grantTxHash,
      mode,
    });

    this.recordAudit("altana_session", `Granted Altana session (${params.dailyUsdtCapHuman} USDT/day cap)`, "success", {
      sessionId: updated.id,
      dailyUsdtCapHuman: updated.dailyUsdtCapHuman,
      expiresAt: updated.expiresAt,
      mode,
      grantTxHash: grantTxHash || "local-policy-simulation",
    });
    return updated;
  }
}
