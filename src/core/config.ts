import type { Address } from "viem";

export type CeloNetworkName = "mainnet" | "sepolia";

export type CorridorCurrency = "cNGN" | "IDRX" | "wBRL" | "wARS" | "wMXN" | "wCOP";

export interface TokenSpec {
  symbol: string;
  name: string;
  address: Address;
  decimals: number;
  country?: string;
  countryCode?: string;
  flag?: string;
  transferMethod?: "eip3009" | "permit2" | "erc20";
  eip712Domain?: {
    name: string;
    version: string;
  };
  ripioRampToken?: string;
  corridorListed?: boolean;
}

export const CELO_MAINNET_CHAIN_ID = 42220;
export const CELO_SEPOLIA_CHAIN_ID = 11142220;

export const CELO_CONTRACTS = {
  mainnet: {
    chainId: CELO_MAINNET_CHAIN_ID,
    caip2: "eip155:42220" as const,
    rpcUrl: process.env.CELO_RPC_URL || "https://forno.celo.org",
    explorerUrl: "https://celoscan.io",
    erc8004IdentityRegistry: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" as Address,
    erc8004ReputationRegistry: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63" as Address,
    altanaKeyStore: "0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c" as Address,
    altanaKeyStoreController: "0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6" as Address,
    altanaRelayUrl: "https://relay.altana.network",
    textileApiUrl: process.env.TEXTILE_API_URL || "https://api.textilecredit.com/v2",
    textileLimitOrderReactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3" as Address,
    x402FacilitatorUrl: "https://api.x402.celo.org",
    selfAgentApiUrl: "https://agent-api.self.xyz",
    permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address,
  },
  sepolia: {
    chainId: CELO_SEPOLIA_CHAIN_ID,
    caip2: "eip155:11142220" as const,
    rpcUrl: process.env.CELO_SEPOLIA_RPC_URL || "https://forno.celo-sepolia.celo-testnet.org",
    explorerUrl: "https://celo-sepolia.blockscout.com",
    erc8004IdentityRegistry: "0x8004A818BFB912233c491871b3d84c89A494BD9e" as Address,
    erc8004ReputationRegistry: "0x8004B663056A597Dffe9eCcC1965A193B7388713" as Address,
    altanaRelayUrl: "https://relay.altana.network",
    x402FacilitatorUrl: "https://api.x402.sepolia.celo.org",
    selfAgentApiUrl: "https://agent-api.self.xyz",
    permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address,
  },
} as const;

/**
 * Authoritative Celo Mainnet token registry verified directly against
 * Loops House Agents Open for Business + x402.celo.org/skill.md + Textile FX v2.
 * WARNING: Never use the 18-decimal USDT/USAT fee-currency adapters!
 */
export const CELO_MAINNET_TOKENS: Record<string, TokenSpec> = {
  USDT: {
    symbol: "USDT",
    name: "Tether USD",
    address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
    decimals: 6,
    transferMethod: "eip3009",
    eip712Domain: { name: "Tether USD", version: "1" },
  },
  USDC: {
    symbol: "USDC",
    name: "USD Coin",
    address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C",
    decimals: 6,
    transferMethod: "eip3009",
    eip712Domain: { name: "USDC", version: "2" },
  },
  USAT: {
    symbol: "USAT",
    name: "Tether America USD",
    address: "0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771",
    decimals: 6,
    transferMethod: "eip3009",
    eip712Domain: { name: "Tether America USD", version: "1" },
  },
  wBRL: {
    symbol: "wBRL",
    name: "Real Brasileiro (Ripio wFIAT)",
    address: "0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0",
    decimals: 18,
    country: "Brazil",
    countryCode: "BR",
    flag: "BR",
    transferMethod: "permit2",
    eip712Domain: { name: "Real Brasileño", version: "1" },
    ripioRampToken: "WBRL",
    corridorListed: true,
  },
  cNGN: {
    symbol: "cNGN",
    name: "Compliant Naira",
    address: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f",
    decimals: 6,
    country: "Nigeria",
    countryCode: "NG",
    flag: "NG",
    transferMethod: "permit2",
    eip712Domain: { name: "cNGN", version: "1" },
    corridorListed: true,
  },
  IDRX: {
    symbol: "IDRX",
    name: "Indonesian Rupiah Token",
    address: "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22",
    decimals: 2,
    country: "Indonesia",
    countryCode: "ID",
    flag: "ID",
    transferMethod: "erc20",
    corridorListed: true,
  },
  wARS: {
    symbol: "wARS",
    name: "Peso Argentino (Ripio wFIAT)",
    address: "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D",
    decimals: 18,
    country: "Argentina",
    countryCode: "AR",
    flag: "AR",
    transferMethod: "permit2",
    eip712Domain: { name: "Peso Argentino", version: "1" },
    ripioRampToken: "WARS",
    corridorListed: true,
  },
  wCOP: {
    symbol: "wCOP",
    name: "Peso Colombiano (Ripio wFIAT)",
    address: "0x8a1D45e102e886510e891d2Ec656a708991e2D76",
    decimals: 18,
    country: "Colombia",
    countryCode: "CO",
    flag: "CO",
    transferMethod: "permit2",
    eip712Domain: { name: "Peso Colombiano", version: "1" },
    ripioRampToken: "WCOP",
    corridorListed: true,
  },
  wMXN: {
    symbol: "wMXN",
    name: "Peso Mexicano (Ripio wFIAT)",
    address: "0x337E7456B420bD3481e7FA61fA9850343d610d34",
    decimals: 18,
    country: "Mexico",
    countryCode: "MX",
    flag: "MX",
    transferMethod: "permit2",
    eip712Domain: { name: "Peso Mexicano", version: "1" },
    ripioRampToken: "WMXN",
    corridorListed: true,
  },
};

export const CELO_SEPOLIA_TOKENS: Record<string, TokenSpec> = {
  USDC: {
    symbol: "USDC",
    name: "USD Coin (Celo Sepolia)",
    address: "0x01C5C0122039549AD1493B8220cABEdD739BC44E",
    decimals: 6,
    transferMethod: "eip3009",
    eip712Domain: { name: "USDC", version: "2" },
  },
};

export const CORRIDOR_CURRENCIES: CorridorCurrency[] = [
  "wBRL",
  "cNGN",
  "IDRX",
  "wARS",
  "wCOP",
  "wMXN",
];

/**
 * Generates a Ripio wFIAT off-ramp deep link for Latin American contractor recipients.
 */
export function buildRipioRampUrl(params: {
  currency: CorridorCurrency;
  amountHuman: string;
  recipientAddress: Address;
}): string | null {
  const spec = CELO_MAINNET_TOKENS[params.currency];
  if (!spec?.ripioRampToken || !spec.countryCode) return null;
  const amountNum = Math.max(1, Math.floor(Number(params.amountHuman) || 1));
  const url = new URL("https://ramp.ripio.com/");
  url.searchParams.set("country", spec.countryCode);
  url.searchParams.set("chain", String(CELO_MAINNET_CHAIN_ID));
  url.searchParams.set("token", spec.ripioRampToken);
  url.searchParams.set("amount", String(amountNum));
  url.searchParams.set("address", params.recipientAddress);
  return url.toString();
}

export function getActiveNetwork(): CeloNetworkName {
  return process.env.CELO_NETWORK === "sepolia" ? "sepolia" : "mainnet";
}

export function getCeloScanTxUrl(hash: string, network: CeloNetworkName = "mainnet"): string {
  const base = CELO_CONTRACTS[network].explorerUrl;
  return `${base}/tx/${hash}`;
}
