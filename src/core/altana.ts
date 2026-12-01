import {
  CELO,
  CELO_SEPOLIA,
  createClient,
  signerFromPrivateKey,
  type Session,
  type Wallet,
} from "@altananetwork/sdk";
import {
  createPublicClient,
  erc20Abi,
  formatUnits,
  http,
  parseEther,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { celo, celoSepolia } from "viem/chains";
import { resolveAttributionConfig } from "./attribution.js";
import {
  CELO_CONTRACTS,
  CELO_MAINNET_CHAIN_ID,
  CELO_MAINNET_TOKENS,
  type CeloNetworkName,
} from "./config.js";
import type { PolicyEvaluationResult, SessionPolicySpec } from "./types.js";

export interface AltanaWalletBalances {
  walletAddress: Address;
  chainId: number;
  celoHuman: string;
  usdtHuman: string;
  usdcHuman: string;
  wBrlHuman: string;
  cNgnHuman: string;
  idrxHuman: string;
  fundedForMainnetDemo: boolean;
}

/**
 * Default onchain contract allowlist for CorridorPilot Altana sessions:
 * ONLY USDT, Textile LimitOrderReactor, and listed local payout stablecoins.
 */
export function getCorridorContractAllowlist(): Array<{ label: string; address: Address }> {
  return [
    { label: "USD₮ (Celo Mainnet)", address: CELO_MAINNET_TOKENS.USDT.address },
    {
      label: "Textile LimitOrderReactor",
      address: CELO_CONTRACTS.mainnet.textileLimitOrderReactor,
    },
    { label: "wBRL (Brazil)", address: CELO_MAINNET_TOKENS.wBRL.address },
    { label: "cNGN (Nigeria)", address: CELO_MAINNET_TOKENS.cNGN.address },
    { label: "IDRX (Indonesia)", address: CELO_MAINNET_TOKENS.IDRX.address },
    { label: "wARS (Argentina)", address: CELO_MAINNET_TOKENS.wARS.address },
    { label: "wCOP (Colombia)", address: CELO_MAINNET_TOKENS.wCOP.address },
    { label: "wMXN (Mexico)", address: CELO_MAINNET_TOKENS.wMXN.address },
  ];
}

/**
 * Creates an Altana SDK client configured for Celo Mainnet (42220) + Celo Sepolia (11142220)
 * with ERC-8021 `appCode` attribution and automatic ERC-8004 agent identity metadata.
 */
export function createCorridorAltanaClient(opts?: {
  network?: CeloNetworkName;
  appCodes?: string[];
}) {
  const network = opts?.network || "mainnet";
  const attr = resolveAttributionConfig();
  const appCode = opts?.appCodes || attr.codes;
  return createClient({
    chains: [CELO, CELO_SEPOLIA],
    defaultChainId: network === "sepolia" ? CELO_SEPOLIA.chainId : CELO.chainId,
    appCode,
    agentIdentity: {
      name: "CorridorPilot",
      description:
        "Autonomous Cross-Border Contractor Settlement Agent on Celo Mainnet (Textile FX + Altana Session Policy + x402 + Self Agent ID)",
    },
  });
}

/**
 * Derives/initializes the counterfactual Altana Smart Agentic Wallet for the given admin private key.
 * On Celo (EIP-7702), the smart wallet address matches the admin EOA and is registered in KeyStore on first execute/grant.
 */
export async function initAltanaWallet(adminPrivateKey: Hex, network: CeloNetworkName = "mainnet") {
  const client = createCorridorAltanaClient({ network });
  const signer = signerFromPrivateKey(adminPrivateKey);
  const wallet = await client.createWallet({ signer });
  return { client, signer, wallet };
}

/**
 * Reads live onchain CELO and stablecoin balances for the Altana smart wallet on Celo Mainnet.
 */
export async function readAltanaBalances(
  walletAddress: Address,
  network: CeloNetworkName = "mainnet",
): Promise<AltanaWalletBalances> {
  const pub = createPublicClient({
    chain: network === "sepolia" ? celoSepolia : celo,
    transport: http(CELO_CONTRACTS[network].rpcUrl),
  });

  const celoBal = await pub.getBalance({ address: walletAddress }).catch(() => 0n);

  if (network === "sepolia") {
    const usdcBal = await pub
      .readContract({
        address: "0x01C5C0122039549AD1493B8220cABEdD739BC44E",
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [walletAddress],
      })
      .catch(() => 0n);
    return {
      walletAddress,
      chainId: CELO_SEPOLIA.chainId,
      celoHuman: formatUnits(celoBal, 18),
      usdtHuman: "0",
      usdcHuman: formatUnits(usdcBal, 6),
      wBrlHuman: "0",
      cNgnHuman: "0",
      idrxHuman: "0",
      fundedForMainnetDemo: false,
    };
  }

  const readToken = (addr: Address) =>
    pub
      .readContract({
        address: addr,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [walletAddress],
      })
      .catch(() => 0n);

  const [usdt, usdc, wBrl, cNgn, idrx] = await Promise.all([
    readToken(CELO_MAINNET_TOKENS.USDT.address),
    readToken(CELO_MAINNET_TOKENS.USDC.address),
    readToken(CELO_MAINNET_TOKENS.wBRL.address),
    readToken(CELO_MAINNET_TOKENS.cNGN.address),
    readToken(CELO_MAINNET_TOKENS.IDRX.address),
  ]);

  const celoHuman = formatUnits(celoBal, 18);
  const usdtHuman = formatUnits(usdt, 6);

  return {
    walletAddress,
    chainId: CELO_MAINNET_CHAIN_ID,
    celoHuman,
    usdtHuman,
    usdcHuman: formatUnits(usdc, 6),
    wBrlHuman: formatUnits(wBrl, 18),
    cNgnHuman: formatUnits(cNgn, 6),
    idrxHuman: formatUnits(idrx, 2),
    fundedForMainnetDemo: Number(celoHuman) >= 0.05 && Number(usdtHuman) >= 1.0,
  };
}

/**
 * Grants a real onchain Altana session key on Celo Mainnet (or Sepolia) with:
 * - Strict contract allowlist (USDT, Textile LimitOrderReactor, corridor tokens)
 * - Daily USDT spend cap (6 decimals) + daily CELO relay-fee cap (18 decimals)
 * - Time-bounded expiry
 * - x402 token authorization (USDC + USDT)
 */
export async function grantOnchainAltanaSession(params: {
  adminPrivateKey: Hex;
  sessionPrivateKey?: Hex;
  dailyUsdtCapHuman: string;
  dailyCeloGasCapHuman?: string;
  durationSeconds?: number;
  network?: CeloNetworkName;
}): Promise<{
  session: Session;
  wallet: Wallet;
  policy: SessionPolicySpec;
}> {
  const network = params.network || "mainnet";
  const chainId = network === "sepolia" ? CELO_SEPOLIA.chainId : CELO.chainId;
  const { client, signer, wallet } = await initAltanaWallet(params.adminPrivateKey, network);
  const sessionSigner = params.sessionPrivateKey
    ? signerFromPrivateKey(params.sessionPrivateKey)
    : undefined;

  const allowlist = getCorridorContractAllowlist();
  const dailyUsdtCapRaw = parseUnits(params.dailyUsdtCapHuman, 6);
  const dailyCeloGasCapHuman = params.dailyCeloGasCapHuman || "0.2";
  const dailyCeloGasCapRaw = parseEther(dailyCeloGasCapHuman);
  const expirySec = Math.floor(Date.now() / 1000) + (params.durationSeconds || 86_400);

  const session = await client.grantSession({
    wallet,
    signer,
    ...(sessionSigner ? { sessionSigner } : {}),
    chainId,
    permissions: {
      calls: allowlist.map((c) => ({ to: c.address })),
      spend: [
        { token: CELO_MAINNET_TOKENS.USDT.address, limit: dailyUsdtCapRaw, period: "day" },
        { limit: dailyCeloGasCapRaw, period: "day" },
      ],
    },
    expiry: expirySec,
    x402Tokens:
      network === "mainnet"
        ? [CELO_MAINNET_TOKENS.USDC.address, CELO_MAINNET_TOKENS.USDT.address]
        : ["0x01C5C0122039549AD1493B8220cABEdD739BC44E"],
  });

  const policy: SessionPolicySpec = {
    id: `sess_${session.keyHash.slice(2, 12)}`,
    walletAddress: wallet.address,
    sessionPublicKey: session.publicKey,
    chainId,
    dailyUsdtCapRaw: dailyUsdtCapRaw.toString(),
    dailyUsdtCapHuman: params.dailyUsdtCapHuman,
    dailyUsdtSpentRaw: "0",
    dailyUsdtSpentHuman: "0",
    dailyCeloGasCapHuman,
    allowedContracts: allowlist,
    x402EnabledTokens: network === "mainnet" ? ["USDC", "USDT"] : ["USDC"],
    expiresAt: new Date(expirySec * 1000).toISOString(),
    status: "active",
    grantTxHash: session.transactionHash,
    mode: "onchain",
  };

  return { session, wallet, policy };
}

/**
 * Revokes an Altana session key onchain in one transaction via KeyStore.
 * Immediately after confirmation, the agent's next execute reverts at the validator.
 */
export async function revokeOnchainAltanaSession(params: {
  adminPrivateKey: Hex;
  session: Session | Hex;
  network?: CeloNetworkName;
}) {
  const network = params.network || "mainnet";
  const { client, signer, wallet } = await initAltanaWallet(params.adminPrivateKey, network);
  const result = await client.revokeSession({
    wallet,
    signer,
    session: params.session,
  });
  return result;
}

/**
 * Deterministic mirror of Altana's onchain session policy validator.
 * Used both as a pre-flight safety guard before broadcasting on mainnet
 * AND to demonstrate exact spend-cap, allowlist, expiry, and revoke enforcement locally.
 */
export class AltanaSessionPolicyGuard {
  private policy: SessionPolicySpec;

  constructor(initial: SessionPolicySpec) {
    this.policy = { ...initial };
  }

  getPolicy(): SessionPolicySpec {
    return {
      ...this.policy,
      allowedContracts: [...this.policy.allowedContracts],
      x402EnabledTokens: [...this.policy.x402EnabledTokens],
    };
  }

  evaluateCall(params: {
    targetContract: Address;
    usdtSpendRaw: bigint;
    nowMs?: number;
  }): PolicyEvaluationResult {
    const now = params.nowMs ?? Date.now();
    if (this.policy.status === "revoked") {
      return {
        allowed: false,
        reasonCode: "SESSION_REVOKED",
        message:
          "Altana KeyStore validation failed: session key has been revoked onchain. Agent execution halted.",
      };
    }

    if (now >= Date.parse(this.policy.expiresAt)) {
      this.policy.status = "expired";
      return {
        allowed: false,
        reasonCode: "SESSION_EXPIRED",
        message: `Altana KeyStore validation failed: session key expired at ${this.policy.expiresAt}.`,
      };
    }

    const targetLower = params.targetContract.toLowerCase();
    const isAllowedTarget = this.policy.allowedContracts.some(
      (c) => c.address.toLowerCase() === targetLower,
    );
    if (!isAllowedTarget) {
      return {
        allowed: false,
        reasonCode: "CONTRACT_NOT_ALLOWLISTED",
        message: `Altana policy revert: target contract ${params.targetContract} is not in the session allowlist.`,
      };
    }

    const cap = BigInt(this.policy.dailyUsdtCapRaw);
    const spent = BigInt(this.policy.dailyUsdtSpentRaw);
    const remaining = cap > spent ? cap - spent : 0n;

    if (spent + params.usdtSpendRaw > cap) {
      return {
        allowed: false,
        reasonCode: "SPEND_CAP_EXCEEDED",
        message: `Altana spend_limit_exceeded: requested ${formatUnits(params.usdtSpendRaw, 6)} USDT exceeds remaining daily cap of ${formatUnits(remaining, 6)} USDT (${this.policy.dailyUsdtCapHuman} USDT/day limit).`,
        remainingDailyUsdtHuman: formatUnits(remaining, 6),
      };
    }

    return {
      allowed: true,
      reasonCode: "OK",
      message: "Call satisfies Altana session contract allowlist, expiry, and daily USDT spend cap.",
      remainingDailyUsdtHuman: formatUnits(cap - (spent + params.usdtSpendRaw), 6),
    };
  }

  recordSpend(usdtSpendRaw: bigint): SessionPolicySpec {
    const nextSpent = BigInt(this.policy.dailyUsdtSpentRaw) + usdtSpendRaw;
    this.policy.dailyUsdtSpentRaw = nextSpent.toString();
    this.policy.dailyUsdtSpentHuman = formatUnits(nextSpent, 6);
    return this.getPolicy();
  }

  revoke(revokeTxHash?: Hex): SessionPolicySpec {
    this.policy.status = "revoked";
    if (revokeTxHash) this.policy.revokeTxHash = revokeTxHash;
    return this.getPolicy();
  }

  regrant(params: {
    dailyUsdtCapHuman: string;
    durationSeconds?: number;
    grantTxHash?: Hex;
    mode?: "onchain" | "local-simulation";
  }): SessionPolicySpec {
    const capRaw = parseUnits(params.dailyUsdtCapHuman, 6);
    const expiryMs = Date.now() + (params.durationSeconds ?? 86_400) * 1000;
    this.policy = {
      ...this.policy,
      id: `sess_${Math.random().toString(16).slice(2, 12)}`,
      dailyUsdtCapRaw: capRaw.toString(),
      dailyUsdtCapHuman: params.dailyUsdtCapHuman,
      dailyUsdtSpentRaw: "0",
      dailyUsdtSpentHuman: "0",
      expiresAt: new Date(expiryMs).toISOString(),
      status: "active",
      grantTxHash: params.grantTxHash,
      revokeTxHash: undefined,
      mode: params.mode ?? this.policy.mode,
    };
    return this.getPolicy();
  }
}
