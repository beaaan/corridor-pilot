import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { getAddress, type Address } from "viem";
import {
  CELO_CONTRACTS,
  CELO_MAINNET_TOKENS,
  CELO_SEPOLIA_TOKENS,
  type CeloNetworkName,
} from "./config.js";

export interface X402SupportedSnapshot {
  facilitatorUrl: string;
  network: string;
  reachable: boolean;
  apiKeyConfigured: boolean;
  supportedSymbols: string[];
  defaultAsset?: string;
}

/**
 * Creates the Celo hosted x402 v2 facilitator client (`api.x402.celo.org` on mainnet,
 * `api.x402.sepolia.celo.org` on testnet), injecting X-API-Key when configured.
 */
export function createCeloFacilitatorClient(network: CeloNetworkName = "mainnet") {
  const url = CELO_CONTRACTS[network].x402FacilitatorUrl;
  const apiKey = process.env.X402_API_KEY?.trim();

  return new HTTPFacilitatorClient({
    url,
    ...(apiKey
      ? {
          createAuthHeaders: async () => {
            const h = { "X-API-Key": apiKey };
            return { verify: h, settle: h, supported: h };
          },
        }
      : {}),
  });
}

/**
 * Probes Celo's live x402 facilitator `/supported` endpoint.
 */
export async function probeX402Facilitator(
  network: CeloNetworkName = "mainnet",
): Promise<X402SupportedSnapshot> {
  const url = CELO_CONTRACTS[network].x402FacilitatorUrl;
  const apiKeyConfigured = Boolean(process.env.X402_API_KEY?.trim());
  try {
    const res = await fetch(`${url}/supported`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      return {
        facilitatorUrl: url,
        network: CELO_CONTRACTS[network].caip2,
        reachable: false,
        apiKeyConfigured,
        supportedSymbols: [],
      };
    }
    const json = (await res.json()) as {
      kinds?: Array<{
        network: string;
        extra?: {
          defaultAsset?: { symbol: string };
          supportedAssets?: Array<{ symbol: string }>;
        };
      }>;
    };
    const kind = json.kinds?.[0];
    return {
      facilitatorUrl: url,
      network: kind?.network || CELO_CONTRACTS[network].caip2,
      reachable: true,
      apiKeyConfigured,
      supportedSymbols: (kind?.extra?.supportedAssets || []).map((a) => a.symbol),
      defaultAsset: kind?.extra?.defaultAsset?.symbol,
    };
  } catch {
    return {
      facilitatorUrl: url,
      network: CELO_CONTRACTS[network].caip2,
      reachable: false,
      apiKeyConfigured,
      supportedSymbols: [],
    };
  }
}

/**
 * Builds spec-compliant x402 v2 route pricing configuration for Celo Mainnet / Sepolia.
 * - Explicitly names asset addresses and EIP-712 domains (NEVER uses bare "$0.01" strings on Celo!).
 * - Supports BOTH EIP-3009 USD stablecoins (USDC, USDT) AND Permit2 local currencies (wBRL, cNGN).
 */
export function buildCorridorX402Routes(params: {
  payTo: Address;
  network?: CeloNetworkName;
}) {
  const network = params.network || "mainnet";
  const caip2 = CELO_CONTRACTS[network].caip2;
  const payTo = getAddress(params.payTo);

  if (network === "sepolia") {
    const usdc = CELO_SEPOLIA_TOKENS.USDC;
    return {
      "GET /api/x402/corridor-quote": {
        accepts: [
          {
            scheme: "exact" as const,
            network: caip2,
            payTo,
            price: {
              amount: "10000", // 0.01 USDC (6 decimals)
              asset: getAddress(usdc.address),
              extra: {
                name: usdc.eip712Domain!.name,
                version: usdc.eip712Domain!.version,
              },
            },
          },
        ],
        description:
          "Paid Celo Textile FX corridor quote & verified settlement attestation (0.01 USDC on Celo Sepolia)",
      },
    };
  }

  const usdc = CELO_MAINNET_TOKENS.USDC;
  const usdt = CELO_MAINNET_TOKENS.USDT;
  const wbrl = CELO_MAINNET_TOKENS.wBRL;

  return {
    "GET /api/x402/corridor-quote": {
      accepts: [
        {
          scheme: "exact" as const,
          network: caip2,
          payTo,
          price: {
            amount: "10000", // 0.01 USDC (6 decimals, EIP-3009)
            asset: getAddress(usdc.address),
            extra: {
              name: usdc.eip712Domain!.name,
              version: usdc.eip712Domain!.version,
            },
          },
        },
        {
          scheme: "exact" as const,
          network: caip2,
          payTo,
          price: {
            amount: "10000", // 0.01 USDT (6 decimals, EIP-3009 — MUST use "Tether USD", v1)
            asset: getAddress(usdt.address),
            extra: {
              name: usdt.eip712Domain!.name,
              version: usdt.eip712Domain!.version,
            },
          },
        },
        {
          scheme: "exact" as const,
          network: caip2,
          payTo,
          price: {
            amount: "55000000000000000", // 0.055 wBRL (~$0.01, 18 decimals, Permit2!)
            asset: getAddress(wbrl.address),
            extra: {
              name: wbrl.eip712Domain!.name,
              version: wbrl.eip712Domain!.version,
              assetTransferMethod: "permit2",
            },
          },
        },
      ],
      description:
        "Paid Textile FX Corridor Quote & Contractor Settlement Attestation (accepts USDC, USDT, or local wBRL via Celo x402 Facilitator)",
    },
  };
}

/**
 * Instantiates the official `@x402/hono` v2 paymentMiddleware connected to Celo's native facilitator.
 */
export function createCorridorX402Middleware(params: {
  payTo: Address;
  network?: CeloNetworkName;
}) {
  const network = params.network || "mainnet";
  const facilitator = createCeloFacilitatorClient(network);
  const server = new x402ResourceServer(facilitator);
  server.register("eip155:*", new ExactEvmScheme());
  const routes = buildCorridorX402Routes({ payTo: params.payTo, network });
  return {
    middleware: paymentMiddleware(routes, server),
    routes,
    server,
  };
}
