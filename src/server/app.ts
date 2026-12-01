import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { parseUnits, type Address } from "viem";
import { z } from "zod";
import { CorridorPilotEngine } from "../core/agentEngine.js";
import { resolveAttributionConfig } from "../core/attribution.js";
import {
  CELO_CONTRACTS,
  CORRIDOR_CURRENCIES,
  getActiveNetwork,
  type CorridorCurrency,
} from "../core/config.js";
import { buildErc8004RegistrationJson } from "../core/erc8004.js";
import { previewCorridorQuote } from "../core/textile.js";
import { createCorridorX402Middleware } from "../core/x402.js";

const CreateInvoiceSchema = z.object({
  contractorName: z.string().min(2).max(80),
  role: z.string().min(2).max(80).default("External Contractor"),
  currency: z.enum(["wBRL", "cNGN", "IDRX", "wARS", "wCOP", "wMXN"]),
  recipientAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Must be a valid EVM address"),
  amountUsdt: z.string().regex(/^\d+(\.\d{1,6})?$/, "Invalid USDT amount"),
  description: z.string().min(2).max(240),
});

const GrantSessionSchema = z.object({
  dailyUsdtCapHuman: z.string().regex(/^\d+(\.\d{1,6})?$/).default("25"),
  durationSeconds: z.number().int().min(300).max(30 * 86400).default(86400),
  executeOnchain: z.boolean().default(false),
});

const ProbePolicySchema = z.object({
  targetContract: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  amountUsdt: z.string().regex(/^\d+(\.\d{1,6})?$/),
});

