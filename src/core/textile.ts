import crypto from "node:crypto";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  http,
  parseUnits,
  toHex,
  type Address,
  type Hex,
  type PrivateKeyAccount,
} from "viem";
import { celo } from "viem/chains";
import {
  appendAttributionToCalldata,
  decodeCalldataAttribution,
  resolveAttributionConfig,
  withAttribution,
} from "./attribution.js";
import {
  buildRipioRampUrl,
  CELO_CONTRACTS,
  CELO_MAINNET_CHAIN_ID,
  CELO_MAINNET_TOKENS,
  CORRIDOR_CURRENCIES,
  type CorridorCurrency,
} from "./config.js";
import type { CorridorPreviewQuote, TextileFirmQuote } from "./types.js";

const TEXTILE_API_BASE = CELO_CONTRACTS.mainnet.textileApiUrl;
const USDT_SPEC = CELO_MAINNET_TOKENS.USDT;

export interface TakerControlProof {
  nonce: Hex;
  issuedAt: number;
  signature: Hex;
}

/**
 * Signs Textile FX v2 EIP-712 TakerControl challenge (keyless proof-of-control).
 * Covers requests for (taker, chainId) for ~12 hours once verified by Textile.
 */
export async function signTextileTakerControl(
  account: PrivateKeyAccount,
  chainId: number = CELO_MAINNET_CHAIN_ID,
): Promise<TakerControlProof> {
  const nonce = toHex(crypto.randomBytes(32));
  const issuedAt = Date.now();
  const signature = await account.signTypedData({
    domain: {
      name: "Textile Taker Control",
      version: "1",
      chainId,
    },
    types: {
      TakerControl: [
        { name: "taker", type: "address" },
        { name: "chainId", type: "uint256" },
        { name: "nonce", type: "bytes32" },
        { name: "issuedAt", type: "uint256" },
      ],
    },
    primaryType: "TakerControl",
    message: {
      taker: account.address,
      chainId: BigInt(chainId),
      nonce,
      issuedAt: BigInt(issuedAt),
    },
  });
  return { nonce, issuedAt, signature };
}

/**
 * Checks Textile FX engine health on mainnet.
 */
export async function checkTextileHealth(): Promise<{ ok: boolean; venue?: string }> {
  try {
    const res = await fetch(`${TEXTILE_API_BASE}/health`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { ok: false };
    const json = (await res.json()) as { status?: string; venue?: string };
    return { ok: json.status === "ok", venue: json.venue };
  } catch {
    return { ok: false };
  }
}

/**
 * Fetches an indicative live quote on Celo Mainnet (42220) from Textile FX v2 `/rfq/preview`.
 * Works keyless with zero authentication.
 */
export async function previewCorridorQuote(
  currency: CorridorCurrency,
  sellAmountUsdtHuman: string = "10",
): Promise<CorridorPreviewQuote> {
  const buySpec = CELO_MAINNET_TOKENS[currency];
  if (!buySpec) {
    throw new Error(`Unsupported corridor currency: ${currency}`);
  }
  const sellAmountRaw = parseUnits(sellAmountUsdtHuman, USDT_SPEC.decimals).toString();
  const fetchedAt = new Date().toISOString();

  const res = await fetch(`${TEXTILE_API_BASE}/rfq/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chainId: CELO_MAINNET_CHAIN_ID,
      sellToken: USDT_SPEC.address,
      buyToken: buySpec.address,
      sellAmount: sellAmountRaw,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Textile preview HTTP ${res.status}: ${errText}`);
  }

  const payload = (await res.json()) as {
    data: {
      status: "preview" | "no_quote";
      sellAmount?: string;
      buyAmount?: string;
      feeAmount?: string;
      takerPays?: string;
      availableSellAmount?: string;
      reason?: string;
    };
  };

  const d = payload.data;
  if (d.status !== "preview" || !d.buyAmount) {
    return {
      corridor: `USDT->${currency}`,
      sellToken: USDT_SPEC.address,
      buyToken: buySpec.address,
      sellSymbol: "USDT",
      buySymbol: currency,
      country: buySpec.country || currency,
      sellAmountRaw,
      sellAmountHuman: sellAmountUsdtHuman,
      status: "no_quote",
      reason: d.reason || "no_valid_quote",
      fetchedAt,
    };
  }

  const buyAmountHuman = formatUnits(BigInt(d.buyAmount), buySpec.decimals);
  const sellNum = Number(sellAmountUsdtHuman);
  const buyNum = Number(buyAmountHuman);
  const feeRaw = BigInt(d.feeAmount || "0");
  const sellBig = BigInt(sellAmountRaw);
  const feeBps = sellBig > 0n ? Number((feeRaw * 10_000n) / sellBig) : 0;
  const availableSellUsd = d.availableSellAmount
    ? Number(formatUnits(BigInt(d.availableSellAmount), USDT_SPEC.decimals))
    : undefined;

  return {
    corridor: `USDT->${currency}`,
    sellToken: USDT_SPEC.address,
    buyToken: buySpec.address,
    sellSymbol: "USDT",
    buySymbol: currency,
    country: buySpec.country || currency,
    sellAmountRaw,
    sellAmountHuman: sellAmountUsdtHuman,
    status: "preview",
    buyAmountRaw: d.buyAmount,
    buyAmountHuman,
    feeAmountRaw: d.feeAmount || "0",
    feeBps,
    takerPaysRaw: d.takerPays || sellAmountRaw,
    effectiveRate: sellNum > 0 ? buyNum / sellNum : undefined,
    availableSellUsd,
    fetchedAt,
  };
}

