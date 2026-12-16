import { computeSha256 } from "./keyManager.js";
import { sanitizePlanId, getPlanEntitlements } from "../../core/packages/entitlements.js";

function normalizeTenantId(rawId) {
  if (!rawId || typeof rawId !== "string") return "";
  const cleaned = rawId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);
  return /^[A-Z0-9_-]{2,32}$/.test(cleaned) ? cleaned : "";
}

async function hashPasswordPbkdf2(password) {
  const iterations = 100000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(salt)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256
  );
  const hashHex = Array.from(new Uint8Array(derived))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `pbkdf2$${iterations}$${saltHex}$${hashHex}`;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyStripeSignature(payload, sigHeader, secret, toleranceSeconds = 300) {
  if (!secret || !sigHeader || typeof sigHeader !== "string") return false;

  let timestamp = "";
  const v1Signatures = [];

  for (const part of sigHeader.split(",")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t") timestamp = val;
    if (key === "v1" && val) v1Signatures.push(val);
  }

  if (!timestamp || v1Signatures.length === 0) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > toleranceSeconds) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${payload}`)
  );
  const expected = Array.from(new Uint8Array(signed))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return v1Signatures.some((sig) => timingSafeEqualHex(expected, sig));
}

async function ensureWebhookTables(db) {
  if (!db) return;
  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS stripe_processed_events (
        event_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        tenant_id TEXT,
        processed_at TEXT NOT NULL
      )
    `)
    .run();
}

async function isEventAlreadyProcessed(db, kv, eventId) {
  if (!eventId) return false;
  if (kv) {
    const cached = await kv.get(`stripe_evt:${eventId}`);
    if (cached) return true;
  }
  if (db) {
    await ensureWebhookTables(db);
    const row = await db
      .prepare("SELECT event_id FROM stripe_processed_events WHERE event_id = ?")
      .bind(eventId)
      .first();
    if (row?.event_id) return true;
  }
  return false;
}

async function markEventProcessed(db, kv, eventId, eventType, tenantId = null) {
  if (!eventId) return;
  const nowIso = new Date().toISOString();
  if (kv) {
    await kv.put(
      `stripe_evt:${eventId}`,
      JSON.stringify({ eventType, tenantId, processedAt: nowIso }),
      {
        expirationTtl: 60 * 60 * 24 * 30
      }
    );
  }
  if (db) {
    await ensureWebhookTables(db);
    await db
      .prepare(`
        INSERT OR IGNORE INTO stripe_processed_events (event_id, event_type, tenant_id, processed_at)
        VALUES (?, ?, ?, ?)
      `)
      .bind(eventId, eventType, tenantId, nowIso)
      .run();
  }
}

async function resolveExistingTenantId(
  db,
  kv,
  { metaTenantId, stripeCustomerId, adminEmail, fallbackCompany }
) {
  const normalizedMeta = normalizeTenantId(metaTenantId);
  if (normalizedMeta) {
    return normalizedMeta;
  }
  if (stripeCustomerId && kv) {
    const mapped = await kv.get(`stripe_cust:${stripeCustomerId}`);
    const normalizedMapped = normalizeTenantId(mapped);
    if (normalizedMapped) return normalizedMapped;
  }
  if (stripeCustomerId && db) {
    const rows = await db
      .prepare("SELECT tenant_id, config_json FROM tenants LIMIT 500")
      .all()
      .catch(() => ({ results: [] }));
    for (const r of rows?.results || []) {
      try {
        const cfg = r.config_json ? JSON.parse(r.config_json) : {};
        if (cfg.stripeCustomerId === stripeCustomerId) {
          const found = normalizeTenantId(r.tenant_id);
          if (found) return found;
        }
      } catch {}
    }
  }
  if (adminEmail && db) {
    const cleanEmail = String(adminEmail).trim().toLowerCase();
    const userRow = await db
      .prepare("SELECT tenant_id, company FROM users WHERE email = ? LIMIT 1")
      .bind(cleanEmail)
      .first()
      .catch(() => null);
    const existingByUser = normalizeTenantId(userRow?.tenant_id || userRow?.company);
    if (existingByUser) return existingByUser;
  }
  const cleanCompany = String(fallbackCompany || "TENANT_PRO")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "_")
    .slice(0, 18);
  return normalizeTenantId(`TNT_${cleanCompany}_${Date.now().toString(36).toUpperCase()}`);
}

function parseExtraSeats(raw) {
  const n = Math.floor(Number(raw ?? 0));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 0;
}