export function createCorridorApp(engine?: CorridorPilotEngine) {
  const agent = engine || new CorridorPilotEngine();
  const app = new Hono();
  const network = getActiveNetwork();

  app.use("/api/*", cors());

  // Official Celo x402 v2 paymentMiddleware on paid corridor-quote endpoint
  const x402Setup = createCorridorX402Middleware({
    payTo: agent.walletConfig.sellerPayToAddress,
    network,
  });
  app.use("/api/x402/*", x402Setup.middleware);

  app.get("/api/x402/corridor-quote", async (c) => {
    const currencyParam = (c.req.query("currency") || "wBRL") as CorridorCurrency;
    const currency: CorridorCurrency = CORRIDOR_CURRENCIES.includes(currencyParam)
      ? currencyParam
      : "wBRL";
    const amount = c.req.query("amount") || "10";
    const quote = await previewCorridorQuote(currency, amount);
    const attr = resolveAttributionConfig();
    return c.json({
      paidVia: "x402-v2-celo-facilitator",
      network: CELO_CONTRACTS[network].caip2,
      payTo: agent.walletConfig.sellerPayToAddress,
      attributionCodes: attr.codes,
      quote,
    });
  });

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      service: "corridor-pilot",
      network,
      chainId: CELO_CONTRACTS[network].chainId,
      timestamp: new Date().toISOString(),
    }),
  );

  app.get("/api/status", async (c) => {
    const baseUrl = process.env.PUBLIC_BASE_URL || new URL(c.req.url).origin;
    const status = await agent.getLiveSystemStatus(baseUrl);
    return c.json(status);
  });

  app.get("/api/corridors", async (c) => {
    const amount = c.req.query("amount") || "10";
    if (!/^\d+(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0) {
      return c.json({ error: "Invalid amount parameter" }, 400);
    }
    const quotes = await agent.getLiveCorridors(amount);
    return c.json({
      chainId: 42220,
      sellSymbol: "USDT",
      sellAmountHuman: amount,
      corridors: quotes,
    });
  });

  app.get("/api/invoices", (c) => {
    return c.json({
      invoices: agent.getInvoices(),
      sessionPolicy: agent.policyGuard.getPolicy(),
    });
  });

  app.post("/api/invoices", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = CreateInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid invoice payload", issues: parsed.error.issues }, 400);
    }
    const inv = agent.addInvoice({
      ...parsed.data,
      recipientAddress: parsed.data.recipientAddress as Address,
    });
    return c.json({ invoice: inv }, 201);
  });

  /**
   * Core identity-gated + policy-enforced contractor settlement endpoint.
   * Captures the exact raw body string BEFORE JSON parsing for SelfAgentVerifier compliance.
   */
  app.post("/api/invoices/:id/settle", async (c) => {
    const invoiceId = c.req.param("id");
    const rawBody = await c.req.text();
    let bodyObj: { targetContractOverride?: string; executeOnchain?: boolean } = {};
    if (rawBody.trim()) {
      try {
        bodyObj = JSON.parse(rawBody);
      } catch {
        return c.json({ error: "Malformed JSON body" }, 400);
      }
    }

    try {
      const result = await agent.settleInvoice({
        invoiceId,
        requestMethod: c.req.method,
        requestUrl: c.req.url,
        rawBody,
        selfSignature: c.req.header("x-self-agent-signature"),
        selfTimestamp: c.req.header("x-self-agent-timestamp"),
        selfAgentIdHeader: c.req.header("x-self-agent-id"),
        targetContractOverride: bodyObj.targetContractOverride as Address | undefined,
        executeOnchain: Boolean(bodyObj.executeOnchain),
      });

      const statusCode = result.mode === "blocked" ? 403 : 200;
      return c.json(
        {
          ...result,
          sessionPolicy: agent.policyGuard.getPolicy(),
        },
        statusCode,
      );
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Settlement failed" },
        404,
      );
    }
  });

  app.post("/api/session/revoke", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { executeOnchain?: boolean };
    const policy = await agent.revokeSession({ executeOnchain: Boolean(body.executeOnchain) });
    return c.json({
      revoked: true,
      sessionPolicy: policy,
    });
  });

  app.post("/api/session/grant", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = GrantSessionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid session grant parameters", issues: parsed.error.issues }, 400);
    }
    const policy = await agent.grantSession(parsed.data);
    return c.json({
      granted: true,
      sessionPolicy: policy,
    });
  });

  app.post("/api/policy/probe", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = ProbePolicySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid probe parameters", issues: parsed.error.issues }, 400);
    }
    const evalResult = agent.policyGuard.evaluateCall({
      targetContract: parsed.data.targetContract as Address,
      usdtSpendRaw: parseUnits(parsed.data.amountUsdt, 6),
    });
    return c.json(
      {
        evaluation: evalResult,
        sessionPolicy: agent.policyGuard.getPolicy(),
      },
      evalResult.allowed ? 200 : 403,
    );
  });

  app.get("/api/audit", (c) => {
    return c.json({ events: agent.getAuditLog() });
  });

  app.get("/api/erc8004/registration.json", (c) => {
    const baseUrl = process.env.PUBLIC_BASE_URL || new URL(c.req.url).origin;
    const attr = resolveAttributionConfig();
    const doc = buildErc8004RegistrationJson({
      baseUrl,
      altanaWallet: agent.walletConfig.altanaWalletAddress,
      attributionCodes: attr.codes,
      selfAgentId: process.env.SELF_AGENT_ID ? Number(process.env.SELF_AGENT_ID) : null,
      existingAgentId: process.env.ERC8004_AGENT_ID
        ? Number(process.env.ERC8004_AGENT_ID)
        : null,
    });
    return c.json(doc);
  });

  // Serve polished static dashboard assets from ./public
  const publicDir = path.resolve(process.cwd(), "public");
  const serveStaticFile = (filename: string, contentType: string) => {
    const filePath = path.join(publicDir, filename);
    if (!fs.existsSync(filePath)) return null;
    return { content: fs.readFileSync(filePath, "utf8"), contentType };
  };

  app.get("/", (c) => {
    const file = serveStaticFile("index.html", "text/html; charset=utf-8");
    if (!file) return c.text("CorridorPilot API running (public/index.html not found)", 200);
    return c.html(file.content);
  });

  app.get("/styles.css", (c) => {
    const file = serveStaticFile("styles.css", "text/css; charset=utf-8");
    if (!file) return c.text("", 404);
    return c.body(file.content, 200, { "Content-Type": file.contentType });
  });

  app.get("/app.js", (c) => {
    const file = serveStaticFile("app.js", "application/javascript; charset=utf-8");
    if (!file) return c.text("", 404);
    return c.body(file.content, 200, { "Content-Type": file.contentType });
  });

  return { app, agent, x402Routes: x402Setup.routes };
}
