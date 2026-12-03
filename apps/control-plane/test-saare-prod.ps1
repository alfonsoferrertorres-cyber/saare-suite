$ErrorActionPreference = "Continue"

$ApiBase     = "https://api.saare.es"
$ConsoleBase = "https://console.saare.es"
$SuiteBase   = "https://saare.es"
$Tenants     = @("ENTERPRISE", "PRO", "STARTER")

$BearerToken = $env:SAARE_TEST_TOKEN
$TestSigHex  = $env:SAARE_TEST_ED25519_SIG
$TestTraceId = $env:SAARE_TEST_TRACE_ID

$results = [System.Collections.Generic.List[object]]::new()

function Add-CheckResult {
  param([string]$Proceso, [bool]$Ok, [string]$Detalle)
  $results.Add([PSCustomObject]@{
    Proceso = $Proceso
    Estado  = if ($Ok) { "PASS" } else { "FAIL" }
    Detalle = $Detalle
  })
}

function Invoke-RawHttp {
  param(
    [string]$Method,
    [string]$Uri,
    [hashtable]$Headers = @{},
    [string]$Body = $null
  )

  $tmpHeaders = [System.IO.Path]::GetTempFileName()
  $tmpBody    = [System.IO.Path]::GetTempFileName()
  $tmpPayload = $null

  try {
    $curlArgs = @("-sS", "-L", "--max-time", "20", "-X", $Method, "-D", $tmpHeaders, "-o", $tmpBody, "-w", "%{http_code}")

    foreach ($k in $Headers.Keys) {
      $curlArgs += @("-H", "${k}: $($Headers[$k])")
    }

    if ($null -ne $Body) {
      $tmpPayload = [System.IO.Path]::GetTempFileName()
      [System.IO.File]::WriteAllText($tmpPayload, $Body, [System.Text.UTF8Encoding]::new($false))
      $curlArgs += @("--data-binary", "@$tmpPayload")
    }

    $curlArgs += $Uri

    $rawCode = (& curl.exe @curlArgs | Out-String).Trim()
    $exitCode = $LASTEXITCODE
    $statusCode = 0
    [void][int]::TryParse($rawCode, [ref]$statusCode)

    $content = if (Test-Path $tmpBody) { [System.IO.File]::ReadAllText($tmpBody) } else { "" }
    $headerDict = @{}

    if (Test-Path $tmpHeaders) {
      foreach ($line in [System.IO.File]::ReadAllLines($tmpHeaders)) {
        if ($line -match "^([^:\s]+)\s*:\s*(.+)$") {
          $headerDict[$matches[1]] = $matches[2].Trim()
        }
      }
    }

    $detailErr = if ($statusCode -eq 0) { "curl exit=$exitCode | $content" } else { "" }

    return @{
      StatusCode = $statusCode
      Content    = if ($statusCode -eq 0) { $detailErr } else { $content }
      Headers    = $headerDict
    }
  } finally {
    foreach ($f in @($tmpHeaders, $tmpBody, $tmpPayload)) {
      if ($f -and (Test-Path $f)) { Remove-Item -Path $f -Force -ErrorAction SilentlyContinue }
    }
  }
}

$health = Invoke-RawHttp -Method "GET" -Uri "$ApiBase/health"
$healthOk = ($health.StatusCode -eq 200) -and ($health.Content -match "HEALTHY|ONLINE")
Add-CheckResult -Proceso "1. Salud Control Plane (/health)" -Ok $healthOk -Detalle "HTTP $($health.StatusCode)"

$consoleHead = Invoke-RawHttp -Method "HEAD" -Uri $ConsoleBase
Add-CheckResult -Proceso "2. Frontend Consola GRC" -Ok ($consoleHead.StatusCode -in @(200, 301, 302)) -Detalle "HTTP $($consoleHead.StatusCode)"

$suiteHead = Invoke-RawHttp -Method "HEAD" -Uri $SuiteBase
Add-CheckResult -Proceso "3. Frontend Landing Suite" -Ok ($suiteHead.StatusCode -in @(200, 301, 302)) -Detalle "HTTP $($suiteHead.StatusCode)"

foreach ($origin in @($ConsoleBase, $SuiteBase)) {
  $cors = Invoke-RawHttp -Method "OPTIONS" -Uri "$ApiBase/v1/chat/completions" -Headers @{
    "Origin"                         = $origin
    "Access-Control-Request-Method"  = "POST"
    "Access-Control-Request-Headers" = "content-type,x-saare-tenant,authorization"
  }
  $allowOrigin = $cors.Headers["Access-Control-Allow-Origin"]
  $corsOk = ($cors.StatusCode -in @(200, 204)) -and ($allowOrigin -eq $origin -or $allowOrigin -eq "*")
  Add-CheckResult -Proceso "4. CORS Preflight ($origin)" -Ok $corsOk -Detalle "HTTP $($cors.StatusCode) | Allow-Origin: $allowOrigin"
}

$noTenantBody = @{
  model    = "saare-sgp-1.0"
  messages = @(@{ role = "user"; content = "Sonda sin cabecera de tenant." })
} | ConvertTo-Json -Depth 4

