import "dotenv/config";
import { CELO } from "@altananetwork/sdk";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatEther,
  http,
  parseEventLogs,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { initAltanaWallet, readAltanaBalances } from "../core/altana.js";
import {
  appendAttributionToCalldata,
  resolveAttributionConfig,
  verifyOnchainAttribution,
} from "../core/attribution.js";
import { CELO_CONTRACTS, getCeloScanTxUrl } from "../core/config.js";
import {
  buildErc8004RegistrationJson,
  encodeCorridorAgentUri,
  ERC8004_IDENTITY_ABI,
  registerErc8004Agent,
  setErc8004AgentUri,
  withErc8004Registration,
} from "../core/erc8004.js";
import { loadWalletConfig } from "../core/walletLoader.js";

/**
 * Registers CorridorPilot on Celo Mainnet's canonical ERC-8004 Identity Registry
 * (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`).
 *
 * Modes:
 *  - Default (`--direct`): Direct ERC-8021-tagged Celo tx using the compact HTTPS
 *    registration URI (`https://raw.githubusercontent.com/beaaan/corridor-pilot/main/erc8004.json`),
 *    requiring only ~0.045 CELO (~$0.003) on Celo Mainnet (4.7x cheaper than inline base64!).
 *  - `--altana`: Relayed two-phase registration via `@altananetwork/sdk` (`registerErc8004Agent`
 *    + `setErc8004AgentUri`) once KeyStore is funded (~18.6 CELO / ~$1.10).
 */
const useAltanaRelay = process.argv.includes("--altana");
const walletCfg = loadWalletConfig();
if (!walletCfg.adminPrivateKey) {
  console.error("ERROR: ADMIN_PRIVATE_KEY (or local burner wallet) is required.");
  process.exit(1);
}

const attr = resolveAttributionConfig();
const balances = await readAltanaBalances(walletCfg.altanaWalletAddress, "mainnet");
console.log("Wallet:", walletCfg.altanaWalletAddress);
console.log("Live Balances:", { celo: balances.celoHuman, usdt: balances.usdtHuman });
console.log("ERC-8021 Attribution Codes:", attr.codes.join(", "));

if (useAltanaRelay) {
  if (Number(balances.celoHuman) < 10) {
    console.error(
      `Altana KeyStore registration on Celo Mainnet requires ~10–19 CELO (~$0.60–$1.10). Current balance: ${balances.celoHuman} CELO.`,
    );
    process.exit(1);
  }
  const { signer, wallet } = await initAltanaWallet(walletCfg.adminPrivateKey, "mainnet");
  const baseUrl = process.env.PUBLIC_BASE_URL || "https://github.com/beaaan/corridor-pilot";
  const initialFile = buildErc8004RegistrationJson({
    baseUrl,
    altanaWallet: wallet.address,
    attributionCodes: attr.codes,
    selfAgentId: process.env.SELF_AGENT_ID ? Number(process.env.SELF_AGENT_ID) : null,
  });
  const phase1Uri = encodeCorridorAgentUri(initialFile);

  console.log("Phase 1 (Altana Relay): Minting ERC-8004 AgentIdentity NFT...");
  const reg = await registerErc8004Agent(wallet, signer, { agentUri: phase1Uri }, { network: CELO });
  console.log("Minted ERC-8004 Agent ID:", reg.agentId.toString());
  console.log("Phase 1 Tx:", reg.transactionHash);

  const finalizedFile = withErc8004Registration(initialFile, reg.agentId, CELO.chainId);
  const phase2Uri = encodeCorridorAgentUri(finalizedFile);
  console.log("Phase 2 (Altana Relay): Binding self-verifying registration URI...");
  const uriTx = await setErc8004AgentUri(
    wallet,
    signer,
    { agentId: reg.agentId, agentUri: phase2Uri },
    { network: CELO },
  );
  console.log("Phase 2 Tx:", uriTx.transactionHash);
  console.log(`8004scan: https://8004scan.io/agents/celo/${reg.agentId.toString()}`);
  process.exit(0);
}

// Direct low-gas ERC-8021-tagged registration on Celo Mainnet
const pub = createPublicClient({
  chain: celo,
  transport: http(CELO_CONTRACTS.mainnet.rpcUrl),
});
const account = privateKeyToAccount(walletCfg.adminPrivateKey);
const walletClient = createWalletClient({
  account,
  chain: celo,
  transport: http(CELO_CONTRACTS.mainnet.rpcUrl),
});

const agentUri =
  process.env.ERC8004_AGENT_URI ||
  "https://raw.githubusercontent.com/beaaan/corridor-pilot/main/erc8004.json";

const rawCalldata = encodeFunctionData({
  abi: ERC8004_IDENTITY_ABI,
  functionName: "register",
  args: [agentUri],
});
const taggedCalldata = appendAttributionToCalldata(rawCalldata, attr.codes);

const [estGas, fees, celoBal] = await Promise.all([
  pub.estimateGas({
    account: account.address,
    to: CELO_CONTRACTS.mainnet.erc8004IdentityRegistry,
    data: taggedCalldata,
  }),
  pub.estimateFeesPerGas(),
  pub.getBalance({ address: account.address }),
]);

const maxCost = estGas * (fees.maxFeePerGas ?? 250_000_000_000n);
console.log("Estimated gas:", estGas.toString(), "| Max CELO needed:", formatEther(maxCost));

if (celoBal < maxCost) {
  console.error(
    `Insufficient CELO for direct ERC-8004 registration: have ${formatEther(celoBal)} CELO, need >= ${formatEther(maxCost)} CELO (~$0.003 USD at 200 Gwei baseFee).`,
  );
  console.error(
    "Claim the hackathon 0.25 CELO faucet (code PM2M4C) at https://app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585 or send >= 0.06 CELO.",
  );
  process.exit(1);
}

console.log(`Broadcasting ERC-8021-tagged ERC-8004 register("${agentUri}") on Celo Mainnet...`);
const txHash = await walletClient.sendTransaction({
  to: CELO_CONTRACTS.mainnet.erc8004IdentityRegistry,
  data: taggedCalldata,
  value: 0n,
});
console.log("Tx broadcast:", txHash);
const receipt = await pub.waitForTransactionReceipt({ hash: txHash });
console.log("Confirmed in block:", receipt.blockNumber.toString(), "| Status:", receipt.status);

const verified = await verifyOnchainAttribution({
  client: pub,
  hash: txHash,
  expectedCode: attr.loopsCode,
});
console.log("Onchain ERC-8021 verifyTx:", verified);
console.log("CeloScan:", getCeloScanTxUrl(txHash));
console.log("Logs count:", receipt.logs.length);
const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const mintLog = receipt.logs.find(
  (l) =>
    l.address.toLowerCase() === CELO_CONTRACTS.mainnet.erc8004IdentityRegistry.toLowerCase() &&
    l.topics[0] === transferTopic &&
    l.topics[3],
);
if (mintLog?.topics[3]) {
  const mintedId = BigInt(mintLog.topics[3]);
  console.log("Minted ERC-8004 Agent ID:", mintedId.toString());
  console.log(`8004scan: https://8004scan.io/agents/celo/${mintedId.toString()}`);
}
// Keep parseEventLogs import referenced if needed in future expansions
void parseEventLogs;
