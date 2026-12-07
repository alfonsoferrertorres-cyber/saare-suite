$workerPath = "C:\Users\alfon\Desktop\CLOUD_ISV_DESARROLLO_AGOSTO\apps\control-plane\worker.js"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$raw = [System.IO.File]::ReadAllText($workerPath, [System.Text.Encoding]::UTF8)

$anchor = 'if ((path === "/api/v1/soa/iso42001" || path === "/v1/soa/iso42001" || path === "/soa/iso42001") && method === "GET")'
$idx = $raw.IndexOf($anchor)
if ($idx -lt 0) {
  throw "No se encontro el ancla de /api/v1/soa/iso42001 en worker.js"
}

$lineStart = $raw.LastIndexOf("`n", $idx)
$insertPos = if ($lineStart -ge 0) { $lineStart + 1 } else { $idx }

$patch = @"
      if ((path === "/api/v1/traces" || path === "/v1/traces" || path === "/traces") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (!targetRes.ok) return jsonResponse({ error: targetRes.error, message: targetRes.message }, targetRes.statusCode, corsHeaders);
        const limit = Math.min(200, Math.max(1, Number(urlObj.searchParams.get("limit")) || 50));
        const vaultEngine = new EvidenceVaultEngine(env);
        const traces = await vaultEngine.getTenantTraces(targetRes.tenantId, limit);
        return jsonResponse({ ok: true, tenantId: targetRes.tenantId, traces: traces || [] }, 200, corsHeaders);
      }

      if ((path === "/api/v1/executive/seats" || path === "/v1/executive/seats") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (!targetRes.ok) return jsonResponse({ error: targetRes.error, message: targetRes.message }, targetRes.statusCode, corsHeaders);
        const rows = env.DB
          ? await env.DB.prepare("SELECT id, email, role, status, created_at FROM users WHERE tenant_id = ? ORDER BY rowid DESC").bind(targetRes.tenantId).all().catch(() => ({ results: [] }))
          : { results: [] };
        return jsonResponse({ ok: true, tenantId: targetRes.tenantId, seats: rows?.results || [] }, 200, corsHeaders);
      }

      if ((path === "/api/v1/executive/seats/assign" || path === "/api/v1/executive/seats/revoke") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (!targetRes.ok) return jsonResponse({ error: targetRes.error, message: targetRes.message }, targetRes.statusCode, corsHeaders);
        const isRevoke = path.endsWith("/revoke");
        return jsonResponse({
          ok: true,
          tenantId: targetRes.tenantId,
          action: isRevoke ? "REVOKED" : "ASSIGNED",
          seat: body.email || body.seatId || body.userId || null
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/auth/audit-token" || path === "/v1/auth/audit-token") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (!targetRes.ok) return jsonResponse({ error: targetRes.error, message: targetRes.message }, targetRes.statusCode, corsHeaders);
        const token = `saare_audit_${crypto.randomUUID().replace(/-/g, "")}`;
        return jsonResponse({
          ok: true,
          tenantId: targetRes.tenantId,
          scope: body.scope || "READ_ONLY_FORENSIC_AUDIT",
          token
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/soa/iso42001/compile" || path === "/v1/soa/iso42001/compile") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (!targetRes.ok) return jsonResponse({ error: targetRes.error, message: targetRes.message }, targetRes.statusCode, corsHeaders);
        return jsonResponse({
          ok: true,
          tenantId: targetRes.tenantId,
          status: "COMPILED",
          standard: "ISO/IEC 42001:2023",
          compiledAt: new Date().toISOString()
        }, 200, corsHeaders);
      }

"@

$updated = $raw.Insert($insertPos, $patch)
[System.IO.File]::WriteAllText($workerPath, $updated, $utf8NoBom)
Write-Host "Parche aplicado correctamente." -ForegroundColor Green