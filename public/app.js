const state = {
  selfMode: "verified", // "verified" | "unverified"
  status: null,
  invoices: [],
  corridors: [],
};

const $ = (id) => document.getElementById(id);

function shortAddr(addr) {
  if (!addr || addr.length < 12) return addr || "--";
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

function setFeedback(elId, type, text) {
  const el = $(elId);
  if (!el) return;
  if (!text) {
    el.className = "inline-feedback";
    el.textContent = "";
    return;
  }
  el.className = `inline-feedback ${type === "ok" ? "ok" : "err"}`;
  el.textContent = text;
}

function renderSession(policy) {
  if (!policy) return;
  const badge = $("sessionStatusBadge");
  const isRevoked = policy.status === "revoked" || policy.status === "expired";
  badge.textContent = policy.status.toUpperCase();
  badge.className = `status-badge ${isRevoked ? "badge-revoked" : "badge-active"}`;

  const spent = Number(policy.dailyUsdtSpentHuman || 0);
  const cap = Math.max(0.0001, Number(policy.dailyUsdtCapHuman || 25));
  const pct = Math.min(100, Math.round((spent / cap) * 100));

  $("capNumbers").textContent = `$${spent.toFixed(2)} / $${cap.toFixed(2)} USD₮`;
  const bar = $("capProgress");
  bar.style.width = `${pct}%`;
  bar.className = `progress-fill ${pct >= 95 ? "full" : pct >= 70 ? "warn" : ""}`;

  $("celoCap").textContent = `${policy.dailyCeloGasCapHuman} CELO/day`;
  const expDate = new Date(policy.expiresAt);
  $("sessionExpiry").textContent = expDate.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const allowEl = $("allowlistTags");
  allowEl.innerHTML = "";
  for (const item of policy.allowedContracts || []) {
    const span = document.createElement("span");
    span.className = "allow-tag";
    span.title = item.address;
    span.textContent = item.label;
    allowEl.appendChild(span);
  }
}

function renderStatus(data) {
  state.status = data;
  $("walletAddress").textContent = data.wallet.altanaWalletAddress;
  $("walletAddress").title = data.wallet.altanaWalletAddress;

  $("erc8004Status").textContent = data.erc8004.registered
    ? `Registered (#${data.erc8004.agentId || "NFT"})`
    : `Ready (${shortAddr(data.erc8004.registryAddress)})`;

  $("walletBalances").textContent = `${Number(data.balances.celoHuman).toFixed(4)} CELO · ${Number(
    data.balances.usdtHuman,
  ).toFixed(2)} USD₮`;

  $("pillTextile").textContent = data.textile.healthy
    ? "Textile FX: LIVE"
    : "Textile FX: offline";
  $("pillX402").textContent = data.x402.reachable
    ? `x402: ${data.x402.supportedSymbols.length} assets`
    : "x402: unreachable";
  $("pillAttr").textContent = `ERC-8021: ${data.attribution.codes.join(", ")}`;

  const recipientInput = $("defaultRecipientInput");
  if (recipientInput && !recipientInput.value) {
    recipientInput.value = data.wallet.defaultContractorRecipient;
  }

  renderSession(data.sessionPolicy);
}

function renderCorridors(corridors, sellAmount) {
  state.corridors = corridors;
  const grid = $("corridorsGrid");
  grid.innerHTML = "";

  for (const c of corridors) {
    const tile = document.createElement("div");
    tile.className = `corridor-tile ${c.status !== "preview" ? "offline" : ""}`;
    if (c.status === "preview") {
      const payout = Number(c.buyAmountHuman).toLocaleString("en-US", {
        maximumFractionDigits: 2,
      });
      const depth = c.availableSellUsd
        ? `$${Math.round(c.availableSellUsd).toLocaleString("en-US")} depth`
        : "live";
      tile.innerHTML = `
        <div class="corridor-top">
          <span class="corridor-code">${c.buySymbol}</span>
          <span class="corridor-country">${c.country}</span>
        </div>
        <div class="corridor-payout mono">${payout}</div>
        <div class="corridor-foot">
          <span>${sellAmount} USD₮ · ${c.feeBps ?? 0} bps</span>
          <span>${depth}</span>
        </div>
      `;
    } else {
      tile.innerHTML = `
        <div class="corridor-top">
          <span class="corridor-code">${c.buySymbol}</span>
          <span class="corridor-country">${c.country}</span>
        </div>
        <div class="corridor-payout mono">—</div>
        <div class="corridor-foot">
          <span>${c.reason || "no_makers_online"}</span>
        </div>
      `;
    }
    grid.appendChild(tile);
  }
}

function renderInvoices(invoices) {
  state.invoices = invoices;
  const list = $("invoiceList");
  list.innerHTML = "";

  for (const inv of invoices) {
    const row = document.createElement("div");
    row.className = `invoice-row ${inv.status}`;
    row.dataset.invoiceId = inv.id;

    const statusClass =
      inv.status === "settled"
        ? "tag-settled"
        : inv.status === "blocked"
          ? "tag-blocked"
          : "tag-pending";

    const extraMeta = [];
    extraMeta.push(`Corridor: USDT → ${inv.currency} (${inv.country})`);
    extraMeta.push(`Recipient: ${shortAddr(inv.recipientAddress)}`);
    if (inv.estimatedLocalPayout) {
      extraMeta.push(`Paid: ${inv.estimatedLocalPayout}`);
    }
    if (inv.attributionCodes?.length) {
      extraMeta.push(`ERC-8021: ${inv.attributionCodes.join(",")}`);
    }

    const rampHtml = inv.ripioRampUrl
      ? `<a class="ramp-link" href="${inv.ripioRampUrl}" target="_blank" rel="noreferrer">Ripio Off-Ramp ↗</a>`
      : "";

    const blockHtml = inv.blockReason
      ? `<div class="invoice-desc" style="color: var(--crimson); font-weight: 600;">Blocked: ${inv.blockReason}</div>`
      : "";

    row.innerHTML = `
      <div class="invoice-main">
        <div class="invoice-title">
          <span class="invoice-name">${inv.contractorName}</span>
          <span class="tag ${statusClass}">${inv.status.toUpperCase()}</span>
          <span class="mono muted-small" style="margin:0;">${inv.id}</span>
        </div>
        <div class="invoice-desc">${inv.role} — ${inv.description}</div>
        ${blockHtml}
        <div class="invoice-meta mono">
          ${extraMeta.map((m) => `<span>${m}</span>`).join("")}
          ${rampHtml}
        </div>
      </div>
      <div class="invoice-right">
        <div class="invoice-amount mono">$${Number(inv.amountUsdt).toFixed(2)} USD₮</div>
        <button
          type="button"
          class="btn btn-primary btn-sm settle-btn"
          data-id="${inv.id}"
          ${inv.status === "settled" ? "disabled" : ""}
        >
          ${inv.status === "settled" ? "Settled ✓" : "Settle via Textile FX"}
        </button>
      </div>
    `;
    list.appendChild(row);
  }

  list.querySelectorAll(".settle-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleSettle(btn.dataset.id));
  });
}

