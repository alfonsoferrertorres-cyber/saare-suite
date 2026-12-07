$workerPath = "C:\Users\alfon\Desktop\CLOUD_ISV_DESARROLLO_AGOSTO\apps\control-plane\worker.js"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$raw = [System.IO.File]::ReadAllText($workerPath, [System.Text.Encoding]::UTF8)

if ($raw -notmatch 'async function verifyPasswordPbkdf2\(') {
  $verifyHelper = @"
function timingSafeEqualHex(a = "", b = "") {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyPasswordPbkdf2(password = "", storedHash = "") {
  if (!password || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 1000 || !saltHex || !expectedHex) return false;
  if (saltHex.length % 2 !== 0) return false;

  const saltBytes = new Uint8Array(saltHex.length / 2);
  for (let i = 0; i < saltHex.length; i += 2) {
    saltBytes[i / 2] = parseInt(saltHex.slice(i, i + 2), 16);
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
    key,
    256
  );
  const actualHex = Array.from(new Uint8Array(derived)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqualHex(actualHex.toLowerCase(), expectedHex.toLowerCase());
}

"@
  $hashAnchor = "async function hashPasswordPbkdf2(password)"
  $hIdx = $raw.IndexOf($hashAnchor)
  if ($hIdx -ge 0) {
    $raw = $raw.Insert($hIdx, $verifyHelper)
  }
}

if ($raw -notmatch '"/api/v1/auth/login"') {
  $loginRoute = @"
      if ((path === "/api/v1/auth/login" || path === "/v1/auth/login" || path === "/auth/login") && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const email = sanitizeEmail(body.email || body.user || "");
        const password = String(body.password || "");
        const requestedTenant = normalizeTenantCode(body.tenantId || body.tenant_id || body.tenant || requestedTenantHeader || "");

        if (!isValidEmail(email) || !password) {
          return jsonResponse({
            error: "BAD_REQUEST",
            message: "Se requieren 'email' y 'password' válidos."
          }, 400, corsHeaders);
        }

        if (!env?.DB) {
          return jsonResponse({
            error: "DB_UNAVAILABLE",
            message: "Base de datos D1 no configurada para verificar credenciales."
          }, 503, corsHeaders);
        }

        await ensureD1TablesExist(env.DB);
        const userRow = await env.DB.prepare(
          "SELECT email, tenant_id, password_hash, name, company, role, is_verified FROM users WHERE email = ? LIMIT 1"
        ).bind(email).first();

        const passwordOk = userRow?.password_hash
          ? await verifyPasswordPbkdf2(password, userRow.password_hash)
          : false;

        if (!userRow || !passwordOk) {
          return unauthorizedResponse(corsHeaders, "Credenciales inválidas.");
        }

        const userTenant = normalizeTenantCode(userRow.tenant_id || userRow.company || configuredDefaultTenant || "ENTERPRISE");
        if (requestedTenant && userTenant && requestedTenant !== userTenant) {
          return tenantConflictResponse(
            corsHeaders,
            requestedTenant,
            userTenant,
            `El usuario pertenece al tenant '${userTenant}' y no a '${requestedTenant}'.`,
            "USER_TENANT_MISMATCH"
          );
        }

        let planId = PLAN_IDS.PROFESSIONAL_649;
        try {
          const tRow = await env.DB.prepare("SELECT plan_id, status FROM tenants WHERE tenant_id = ? LIMIT 1")
            .bind(userTenant)
            .first();
          if (tRow?.plan_id) planId = sanitizePlanId(tRow.plan_id);
          if (tRow?.status && String(tRow.status).toUpperCase() === "SUSPENDED") {
            return jsonResponse({
              error: "TENANT_SUSPENDED",
              message: "La cuenta del tenant está suspendida."
            }, 403, corsHeaders);
          }
        } catch (tErr) {
          console.error("[auth/login] Error consultando tenant:", tErr?.message || tErr);
        }

        const role = String(userRow.role || "CISO_ADMIN").toUpperCase();
        const auth = new AuthMiddleware(getJwtSecret(env), env);
        const token = await auth.signToken({
          sub: userRow.email,
          email: userRow.email,
          tenantId: userTenant,
          role,
          planId
        });
        const apiKey = await getOrCreateTenantLicenseKey(userTenant, env);

        return jsonResponse({
          success: true,
          ok: true,
          token,
          user: {
            email: userRow.email,
            name: userRow.name,
            company: userRow.company,
            tenantId: userTenant,
            role,
            planId,
            apiKey,
            isVerified: Boolean(userRow.is_verified)
          }
        }, 200, corsHeaders, {
          "X-SAARE-Tenant": userTenant
        });
      }

"@
  $auditAnchor = 'if ((path === "/api/v1/auth/audit-token"'
  $aIdx = $raw.IndexOf($auditAnchor)
  if ($aIdx -lt 0) {
    throw "No se encontro el ancla de /api/v1/auth/audit-token en worker.js"
  }
  $lineStart = $raw.LastIndexOf("`n", $aIdx)
  $insertPos = if ($lineStart -ge 0) { $lineStart + 1 } else { $aIdx }
  $raw = $raw.Insert($insertPos, $loginRoute)
}

$raw = $raw -replace 'const token = saare_audit_;', 'const token = `saare_audit_${crypto.randomUUID().replace(/-/g, "")}`;'
$raw = $raw -replace 'if \(!targetRes\.ok\) return jsonResponse\(\{ error: targetRes\.error, message: targetRes\.message \}, targetRes\.statusCode, corsHeaders\);', 'if (targetRes.conflict) return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);'

[System.IO.File]::WriteAllText($workerPath, $raw, $utf8NoBom)
Write-Host "Handler POST /api/v1/auth/login aplicado en worker.js." -ForegroundColor Green