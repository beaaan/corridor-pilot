import { SelfAgentVerifier } from "@selfxyz/agent-sdk";
import { CELO_CONTRACTS, type CeloNetworkName } from "./config.js";

export interface SelfAgentInfoRecord {
  agentId: number;
  chainId: number;
  agentAddress: string;
  isVerified: boolean;
  hasHumanProof: boolean;
  isProofFresh: boolean;
  proofExpiresAt?: string;
  verificationStrength?: number;
  strengthLabel?: string;
  credentials?: {
    nationality: string | null;
    olderThan: number;
    ofac: boolean[];
  };
  network: string;
}

export interface SelfVerificationOutcome {
  allowed: boolean;
  mode: "cryptographic-signature" | "registry-lookup" | "unverified-rejected";
  agentId?: number;
  agentAddress?: string;
  strengthLabel?: string;
  isProofFresh?: boolean;
  reason: string;
  httpStatus: 200 | 403;
}

/**
 * Fetches live onchain-indexed Self Agent ID proof metadata from Self's official API:
 * `GET https://agent-api.self.xyz/api/agent/info/<chainId>/<agentId>`
 */
export async function fetchSelfAgentInfo(
  agentId: number,
  network: CeloNetworkName = "mainnet",
): Promise<SelfAgentInfoRecord | null> {
  const chainId = network === "sepolia" ? 11142220 : 42220;
  const url = `${CELO_CONTRACTS[network].selfAgentApiUrl}/api/agent/info/${chainId}/${agentId}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return (await res.json()) as SelfAgentInfoRecord;
  } catch {
    return null;
  }
}

/**
 * Builds a SelfAgentVerifier instance configured for Celo Mainnet or Sepolia.
 */
export function createSelfVerifier(opts?: {
  network?: CeloNetworkName;
  sybilLimit?: number;
  requireAge?: number;
}) {
  const network = opts?.network === "sepolia" ? "testnet" : "mainnet";
  const sybilLimit =
    opts?.sybilLimit ?? Number(process.env.SELF_SYBIL_LIMIT ?? "0");
  const requireAge =
    opts?.requireAge ?? Number(process.env.SELF_REQUIRE_AGE ?? "0");

  let builder = SelfAgentVerifier.create()
    .network(network)
    .sybilLimit(sybilLimit);
  if (requireAge > 0) {
    builder = builder.requireAge(requireAge);
  }
  return builder.build();
}

/**
 * Identity-gated service authorization check (Self Agent ID Track core requirement):
 * 1. If `x-self-agent-signature` + `x-self-agent-timestamp` headers are provided,
 *    cryptographically verifies the EXACT RAW request body (never re-serialized JSON!)
 *    via `SelfAgentVerifier.verify()`.
 * 2. Otherwise, if `x-self-agent-id` is supplied for registry-read verification,
 *    queries `agent-api.self.xyz/api/agent/info/42220/<agentId>` and enforces
 *    `isVerified && hasHumanProof && isProofFresh`.
 * 3. Any missing, invalid, expired, or unverified agent is explicitly rejected with HTTP 403.
 */
export async function verifySelfAgentAccess(params: {
  method: string;
  url: string;
  rawBody: string;
  signature?: string | null;
  timestamp?: string | null;
  agentIdHeader?: string | null;
  network?: CeloNetworkName;
}): Promise<SelfVerificationOutcome> {
  const network = params.network || "mainnet";

  // Path 1: Full cryptographic Self Agent signature check over exact raw body
  if (params.signature && params.timestamp) {
    try {
      const verifier = createSelfVerifier({ network });
      const result = await verifier.verify({
        signature: params.signature,
        timestamp: params.timestamp,
        method: params.method,
        url: params.url,
        body: params.rawBody,
      });

      if (result.valid) {
        return {
          allowed: true,
          mode: "cryptographic-signature",
          agentId: typeof result.agentId === "number" ? result.agentId : undefined,
          agentAddress: result.agentAddress,
          isProofFresh: true,
          reason: "Verified human-backed Self Agent ID cryptographic signature.",
          httpStatus: 200,
        };
      }
      return {
        allowed: false,
        mode: "unverified-rejected",
        reason: `Self Agent ID signature rejected: ${result.error || "invalid_signature"}`,
        httpStatus: 403,
      };
    } catch (err) {
      return {
        allowed: false,
        mode: "unverified-rejected",
        reason: `Self Agent ID verification error: ${err instanceof Error ? err.message : String(err)}`,
        httpStatus: 403,
      };
    }
  }

  // Path 2: Live onchain registry lookup via official Self Agent ID REST API
  if (params.agentIdHeader && /^\d+$/.test(params.agentIdHeader.trim())) {
    const idNum = Number(params.agentIdHeader.trim());
    const info = await fetchSelfAgentInfo(idNum, network);
    if (info && info.isVerified && info.hasHumanProof && info.isProofFresh) {
      return {
        allowed: true,
        mode: "registry-lookup",
        agentId: info.agentId,
        agentAddress: info.agentAddress,
        strengthLabel: info.strengthLabel || "passport",
        isProofFresh: info.isProofFresh,
        reason: `Verified human-backed Self Agent #${info.agentId} (${info.strengthLabel || "passport"}, proof fresh until ${info.proofExpiresAt || "active"}).`,
        httpStatus: 200,
      };
    }
    return {
      allowed: false,
      mode: "unverified-rejected",
      agentId: idNum,
      reason: `Self Agent #${idNum} is not verified or human proof is missing/expired on Celo ${network}.`,
      httpStatus: 403,
    };
  }

  // Path 3: Unverified / anonymous agent — turned away!
  return {
    allowed: false,
    mode: "unverified-rejected",
    reason:
      "Unverified agent rejected: valid Self Agent ID proof (x-self-agent-signature + x-self-agent-timestamp or verified x-self-agent-id) is required to access CorridorPilot settlement.",
    httpStatus: 403,
  };
}