function renderAudit(events) {
  $("auditCount").textContent = `${events.length} events`;
  const list = $("auditList");
  list.innerHTML = "";
  for (const ev of events.slice(0, 25)) {
    const item = document.createElement("div");
    item.className = `audit-item ${ev.status}`;
    const timeStr = new Date(ev.timestamp).toLocaleTimeString();
    const compactDetails = Object.entries(ev.details || {})
      .slice(0, 4)
      .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(" · ");
    item.innerHTML = `
      <div class="audit-head">
        <span>[${ev.category}] ${ev.title}</span>
        <span class="audit-time">${timeStr}</span>
      </div>
      <div class="audit-details mono">${compactDetails}</div>
    `;
    list.appendChild(item);
  }
}

async function refreshAll() {
  const amount = $("previewAmountInput").value || "10";
  const [statusRes, corrRes, invRes, auditRes] = await Promise.all([
    fetch("/api/status").then((r) => r.json()),
    fetch(`/api/corridors?amount=${encodeURIComponent(amount)}`).then((r) => r.json()),
    fetch("/api/invoices").then((r) => r.json()),
    fetch("/api/audit").then((r) => r.json()),
  ]);
  renderStatus(statusRes);
  renderCorridors(corrRes.corridors || [], amount);
  renderInvoices(invRes.invoices || []);
  renderAudit(auditRes.events || []);
}

async function refreshInvoicesAndAudit() {
  const [invRes, auditRes] = await Promise.all([
    fetch("/api/invoices").then((r) => r.json()),
    fetch("/api/audit").then((r) => r.json()),
  ]);
  renderInvoices(invRes.invoices || []);
  renderSession(invRes.sessionPolicy);
  renderAudit(auditRes.events || []);
}

async function handleSettle(invoiceId) {
  setFeedback("settlementFeedback", "ok", `Evaluating Self Agent ID + Altana policy + live Textile FX quote for ${invoiceId}...`);
  const headers = { "Content-Type": "application/json" };
  if (state.selfMode === "verified") {
    headers["x-self-agent-id"] = "1"; // Live Celo Mainnet verified Self Agent #1
  }

  const res = await fetch(`/api/invoices/${encodeURIComponent(invoiceId)}/settle`, {
    method: "POST",
    headers,
    body: JSON.stringify({ executeOnchain: false }),
  });
  const data = await res.json();

  if (res.ok) {
    setFeedback(
      "settlementFeedback",
      "ok",
      `Settled ${invoiceId} (${data.invoice.amountUsdt} USD₮ → ${data.invoice.estimatedLocalPayout}) · Self Agent #${data.selfVerification.agentId} verified · ERC-8021 tags [${(data.invoice.attributionCodes || []).join(", ")}] attached.`,
    );
  } else {
    setFeedback(
      "settlementFeedback",
      "err",
      `BLOCKED (${data.policyResult?.reasonCode || res.status}): ${data.policyResult?.message || data.error}`,
    );
  }
  await refreshInvoicesAndAudit();
}

