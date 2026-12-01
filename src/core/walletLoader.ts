import fs from "node:fs";
import path from "node:path";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export interface LoadedWalletConfig {
  adminPrivateKey?: Hex;
  sessionPrivateKey?: Hex;
  adminAddress: Address;
  altanaWalletAddress: Address;
  sessionAddress: Address;
  sellerPayToAddress: Address;
  defaultContractorRecipient: Address;
  source: "env" | "local-burner" | "ephemeral-readonly";
}

interface BurnerFileShape {
  adminPrivateKey?: Hex;
  sessionPrivateKey?: Hex;
  recipientPrivateKey?: Hex;
  adminAddress?: Address;
  altanaWalletAddress?: Address;
  sessionAddress?: Address;
  recipientAddress?: Address;
}

const DEFAULT_FALLBACK_ADMIN: Address = "0xCAB0f2AEC22484F18Fa8F31B6917AF87eeB5904a";
const DEFAULT_FALLBACK_SESSION: Address = "0x995500531d378327617ceaB17a860D1f787612c0";
const DEFAULT_FALLBACK_RECIPIENT: Address = "0x4b1e1e01FceBA616031AFB07ff5183330dB244B5";

/**
 * Loads wallet keys from environment variables or a local out-of-repo burner file.
 * Never logs or exposes private keys in public config summaries.
 */
export function loadWalletConfig(): LoadedWalletConfig {
  const envAdminKey = process.env.ADMIN_PRIVATE_KEY as Hex | undefined;
  const envSessionKey = process.env.SESSION_PRIVATE_KEY as Hex | undefined;

  if (envAdminKey && envAdminKey.startsWith("0x") && envAdminKey.length === 66) {
    const adminAcc = privateKeyToAccount(envAdminKey);
    const sessionAcc =
      envSessionKey && envSessionKey.startsWith("0x") && envSessionKey.length === 66
        ? privateKeyToAccount(envSessionKey)
        : adminAcc;
    return {
      adminPrivateKey: envAdminKey,
      sessionPrivateKey: envSessionKey || envAdminKey,
      adminAddress: adminAcc.address,
      altanaWalletAddress: adminAcc.address,
      sessionAddress: sessionAcc.address,
      sellerPayToAddress:
        (process.env.SELLER_PAY_TO_ADDRESS as Address | undefined) || adminAcc.address,
      defaultContractorRecipient:
        (process.env.DEFAULT_CONTRACTOR_RECIPIENT as Address | undefined) ||
        DEFAULT_FALLBACK_RECIPIENT,
      source: "env",
    };
  }

  // Check out-of-repo local burner path (never committed to git)
  const candidatePaths = [
    process.env.BURNER_WALLET_PATH,
    path.resolve(process.cwd(), "../../.wallets/celo-burner.json"),
  ].filter(Boolean) as string[];

  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      try {
        const raw = JSON.parse(fs.readFileSync(p, "utf8")) as BurnerFileShape;
        if (raw.adminPrivateKey && raw.adminPrivateKey.startsWith("0x")) {
          const adminAcc = privateKeyToAccount(raw.adminPrivateKey);
          const sessionAcc = raw.sessionPrivateKey
            ? privateKeyToAccount(raw.sessionPrivateKey)
            : adminAcc;
          return {
            adminPrivateKey: raw.adminPrivateKey,
            sessionPrivateKey: raw.sessionPrivateKey || raw.adminPrivateKey,
            adminAddress: adminAcc.address,
            altanaWalletAddress: raw.altanaWalletAddress || adminAcc.address,
            sessionAddress: sessionAcc.address,
            sellerPayToAddress:
              (process.env.SELLER_PAY_TO_ADDRESS as Address | undefined) || adminAcc.address,
            defaultContractorRecipient:
              (process.env.DEFAULT_CONTRACTOR_RECIPIENT as Address | undefined) ||
              raw.recipientAddress ||
              DEFAULT_FALLBACK_RECIPIENT,
            source: "local-burner",
          };
        }
      } catch {
        // Fall through to read-only defaults
      }
    }
  }

  return {
    adminAddress: DEFAULT_FALLBACK_ADMIN,
    altanaWalletAddress: DEFAULT_FALLBACK_ADMIN,
    sessionAddress: DEFAULT_FALLBACK_SESSION,
    sellerPayToAddress:
      (process.env.SELLER_PAY_TO_ADDRESS as Address | undefined) || DEFAULT_FALLBACK_ADMIN,
    defaultContractorRecipient:
      (process.env.DEFAULT_CONTRACTOR_RECIPIENT as Address | undefined) ||
      DEFAULT_FALLBACK_RECIPIENT,
    source: "ephemeral-readonly",
  };
}

export function getPublicWalletSummary(cfg: LoadedWalletConfig) {
  return {
    adminAddress: cfg.adminAddress,
    altanaWalletAddress: cfg.altanaWalletAddress,
    sessionAddress: cfg.sessionAddress,
    sellerPayToAddress: cfg.sellerPayToAddress,
    defaultContractorRecipient: cfg.defaultContractorRecipient,
    hasSignerKey: Boolean(cfg.adminPrivateKey),
    source: cfg.source,
  };
}
