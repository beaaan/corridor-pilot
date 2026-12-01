import "dotenv/config";
import { CELO } from "@altananetwork/sdk";
import { initAltanaWallet, readAltanaBalances } from "../core/altana.js";
import { resolveAttributionConfig } from "../core/attribution.js";
import {
  buildErc8004RegistrationJson,
  encodeCorridorAgentUri,
  registerErc8004Agent,
  setErc8004AgentUri,
  withErc8004Registration,
} from "../core/erc8004.js";
import { loadWalletConfig } from "../core/walletLoader.js";

const walletCfg = loadWalletConfig();
if (!walletCfg.adminPrivateKey) {
  console.error("ERROR: ADMIN_PRIVATE_KEY (or local burner wallet) is required to register on ERC-8004.");
  process.exit(1);
}

const balances = await readAltanaBalances(walletCfg.altanaWalletAddress, "mainnet");
console.log("Wallet:", walletCfg.altanaWalletAddress);
console.log("Balances:", { celo: balances.celoHuman, usdt: balances.usdtHuman });

if (Number(balances.celoHuman) < 0.02) {
  console.error(
    "Wallet needs >= 0.02 CELO on Celo Mainnet to mint ERC-8004 Identity NFT. Claim 0.25 CELO at https://app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585 (code PM2M4C).",
  );
  process.exit(1);
}

const attr = resolveAttributionConfig();
const { signer, wallet } = await initAltanaWallet(walletCfg.adminPrivateKey, "mainnet");
const baseUrl = process.env.PUBLIC_BASE_URL || "https://github.com/beaaan/corridor-pilot";

// Phase 1: mint identity NFT with registrations: []
const initialFile = buildErc8004RegistrationJson({
  baseUrl,
  altanaWallet: wallet.address,
  attributionCodes: attr.codes,
  selfAgentId: process.env.SELF_AGENT_ID ? Number(process.env.SELF_AGENT_ID) : null,
});
const phase1Uri = encodeCorridorAgentUri(initialFile);

console.log("Phase 1: Minting ERC-8004 AgentIdentity NFT on Celo Mainnet (42220)...");
const reg = await registerErc8004Agent(wallet, signer, { agentUri: phase1Uri }, { network: CELO });
console.log("Minted ERC-8004 Agent ID:", reg.agentId.toString());
console.log("Phase 1 Tx:", reg.transactionHash);

// Phase 2: bind agentId back into the registration record URI
const finalizedFile = withErc8004Registration(initialFile, reg.agentId, CELO.chainId);
const phase2Uri = encodeCorridorAgentUri(finalizedFile);
console.log("Phase 2: Binding self-verifying registration URI onchain...");
const uriTx = await setErc8004AgentUri(
  wallet,
  signer,
  { agentId: reg.agentId, agentUri: phase2Uri },
  { network: CELO },
);
console.log("Phase 2 Tx:", uriTx.transactionHash);
console.log(`8004scan: https://8004scan.io/agents/celo/${reg.agentId.toString()}`);