export async function provisionTenantFromBilling({
  tenantId,
  companyName,
  adminEmail,
  planId,
  extraSeats = 0,
  stripeCustomerId,
  stripeSubscriptionId,
  env
}) {
  const cleanPlan = sanitizePlanId(planId);
  const entitlements = getPlanEntitlements(cleanPlan);
  const monthlyQuota = entitlements.monthlyVerdicts;
  const baseSeats = entitlements.maxSeats || 2;
  const cleanTenant = normalizeTenantId(tenantId);
  if (!cleanTenant) {
    throw new Error("[StripeWebhook] tenantId inválido para aprovisionamiento.");
  }
  const cleanEmail = String(adminEmail || "").trim().toLowerCase();

  const kv = env?.SAARE_KV_VAULT || env?.SAARE_VAULT_KV || null;
  let licenseKey = kv ? await kv.get(`license:${cleanTenant}`) : null;

  if (!licenseKey) {
    licenseKey = `sk_saare_live_${(
      await computeSha256(`${cleanTenant}:${cleanEmail}:${env?.JWT_SECRET || "saare"}`)
    ).slice(0, 28)}`;
  }

  const tempPassword = `Saare${(
    await computeSha256(`${cleanEmail}:${Date.now()}`)
  ).slice(0, 10)}!`;
  const passwordHash = await hashPasswordPbkdf2(tempPassword);

  let effectiveExtraSeats = parseExtraSeats(extraSeats);
  if (env?.DB) {
    const existingTenant = await env.DB
      .prepare("SELECT config_json FROM tenants WHERE tenant_id = ? LIMIT 1")
      .bind(cleanTenant)
      .first()
      .catch(() => null);
    let prevExtra = 0;
    try {
      const prevCfg = existingTenant?.config_json ? JSON.parse(existingTenant.config_json) : {};
      prevExtra = parseExtraSeats(prevCfg?.extraSeats);
    } catch {}
    effectiveExtraSeats = Math.max(prevExtra, effectiveExtraSeats);
  }
  const maxSeats = baseSeats + effectiveExtraSeats;

  if (env?.DB) {
    const statements = [
      env.DB.prepare(`
        INSERT INTO tenants (tenant_id, name, plan_id, status, quota, expires_at, config_json)
        VALUES (?, ?, ?, 'ACTIVE', ?, datetime('now', '+35 days'), ?)
        ON CONFLICT(tenant_id) DO UPDATE SET
          plan_id = excluded.plan_id,
          status = 'ACTIVE',
          quota = excluded.quota,
          expires_at = CASE
            WHEN tenants.expires_at IS NULL OR datetime(tenants.expires_at) <= datetime('now')
            THEN datetime('now', '+35 days')
            ELSE tenants.expires_at
          END,
          config_json = excluded.config_json
      `).bind(
        cleanTenant,
        companyName || cleanTenant,
        cleanPlan,
        monthlyQuota,
        JSON.stringify({
          stripeCustomerId: stripeCustomerId || null,
          stripeSubscriptionId: stripeSubscriptionId || null,
          baseSeats,
          extraSeats: effectiveExtraSeats,
          seatUnitPriceEur: 19,
          maxSeats,
          isSandbox: false,
          sgpVersion: "SGP-1.0"
        })
      )
    ];

    if (cleanEmail) {
      const existingUser = await env.DB
        .prepare("SELECT email, tenant_id, company FROM users WHERE email = ? LIMIT 1")
        .bind(cleanEmail)
        .first()
        .catch(() => null);
      const existingUserTenant = normalizeTenantId(existingUser?.tenant_id || existingUser?.company || "");

      if (!existingUser || existingUserTenant === cleanTenant) {
        statements.push(
          env.DB.prepare(`
            INSERT INTO users (email, tenant_id, password_hash, name, company, role, is_verified)
            VALUES (?, ?, ?, ?, ?, 'CISO_ADMIN', 1)
            ON CONFLICT(email) DO UPDATE SET
              tenant_id = excluded.tenant_id,
              company = excluded.company,
              role = 'CISO_ADMIN',
              is_verified = 1
          `).bind(
            cleanEmail,
            cleanTenant,
            passwordHash,
            `Admin ${companyName || cleanTenant}`,
            cleanTenant
          )
        );
      }
    }

    await env.DB.batch(statements);
  }

  if (kv) {
    await kv.put(`license:${cleanTenant}`, licenseKey);
    await kv.put(`token_tenant:${licenseKey}`, cleanTenant);
    if (stripeCustomerId) {
      await kv.put(`stripe_cust:${stripeCustomerId}`, cleanTenant);
    }
    await kv.put(
      `tenant_meta:${cleanTenant}`,
      JSON.stringify({
        tenantId: cleanTenant,
        planId: cleanPlan,
        quota: monthlyQuota,
        baseSeats,
        extraSeats: effectiveExtraSeats,
        seatUnitPriceEur: 19,
        maxSeats,
        status: "ACTIVE",
        stripeCustomerId: stripeCustomerId || null,
        stripeSubscriptionId: stripeSubscriptionId || null
      })
    );
  }

  return {
    tenantId: cleanTenant,
    planId: cleanPlan,
    quota: monthlyQuota,
    maxSeats,
    licenseKey,
    adminEmail: cleanEmail,
    tempPassword
  };
}