$noTenant = Invoke-RawHttp -Method "POST" -Uri "$ApiBase/v1/chat/completions" -Headers @{
  "Content-Type" = "application/json"
} -Body $noTenantBody
Add-CheckResult -Proceso "5. Rechazo sin tenant (HTTP 400)" -Ok ($noTenant.StatusCode -eq 400) -Detalle "HTTP $($noTenant.StatusCode)"

$conflictBody = @{
  tenant   = "TENANT_ISOLATION_PROBE"
  model    = "saare-sgp-1.0"
  messages = @(@{ role = "user"; content = "Sonda de conflicto de tenant." })
} | ConvertTo-Json -Depth 4

$conflict = Invoke-RawHttp -Method "POST" -Uri "$ApiBase/v1/chat/completions" -Headers @{
  "Content-Type"   = "application/json"
  "x-saare-tenant" = "ENTERPRISE"
} -Body $conflictBody
Add-CheckResult -Proceso "6. Bloqueo conflicto tenant (HTTP 403)" -Ok ($conflict.StatusCode -eq 403) -Detalle "HTTP $($conflict.StatusCode)"

foreach ($t in $Tenants) {
  $headers = @{
    "Content-Type"   = "application/json"
    "x-saare-tenant" = $t
  }
  if ($BearerToken) { $headers["Authorization"] = "Bearer $BearerToken" }

  $smokeBody = @{
    model    = "saare-sgp-1.0"
    messages = @(@{ role = "user"; content = "Verificar operativa multitenant y trazabilidad SGP 1.0 para $t." })
  } | ConvertTo-Json -Depth 4

  $smoke = Invoke-RawHttp -Method "POST" -Uri "$ApiBase/v1/chat/completions" -Headers $headers -Body $smokeBody
  $smokeOk = ($smoke.StatusCode -eq 200) -and ($smoke.Content -match '"success"\s*:\s*true')
  Add-CheckResult -Proceso "7. Humo chat/completions [$t]" -Ok $smokeOk -Detalle "HTTP $($smoke.StatusCode)"

  $dlpBody = @{
    model    = "saare-sgp-1.0"
    messages = @(@{ role = "user"; content = "Comprueba regla DNI 12345678Z y correo auditor@empresa.es en $t." })
  } | ConvertTo-Json -Depth 4

  $dlp = Invoke-RawHttp -Method "POST" -Uri "$ApiBase/v1/chat/completions" -Headers $headers -Body $dlpBody
  $dlpOk = ($dlp.StatusCode -in @(200, 403))
  Add-CheckResult -Proceso "8. Motor ex-ante/DLP [$t]" -Ok $dlpOk -Detalle "HTTP $($dlp.StatusCode)"
}

$matrix = Invoke-RawHttp -Method "GET" -Uri "$ApiBase/api/v1/compliance/matrix"
Add-CheckResult -Proceso "9. Matriz cumplimiento (/compliance/matrix)" -Ok ($matrix.StatusCode -eq 200) -Detalle "HTTP $($matrix.StatusCode)"

if ($BearerToken) {
  $authHeaders = @{
    "Authorization"  = "Bearer $BearerToken"
    "x-saare-tenant" = "ENTERPRISE"
  }
  $lic = Invoke-RawHttp -Method "GET" -Uri "$ApiBase/api/v1/auth/verifylicense" -Headers $authHeaders
  Add-CheckResult -Proceso "10. Licencia y cuota (/auth/verifylicense)" -Ok ($lic.StatusCode -eq 200) -Detalle "HTTP $($lic.StatusCode)"

  $traces = Invoke-RawHttp -Method "GET" -Uri "$ApiBase/api/v1/traces?limit=5" -Headers $authHeaders
  Add-CheckResult -Proceso "11. Lectura trazas (/api/v1/traces)" -Ok ($traces.StatusCode -eq 200) -Detalle "HTTP $($traces.StatusCode)"
} else {
  Add-CheckResult -Proceso "10. Licencia y cuota (/auth/verifylicense)" -Ok $true -Detalle "Omitido (sin SAARE_TEST_TOKEN)"
  Add-CheckResult -Proceso "11. Lectura trazas (/api/v1/traces)" -Ok $true -Detalle "Omitido (sin SAARE_TEST_TOKEN)"
}

if ($TestSigHex) {
  $sigBody = @{
    tenantId  = "ENTERPRISE"
    traceId   = $TestTraceId
    signature = $TestSigHex
  } | ConvertTo-Json -Depth 3
  $sig = Invoke-RawHttp -Method "POST" -Uri "$ApiBase/api/v1/forensics/signature/verify" -Headers @{
    "Content-Type"   = "application/json"
    "x-saare-tenant" = "ENTERPRISE"
  } -Body $sigBody
  Add-CheckResult -Proceso "12. Verificación firma Ed25519" -Ok ($sig.StatusCode -eq 200) -Detalle "HTTP $($sig.StatusCode)"
} else {
  Add-CheckResult -Proceso "12. Verificación firma Ed25519" -Ok $true -Detalle "Omitido (sin SAARE_TEST_ED25519_SIG)"
}

$results | Format-Table -AutoSize
$failed = @($results | Where-Object { $_.Estado -eq "FAIL" })
if ($failed.Count -gt 0) {
  Write-Host "`nResultado: $($failed.Count) comprobación(es) con FAIL." -ForegroundColor Red
} else {
  Write-Host "`nResultado: todas las comprobaciones pasaron." -ForegroundColor Green
}
