import {
  CELO,
  CELO_SEPOLIA,
  decodeErc8004AgentUri,
  encodeErc8004AgentUri,
  erc8004AgentCount,
  erc8004RegisterPermissions,
  erc8004Registry,
  getErc8004Agent,
  registerErc8004Agent,
  setErc8004AgentUri,
  withErc8004Registration,
  type Erc8004RegistrationFile,
} from "@altananetwork/sdk";
import { parseAbi, type Address } from "viem";
import { CORRIDOR_CURRENCIES, type CeloNetworkName } from "./config.js";

export const ERC8004_IDENTITY_ABI = parseAbi([
  "function register(string agentURI) external returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI) external",
  "function ownerOf(uint256 tokenId) external view returns (address)",
  "function tokenURI(uint256 tokenId) external view returns (string)",
  "function balanceOf(address owner) external view returns (uint256)",
]);

/**
 * Builds an EIP-8004 v1 registration file for CorridorPilot matching `@altananetwork/sdk`'s
 * `Erc8004RegistrationFile` schema (self-verifying once phase 2 binds `registrations`).
 */
export function buildErc8004RegistrationJson(params: {
  baseUrl: string;
  altanaWallet: Address;
  attributionCodes: string[];
  selfAgentId?: number | null;
  existingAgentId?: number | null;
  chainId?: number;
}): Erc8004RegistrationFile {
  const base = params.baseUrl.replace(/\/$/, "");
  const chainId = params.chainId || CELO.chainId;
  const registry = erc8004Registry(chainId);

  const file: Erc8004RegistrationFile = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "CorridorPilot",
    description: `Autonomous Cross-Border Contractor Settlement Agent on Celo Mainnet — Textile FX (${CORRIDOR_CURRENCIES.join("/")}) + Altana Smart Agentic Wallet + x402 + Self Agent ID. Attribution: ${params.attributionCodes.join(",")}.`,
    services: [
      { name: "web", endpoint: base },
      { name: "x402-quote-api", endpoint: `${base}/api/x402/corridor-quote`, version: "2" },
      { name: "corridor-settlement-api", endpoint: `${base}/api/invoices/settle`, version: "1" },
      {
        name: "altana-keystore-wallet",
        endpoint: `https://explorer.altana.network/wallet/${params.altanaWallet}`,
      },
      ...(params.selfAgentId
        ? [
            {
              name: "self-agent-id",
              endpoint: `https://agent-api.self.xyz/api/agent/info/42220/${params.selfAgentId}`,
            },
          ]
        : []),
    ],
    registrations: params.existingAgentId
      ? [
          {
            agentId: params.existingAgentId,
            agentRegistry: `eip155:${chainId}:${registry}`,
          },
        ]
      : [],
  };

  return file;
}

export function encodeCorridorAgentUri(file: Erc8004RegistrationFile): string {
  return encodeErc8004AgentUri(file);
}

export function decodeCorridorAgentUri(uri: string): Erc8004RegistrationFile {
  return decodeErc8004AgentUri(uri);
}

export async function inspectErc8004Status(params: {
  walletAddress: Address;
  knownAgentId?: bigint | null;
  network?: CeloNetworkName;
}) {
  const network = params.network || "mainnet";
  const netConfig = network === "sepolia" ? CELO_SEPOLIA : CELO;
  const registry = erc8004Registry(netConfig.chainId);

  const ownedCount = await erc8004AgentCount(netConfig, params.walletAddress).catch(() => 0n);

  const envAgentId =
    params.knownAgentId ??
    (process.env.ERC8004_AGENT_ID && /^\d+$/.test(process.env.ERC8004_AGENT_ID)
      ? BigInt(process.env.ERC8004_AGENT_ID)
      : null);

  let agentRecord: { owner: Address; agentUri: string } | null = null;
  if (envAgentId !== null) {
    agentRecord = await getErc8004Agent(netConfig, envAgentId).catch(() => null);
  }

  let decodedMetadata: Erc8004RegistrationFile | null = null;
  if (agentRecord?.agentUri?.startsWith("data:application/json;base64,")) {
    try {
      decodedMetadata = decodeErc8004AgentUri(agentRecord.agentUri);
    } catch {
      decodedMetadata = null;
    }
  }

  return {
    network,
    chainId: netConfig.chainId,
    registryAddress: registry,
    walletAddress: params.walletAddress,
    walletIdentityNftBalance: ownedCount.toString(),
    registered: ownedCount > 0n,
    agentId: envAgentId !== null ? envAgentId.toString() : null,
    agentOwner: agentRecord?.owner ?? null,
    agentUri: agentRecord?.agentUri ?? null,
    decodedMetadata,
    scanUrl:
      envAgentId !== null
        ? `https://8004scan.io/agents/celo/${envAgentId.toString()}`
        : `https://8004scan.io/`,
  };
}

export {
  erc8004AgentCount,
  erc8004RegisterPermissions,
  erc8004Registry,
  getErc8004Agent,
  registerErc8004Agent,
  setErc8004AgentUri,
  withErc8004Registration,
};
