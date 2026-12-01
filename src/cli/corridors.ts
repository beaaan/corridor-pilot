import "dotenv/config";
import { previewAllCorridors } from "../core/textile.js";

const amount = process.argv[2] || "10";
console.log(`\nFetching live Textile FX v2 previews on Celo Mainnet (42220) for ${amount} USDT...\n`);

const quotes = await previewAllCorridors(amount);
for (const q of quotes) {
  if (q.status === "preview") {
    console.log(
      `[LIVE] ${q.corridor.padEnd(11)} (${q.country.padEnd(9)}) | ${amount} USDT -> ${Number(q.buyAmountHuman).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${q.buySymbol} | rate=${q.effectiveRate?.toFixed(4)} | fee=${q.feeBps} bps | depth=$${q.availableSellUsd?.toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
    );
  } else {
    console.log(`[OFF ] ${q.corridor.padEnd(11)} (${q.country.padEnd(9)}) | ${q.reason}`);
  }
}
console.log("");