/**
 * Fetches live previews across all 6 listed Celo Mainnet Stablecoin Corridors in parallel.
 */
export async function previewAllCorridors(
  sellAmountUsdtHuman: string = "10",
): Promise<CorridorPreviewQuote[]> {
  return Promise.all(
    CORRIDOR_CURRENCIES.map(async (currency) => {
      try {
        return await previewCorridorQuote(currency, sellAmountUsdtHuman);
      } catch (err) {
        const buySpec = CELO_MAINNET_TOKENS[currency];
        return {
          corridor: `USDT->${currency}`,
          sellToken: USDT_SPEC.address,
          buyToken: buySpec.address,
          sellSymbol: "USDT",
          buySymbol: currency,
          country: buySpec.country || currency,
          sellAmountRaw: parseUnits(sellAmountUsdtHuman, USDT_SPEC.decimals).toString(),
          sellAmountHuman: sellAmountUsdtHuman,
          status: "no_quote",
          reason: err instanceof Error ? err.message : "network_error",
          fetchedAt: new Date().toISOString(),
        };
      }
    }),
  );
}

/**
 * Requests a firm Textile FX quote on Celo Mainnet (42220).
 * - Uses keyless EIP-712 TakerControl automatically when no TEXTILE_API_KEY is set.
 * - Explicitly leaves `includeAttribution` OFF so our Loops House ERC-8021 tag is the sole app code.
 * - Uses 75-second timeout per Textile FX v2 specification.
 */
