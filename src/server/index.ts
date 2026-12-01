import "dotenv/config";
import { serve } from "@hono/node-server";
import { createCorridorApp } from "./app.js";
import { resolveAttributionConfig } from "../core/attribution.js";

const port = Number(process.env.PORT || "3042");
const { app, agent } = createCorridorApp();
const attr = resolveAttributionConfig();

console.log("==========================================================");
console.log(" CorridorPilot — Celo Autonomous Contractor Settlement");
console.log("==========================================================");
console.log(` Dashboard & API : http://localhost:${port}`);
console.log(` Altana Wallet   : ${agent.walletConfig.altanaWalletAddress}`);
console.log(` x402 PayTo      : ${agent.walletConfig.sellerPayToAddress}`);
console.log(` ERC-8021 Codes  : ${attr.codes.join(", ")}`);
console.log(` Wallet Source   : ${agent.walletConfig.source}`);
console.log("==========================================================");

serve({
  fetch: app.fetch,
  port,
});
