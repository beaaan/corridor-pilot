import type { Address, Hex } from "viem";
import type { CorridorCurrency } from "./config.js";

export interface CorridorPreviewQuote {
  corridor: `USDT->${CorridorCurrency}`;
  sellToken: Address;
  buyToken: Address;
  sellSymbol: "USDT";
  buySymbol: CorridorCurrency;
  country: string;
  sellAmountRaw: string;
  sellAmountHuman: string;
  status: "preview" | "no_quote";
  buyAmountRaw?: string;
  buyAmountHuman?: string;
  feeAmountRaw?: string;
  feeBps?: number;
  takerPaysRaw?: string;
  effectiveRate?: number;
  availableSellUsd?: number;
  reason?: string;
  fetchedAt: string;
}

export interface TextileFirmQuote {
  rfqId: string;
  claimToken: string;
  status: "quoted" | "no_quote";
  reason?: string;
  quote?: {
    sellAmount: string;
    buyAmount: string;
    feeAmount: string;
    takerPays: string;
    rateRay: string;
    expiresAt: string;
    orderDeadline: string;
    latestOrderDeadline: string;
    reactor: Address;
    taker: Address;
  };
  transactions?: {
    approval: { to: Address; data: Hex; value: string; chainId: number };
    swap: { to: Address; data: Hex; value: string; chainId: number };
  };
}

export interface SessionPolicySpec {
  id: string;
  walletAddress: Address;
  sessionPublicKey: Hex;
  chainId: number;
  dailyUsdtCapRaw: string;
  dailyUsdtCapHuman: string;
  dailyUsdtSpentRaw: string;
  dailyUsdtSpentHuman: string;
  dailyCeloGasCapHuman: string;
  allowedContracts: Array<{ label: string; address: Address }>;
  x402EnabledTokens: string[];
  expiresAt: string;
  status: "active" | "revoked" | "expired";
  grantTxHash?: Hex;
  revokeTxHash?: Hex;
  mode: "onchain" | "local-simulation";
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  reasonCode:
    | "OK"
    | "SESSION_REVOKED"
    | "SESSION_EXPIRED"
    | "CONTRACT_NOT_ALLOWLISTED"
    | "SPEND_CAP_EXCEEDED"
    | "SELF_ID_UNVERIFIED";
  message: string;
  remainingDailyUsdtHuman?: string;
}

export interface ContractorInvoice {
  id: string;
  contractorName: string;
  role: string;
  country: string;
  currency: CorridorCurrency;
  recipientAddress: Address;
  amountUsdt: string;
  description: string;
  status: "pending" | "quoted" | "settled" | "blocked";
  createdAt: string;
  settledAt?: string;
  estimatedLocalPayout?: string;
  ripioRampUrl?: string | null;
  attributionCodes?: string[];
  erc8004AgentId?: string | null;
  selfAgentId?: number | null;
  selfVerified?: boolean;
  swapTxHash?: Hex;
  payoutTxHash?: Hex;
  x402TxHash?: Hex;
  blockReason?: string;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  category:
    | "altana_session"
    | "textile_fx"
    | "erc8004"
    | "attribution_8021"
    | "x402"
    | "self_id"
    | "policy_block";
  title: string;
  status: "success" | "blocked" | "info";
  details: Record<string, unknown>;
}