export async function handleStripeWebhook(request, env) {
  if (!env?.STRIPE_WEBHOOK_SECRET) {
    return new Response(JSON.stringify({ error: "STRIPE_WEBHOOK_SECRET_NOT_CONFIGURED" }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get("stripe-signature");

  const isValid = await verifyStripeSignature(
    rawBody,
    sigHeader,
    env.STRIPE_WEBHOOK_SECRET
  );
  if (!isValid) {
    return new Response(JSON.stringify({ error: "INVALID_STRIPE_SIGNATURE" }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  let event;
  try {
    event = JSON.parse(rawBody || "{}");
  } catch {
    return new Response(JSON.stringify({ error: "INVALID_JSON_PAYLOAD" }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  const kv = env?.SAARE_KV_VAULT || env?.SAARE_VAULT_KV || null;
  if (event.id && (await isEventAlreadyProcessed(env?.DB, kv, event.id))) {
    return new Response(
      JSON.stringify({ received: true, deduplicated: true, eventId: event.id }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }

  if (event.type === "checkout.session.completed" || event.type === "invoice.paid") {
    const obj = event.data?.object || {};
    const meta = obj.metadata || obj.subscription_details?.metadata || {};
    const email = obj.customer_details?.email || obj.customer_email || meta.adminEmail;
    const domainPart =
      email && email.includes("@") ? email.split("@")[1].split(".")[0] : "TENANT_PRO";
    const company = meta.companyName || domainPart.toUpperCase();
    const tenantId = await resolveExistingTenantId(env?.DB, kv, {
      metaTenantId: meta.tenantId,
      stripeCustomerId: obj.customer,
      adminEmail: email,
      fallbackCompany: company
    });
    const rawMetaPlan = String(meta.planId || "").trim().toUpperCase();
    const isSeatAddon = rawMetaPlan === "SEAT_ADDON_19" || rawMetaPlan === "SEAT_ADDON" || rawMetaPlan === "EXTRA_SEAT";
    const planId = !rawMetaPlan || isSeatAddon ? "SANDBOX_FREE" : rawMetaPlan;
    const extraSeatsFromMeta = parseExtraSeats(
      meta.extraSeats ?? meta.seatsCount ?? (isSeatAddon ? (obj.amount_total ? Math.max(1, Math.round(Number(obj.amount_total) / 1900)) : 1) : 0)
    );

    if (email) {
      const provisioned = await provisionTenantFromBilling({
        tenantId,
        companyName: company,
        adminEmail: email,
        planId,
        extraSeats: extraSeatsFromMeta,
        stripeCustomerId: obj.customer,
        stripeSubscriptionId: obj.subscription,
        env
      });

      await markEventProcessed(env?.DB, kv, event.id, event.type, provisioned.tenantId);

      return new Response(
        JSON.stringify({ received: true, provisioned: true, tenantId: provisioned.tenantId }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  if (event.type === "invoice.payment_failed") {
    const obj = event.data?.object || {};
    const meta = obj.metadata || obj.subscription_details?.metadata || {};
    const email = obj.customer_details?.email || obj.customer_email || meta.adminEmail;
    const targetTenant = await resolveExistingTenantId(env?.DB, kv, {
      metaTenantId: meta.tenantId,
      stripeCustomerId: obj.customer,
      adminEmail: email,
      fallbackCompany: null
    }).catch(() => null);

    if (targetTenant && env?.DB) {
      await env.DB.prepare("UPDATE tenants SET status = 'PAST_DUE' WHERE tenant_id = ?")
        .bind(targetTenant)
        .run();
    }
    await markEventProcessed(env?.DB, kv, event.id, event.type, targetTenant);
    return new Response(JSON.stringify({ received: true, status: "PAST_DUE" }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }

  if (event.type === "customer.subscription.deleted") {
    const sub = event.data?.object || {};
    const email = sub.customer_details?.email || sub.customer_email || sub.metadata?.adminEmail;
    const targetTenant = await resolveExistingTenantId(env?.DB, kv, {
      metaTenantId: sub.metadata?.tenantId,
      stripeCustomerId: sub.customer,
      adminEmail: email,
      fallbackCompany: null
    }).catch(() => null);

    if (targetTenant && env?.DB) {
      await env.DB.prepare("UPDATE tenants SET status = 'SUSPENDED' WHERE tenant_id = ?")
        .bind(targetTenant)
        .run();
    }
    await markEventProcessed(env?.DB, kv, event.id, event.type, targetTenant);
  } else if (event.id) {
    await markEventProcessed(env?.DB, kv, event.id, event.type, null);
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
}

export default handleStripeWebhook;