export async function requestFirmCorridorQuote(params: {
  currency: CorridorCurrency;
  sellAmountUsdtHuman: string;
  taker: Address;
  account?: PrivateKeyAccount;
  apiKey?: string;
}): Promise<TextileFirmQuote> {
  const buySpec = CELO_MAINNET_TOKENS[params.currency];
  const sellAmount = parseUnits(params.sellAmountUsdtHuman, USDT_SPEC.decimals).toString();
  const apiKey = params.apiKey || process.env.TEXTILE_API_KEY;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const baseBody = {
    chainId: CELO_MAINNET_CHAIN_ID,
    sellToken: USDT_SPEC.address,
    buyToken: buySpec.address,
    sellAmount,
    taker: params.taker,
    includeAttribution: false,
  };

  const send = (extra: Record<string, unknown> = {}) =>
    fetch(`${TEXTILE_API_BASE}/rfq/request`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...baseBody, ...extra }),
      signal: AbortSignal.timeout(75_000),
    });

  let res = await send();
  if (res.status === 401 && !apiKey && params.account) {
    const errJson = (await res.clone().json().catch(() => ({}))) as {
      error?: { details?: { reason?: string } };
    };
    if (errJson.error?.details?.reason === "proof_of_control_required") {
      const takerProof = await signTextileTakerControl(params.account, CELO_MAINNET_CHAIN_ID);
      res = await send({ takerProof });
    }
  }

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Textile /rfq/request HTTP ${res.status}: ${errBody}`);
  }

  const json = (await res.json()) as { data: TextileFirmQuote };
  return json.data;
}

/**
 * Reports broadcast tx hash back to Textile FX v2 for reconciliation.
 */
export async function reportTextileSubmission(params: {
  rfqId: string;
  txHash: Hex;
  claimToken?: string;
  apiKey?: string;
}): Promise<{ ok: boolean; status: number }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (params.apiKey || process.env.TEXTILE_API_KEY) {
    headers.Authorization = `Bearer ${params.apiKey || process.env.TEXTILE_API_KEY}`;
  } else if (params.claimToken) {
    headers["X-Rfq-Claim"] = params.claimToken;
  }

  const res = await fetch(`${TEXTILE_API_BASE}/rfq/${params.rfqId}/submit`, {
    method: "POST",
    headers,
    body: JSON.stringify({ txHash: params.txHash }),
    signal: AbortSignal.timeout(15_000),
  });
  return { ok: res.ok, status: res.status };
}

/**
 * Executes an end-to-end tagged Textile FX swap + external local-stablecoin payout on Celo Mainnet:
 * 1. Requests firm Textile FX quote (keyless EIP-712 proof of control).
 * 2. Approves `takerPays` USDT to LimitOrderReactor (with USDT-safe approve(0) reset if non-zero).
 * 3. Verifies clock is strictly before `quote.expiresAt`.
 * 4. Appends Loops House ERC-8021 attribution suffix to `transactions.swap.data` & broadcasts.
 * 5. Reports tx hash to Textile `/v2/rfq/{rfqId}/submit`.
 * 6. Transfers bought local stablecoins directly to the external contractor recipient (tagged!).
 */
export async function executeTaggedCorridorPayout(params: {
  account: PrivateKeyAccount;
  currency: CorridorCurrency;
  sellAmountUsdtHuman: string;
  recipientAddress: Address;
  attributionCodes?: string[];
}): Promise<{
  rfqId: string;
  approvalTxHash?: Hex;
  swapTxHash: Hex;
  payoutTxHash: Hex;
  buyAmountRaw: string;
  buyAmountHuman: string;
  attributionCodes: string[];
  ripioRampUrl: string | null;
}> {
  const attr = resolveAttributionConfig();
  const codes = params.attributionCodes || attr.codes;
  const buySpec = CELO_MAINNET_TOKENS[params.currency];

  const pub = createPublicClient({
    chain: celo,
    transport: http(CELO_CONTRACTS.mainnet.rpcUrl),
  });

  const wallet = createWalletClient({
    account: params.account,
    chain: celo,
    transport: http(CELO_CONTRACTS.mainnet.rpcUrl),
  }).extend(withAttribution(codes));

  // 1. Firm quote
  const firm = await requestFirmCorridorQuote({
    currency: params.currency,
    sellAmountUsdtHuman: params.sellAmountUsdtHuman,
    taker: params.account.address,
    account: params.account,
  });

  if (firm.status !== "quoted" || !firm.quote || !firm.transactions) {
    throw new Error(`Textile returned no_quote: ${firm.reason || "unknown"}`);
  }

  const required = BigInt(firm.quote.takerPays);
  const reactor = firm.quote.reactor;

  // 2. Check standing allowance & approve with USDT-safe reset
  let approvalTxHash: Hex | undefined;
  const allowance = await pub.readContract({
    address: USDT_SPEC.address,
    abi: erc20Abi,
    functionName: "allowance",
    args: [params.account.address, reactor],
  });

  if (allowance < required) {
    if (allowance > 0n) {
      const resetHash = await wallet.sendTransaction({
        to: USDT_SPEC.address,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: "approve",
          args: [reactor, 0n],
        }),
        value: 0n,
      });
      await pub.waitForTransactionReceipt({ hash: resetHash });
    }
    const { approval } = firm.transactions;
    approvalTxHash = await wallet.sendTransaction({
      to: approval.to,
      data: approval.data,
      value: BigInt(approval.value),
    });
    await pub.waitForTransactionReceipt({ hash: approvalTxHash });
  }

  // 3. Re-check accept cutoff clock before broadcasting
  if (Date.now() >= Date.parse(firm.quote.expiresAt)) {
    throw new Error("Textile quote expired during approval — aborting broadcast");
  }

  // 4. Tag swap calldata explicitly & verify decode before sending
  const taggedSwapData = appendAttributionToCalldata(firm.transactions.swap.data, codes);
  const decodedCheck = decodeCalldataAttribution(taggedSwapData);
  if (!decodedCheck.celoDecoded) {
    throw new Error("Failed ERC-8021 attribution verification on swap calldata");
  }

  const swapTxHash = await wallet.sendTransaction({
    to: firm.transactions.swap.to,
    data: taggedSwapData,
    value: BigInt(firm.transactions.swap.value),
  });
  await pub.waitForTransactionReceipt({ hash: swapTxHash });

  // 5. Report swap hash to Textile FX
  await reportTextileSubmission({
    rfqId: firm.rfqId,
    txHash: swapTxHash,
    claimToken: firm.claimToken,
  }).catch(() => undefined);

  // 6. Transfer converted local stablecoins directly to external contractor recipient
  const buyAmountBig = BigInt(firm.quote.buyAmount);
  const payoutTxHash = await wallet.writeContract({
    address: buySpec.address,
    abi: erc20Abi,
    functionName: "transfer",
    args: [params.recipientAddress, buyAmountBig],
  });
  await pub.waitForTransactionReceipt({ hash: payoutTxHash });

  const buyAmountHuman = formatUnits(buyAmountBig, buySpec.decimals);
  return {
    rfqId: firm.rfqId,
    approvalTxHash,
    swapTxHash,
    payoutTxHash,
    buyAmountRaw: firm.quote.buyAmount,
    buyAmountHuman,
    attributionCodes: codes,
    ripioRampUrl: buildRipioRampUrl({
      currency: params.currency,
      amountHuman: buyAmountHuman,
      recipientAddress: params.recipientAddress,
    }),
  };
}
