import {
  codeFromRepo,
  fromDataSuffix,
  toDataSuffix,
  verifyTx,
  withAttribution,
} from "@celo/attribution-tags";
import { parseAttribution } from "@altananetwork/sdk";
import { concat, type Hex } from "viem";

export interface AttributionConfig {
  githubRepo: string;
  appCode: string;
  loopsCode: string;
  derivedRepoCode: string;
  codes: string[];
  dataSuffix: Hex;
  matchesRepo: boolean;
}

const VALID_CODE_RE = /^[a-z0-9_]{1,32}$/;

export function validateAttributionCode(code: string): string {
  const normalized = code.trim().toLowerCase();
  if (!VALID_CODE_RE.test(normalized)) {
    throw new Error(
      `Invalid ERC-8021 attribution code "${code}": must match /^[a-z0-9_]{1,32}$/`,
    );
  }
  return normalized;
}

/**
 * Resolves and validates CorridorPilot's ERC-8021 attribution configuration.
 * - Derives deterministic `celo_<12hex>` code from GITHUB_REPO via `@celo/attribution-tags`.
 * - If LOOPS_ATTRIBUTION_CODE is configured (and not a placeholder), includes it and verifies repo match.
 * - Never injects platform codes like `minipay` or `proofofship` (respecting Celo's layering rule).
 */
export function resolveAttributionConfig(overrides?: {
  githubRepo?: string;
  appCode?: string;
  loopsCode?: string;
}): AttributionConfig {
  const githubRepo = (
    overrides?.githubRepo ||
    process.env.GITHUB_REPO ||
    "beaaan/corridor-pilot"
  ).trim();
  const appCode = validateAttributionCode(
    overrides?.appCode || process.env.APP_ATTRIBUTION_CODE || "corridor_pilot",
  );
  const derivedRepoCode = codeFromRepo(githubRepo);

  const rawLoops = (overrides?.loopsCode || process.env.LOOPS_ATTRIBUTION_CODE || "").trim();
  const loopsCode =
    rawLoops && rawLoops !== "celo_pending_enroll"
      ? validateAttributionCode(rawLoops)
      : derivedRepoCode;

  const codes = Array.from(new Set([appCode, loopsCode]));
  const dataSuffix = toDataSuffix(codes) as Hex;

  return {
    githubRepo,
    appCode,
    loopsCode,
    derivedRepoCode,
    codes,
    dataSuffix,
    matchesRepo: loopsCode === derivedRepoCode,
  };
}

/**
 * Appends ERC-8021 attribution suffix to raw transaction calldata (e.g., Textile FX `transactions.swap.data`).
 * Guards against double-tagging if a Schema 0 suffix is already present.
 */
export function appendAttributionToCalldata(calldata: Hex, codes: string | string[]): Hex {
  const existing = fromDataSuffix(calldata);
  if (existing && existing.codes.length > 0) {
    const incoming = Array.isArray(codes) ? codes : [codes];
    const allPresent = incoming.every((c) => existing.codes.includes(c));
    if (allPresent) return calldata;
  }
  const suffix = toDataSuffix(codes) as Hex;
  return concat([calldata, suffix]);
}

/**
 * Decodes ERC-8021 attribution codes from calldata using both Celo's SDK and Altana's parser.
 */
export function decodeCalldataAttribution(data: Hex): {
  celoDecoded: { codes: string[]; schemaId: number } | null;
  altanaDecoded: { codes: string[] } | null;
} {
  const celoDecoded = fromDataSuffix(data);
  let altanaDecoded: { codes: string[] } | null = null;
  try {
    const parsed = parseAttribution(data);
    if (parsed && Array.isArray(parsed.codes)) {
      altanaDecoded = { codes: parsed.codes };
    }
  } catch {
    altanaDecoded = null;
  }
  return { celoDecoded, altanaDecoded };
}

/**
 * Verifies an onchain Celo transaction hash carries our expected ERC-8021 attribution tag.
 * Works for plain EOAs, ERC-4337 smart accounts, and Altana EIP-7702 relayed intents.
 */
export async function verifyOnchainAttribution(params: {
  client: Parameters<typeof verifyTx>[0]["client"];
  hash: Hex;
  expectedCode?: string;
}) {
  const decoded = await verifyTx({
    client: params.client,
    hash: params.hash,
  });
  const matched = Boolean(
    decoded &&
      (!params.expectedCode || decoded.codes.includes(params.expectedCode)),
  );
  return {
    hash: params.hash,
    tagged: Boolean(decoded),
    matchedExpectedCode: matched,
    decoded,
  };
}

export { codeFromRepo, fromDataSuffix, toDataSuffix, withAttribution };