async function handleRevokeSession() {
  const res = await fetch("/api/session/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ executeOnchain: false }),
  });
  const data = await res.json();
  renderSession(data.sessionPolicy);
  setFeedback(
    "sessionFeedback",
    "err",
    "EMERGENCY REVOKE CONFIRMED: Altana session key revoked. Try settling any invoice now — the agent is immediately stopped.",
  );
  await refreshInvoicesAndAudit();
}

async function handleGrantSession() {
  const res = await fetch("/api/session/grant", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dailyUsdtCapHuman: "25", durationSeconds: 86400, executeOnchain: false }),
  });
  const data = await res.json();
  renderSession(data.sessionPolicy);
  setFeedback(
    "sessionFeedback",
    "ok",
    `Fresh Altana session granted (${data.sessionPolicy.id}) with $25.00 USD₮/day cap & 8 allowlisted contracts.`,
  );
  await refreshInvoicesAndAudit();
}

async function handleProbeUnauthorizedContract() {
  const maliciousTarget = "0x000000000000000000000000000000000000dEaD";
  const res = await fetch("/api/policy/probe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetContract: maliciousTarget, amountUsdt: "1" }),
  });
  const data = await res.json();
  setFeedback(
    "sessionFeedback",
    res.ok ? "ok" : "err",
    `${data.evaluation.reasonCode}: ${data.evaluation.message}`,
  );
}

async function handleProbeX402() {
  const out = $("inspectorOutput");
  out.textContent = "Calling GET /api/x402/corridor-quote?currency=wBRL&amount=10 ...";
  const res = await fetch("/api/x402/corridor-quote?currency=wBRL&amount=10");
  const payHeader = res.headers.get("payment-required") || res.headers.get("x-payment-required");
  let decodedHeader = null;
  if (payHeader) {
    try {
      decodedHeader = JSON.parse(atob(payHeader));
    } catch {
      decodedHeader = payHeader;
    }
  }
  const text = await res.text();
  out.textContent = JSON.stringify(
    {
      httpStatus: res.status,
      statusText: res.statusText || "Payment Required",
      facilitator: "https://api.x402.celo.org",
      paymentRequiredDecoded: decodedHeader,
      bodyPreview: text ? text.slice(0, 400) : "(empty body — challenge in PAYMENT-REQUIRED header)",
    },
    null,
    2,
  );
}

async function handleInspect8004() {
  const out = $("inspectorOutput");
  const res = await fetch("/api/erc8004/registration.json");
  const doc = await res.json();
  out.textContent = JSON.stringify(doc, null, 2);
}

function wireEvents() {
  $("btnRefreshCorridors").addEventListener("click", async () => {
    const amount = $("previewAmountInput").value || "10";
    const res = await fetch(`/api/corridors?amount=${encodeURIComponent(amount)}`).then((r) =>
      r.json(),
    );
    renderCorridors(res.corridors || [], amount);
  });

  $("btnRevokeSession").addEventListener("click", handleRevokeSession);
  $("btnGrantSession").addEventListener("click", handleGrantSession);
  $("btnProbeContract").addEventListener("click", handleProbeUnauthorizedContract);
  $("btnProbeX402").addEventListener("click", handleProbeX402);
  $("btnInspect8004").addEventListener("click", handleInspect8004);

  const setSelfMode = (mode) => {
    state.selfMode = mode;
    $("modeVerifiedBtn").classList.toggle("active", mode === "verified");
    $("modeUnverifiedBtn").classList.toggle("active", mode === "unverified");
    $("modeUnverifiedBtn").classList.toggle("danger-mode", mode === "unverified");
  };
  $("modeVerifiedBtn").addEventListener("click", () => setSelfMode("verified"));
  $("modeUnverifiedBtn").addEventListener("click", () => setSelfMode("unverified"));

  $("btnToggleNewInvoice").addEventListener("click", () => {
    $("newInvoiceForm").classList.toggle("hidden");
  });
  $("btnCancelInvoice").addEventListener("click", () => {
    $("newInvoiceForm").classList.add("hidden");
  });

  $("newInvoiceForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      e.target.reset();
      $("newInvoiceForm").classList.add("hidden");
      setFeedback("settlementFeedback", "ok", "New contractor invoice queued for settlement.");
      await refreshInvoicesAndAudit();
    } else {
      const err = await res.json();
      setFeedback("settlementFeedback", "err", `Could not add invoice: ${err.error}`);
    }
  });
}

wireEvents();
refreshAll().catch((err) => {
  setFeedback("settlementFeedback", "err", `Initial load error: ${err.message}`);
});
