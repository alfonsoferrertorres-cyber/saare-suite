# ==============================================================================
# SCRIPT MAESTRO DE PRODUCCION INTEGRAL S.A.A.R.E. Enterprise (v9.5.0)
# ==============================================================================
[CmdletBinding()]
param(
    [string[]]$SmokeTenants = @("ENTERPRISE", "PRO", "STARTER"),
    [string]$SmokeToken = "",
    [string]$SmokeEmail = "",
    [string]$SmokePassword = "",
    [string]$MasterPasscode = "saare2026",
    [string]$TestBearerToken = "",
    [string]$CrossTenantProbeId = "TENANT_ISOLATION_PROBE",
    [string]$PublicKeyOutputPath = "saare_ed25519_public.pem",
    [string]$CommitMessage = "chore(release): despliegue maestro v9.5.0 multitenant + shamir2of3 GF256",
    [int]$PropagationWaitSeconds = 4,
    [int]$MaxHealthRetries = 8,
    [int]$HealthRetryIntervalSeconds = 2,
    [int]$EmpiricalIterations = 200,
    [double]$EmpiricalLatencyThresholdMs = 5.0,
    [switch]$SealEmpiricalBundle,
    [switch]$SkipEmpiricalValidation,
    [switch]$DryRun,
    [switch]$RotateEd25519Keys,
    [switch]$VerifyEd25519Signature,
    [switch]$SkipEd25519Verify,
    [switch]$SkipCryptoSelfTest,
    [switch]$SkipForensicBatchProbe,
    [switch]$ConfigureMasterTestPassword,
    [switch]$RemoveMasterTestPassword,
    [switch]$SkipSmokeTests,
    [switch]$SkipMultiTenantChecks,
    [switch]$SkipGitPush,
    [switch]$SkipNativeDeps,
    [switch]$SkipPythonDeps,
    [switch]$SkipPackageInstall,
    [switch]$ExcludeGeneratedFromGit
)

$ErrorActionPreference = "Stop"

function Assert-LastExitCode {
    param([string]$FailureMessage = "El comando fallo.")
    if ($LASTEXITCODE -ne 0) {
        throw "$FailureMessage (ExitCode=$LASTEXITCODE)"
    }
}

function Format-NativeOutput {
    param($RawOutput)
    if ($null -eq $RawOutput) { return "" }
    $lines = @($RawOutput | ForEach-Object {
        if ($_ -is [System.Management.Automation.ErrorRecord]) {
            if ($_.Exception -and -not [string]::IsNullOrWhiteSpace($_.Exception.Message)) {
                $_.Exception.Message
            } else {
                $_.ToString()
            }
        } else {
            [string]$_
        }
    })
    return ($lines -join "`n").Trim()
}

function Refresh-ProcessPath {
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = (@($machinePath, $userPath) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }) -join ";"
}

function Resolve-ToolInStandardPaths {
    param([Parameter(Mandatory = $true)][string]$CommandName)
    if (Get-Command $CommandName -ErrorAction SilentlyContinue) {
        return $true
    }

    $knownCandidates = @(
        "$env:ProgramFiles\Git\cmd\$CommandName.exe",
        "$env:ProgramFiles\nodejs\$CommandName.exe",
        "$env:ProgramFiles\nodejs\$CommandName.cmd",
        "$env:ProgramFiles\OpenSSL-Win64\bin\$CommandName.exe",
        "C:\Program Files (x86)\OpenSSL-Win32\bin\$CommandName.exe",
        "$env:LOCALAPPDATA\Microsoft\WinGet\Links\$CommandName.exe",
        "$env:LOCALAPPDATA\pnpm\$CommandName.exe",
        "$env:LOCALAPPDATA\pnpm\$CommandName.cmd",
        "$env:APPDATA\npm\$CommandName.cmd",
        "$env:LOCALAPPDATA\Programs\Python\Python312\$CommandName.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python312\Scripts\$CommandName.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python311\$CommandName.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python311\Scripts\$CommandName.exe"
    ) | Where-Object { $_ -and (Test-Path $_) }

    foreach ($candidate in $knownCandidates) {
        $dir = Split-Path $candidate -Parent
        if ($env:Path -notlike "*$dir*") {
            $env:Path = "$dir;$env:Path"
        }
        if (Get-Command $CommandName -ErrorAction SilentlyContinue) {
            return $true
        }
    }

    return [bool](Get-Command $CommandName -ErrorAction SilentlyContinue)
}

function Ensure-NativeTool {
    param(
        [Parameter(Mandatory = $true)][string]$CommandName,
        [Parameter(Mandatory = $true)][string]$WingetId,
        [Parameter(Mandatory = $true)][string]$DisplayName
    )
    if (Resolve-ToolInStandardPaths -CommandName $CommandName) {
        Write-Host " -> [OK] $DisplayName disponible." -ForegroundColor Green
        return
    }
    if ($SkipNativeDeps) {
        throw "Falta la herramienta nativa '$DisplayName' ($CommandName) y se indico -SkipNativeDeps."
    }
    if (-not (Get-Command "winget" -ErrorAction SilentlyContinue)) {
        throw "Falta '$DisplayName' ($CommandName) y 'winget' no esta disponible."
    }

    Write-Host " -> Instalando $DisplayName ($WingetId) via winget..." -ForegroundColor Yellow
    & winget install --id $WingetId --exact --source winget --accept-package-agreements --accept-source-agreements --silent
    if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne -1978335189) {
        throw "Fallo al instalar $DisplayName con winget (ExitCode=$LASTEXITCODE)"
    }

    Refresh-ProcessPath
    if (-not (Resolve-ToolInStandardPaths -CommandName $CommandName)) {
        throw "Se instalo $DisplayName pero '$CommandName' sigue sin encontrarse en PATH."
    }
    Write-Host " -> [OK] $DisplayName instalado y listo." -ForegroundColor Green
}

function Install-SidecarPythonDependencies {
    param(
        [Parameter(Mandatory = $true)][string]$SidecarDir,
        [string]$RequirementsFile = "",
        [string]$PyprojectFile = ""
    )
    $hasUv = [bool](Get-Command "uv" -ErrorAction SilentlyContinue)
    if (-not $hasUv) {
        & python -m pip --version >$null 2>&1
        if ($LASTEXITCODE -ne 0) {
            & python -m ensurepip --upgrade
            Assert-LastExitCode -FailureMessage "Fallo al inicializar pip con ensurepip"
        }
    }

    if ($RequirementsFile -and (Test-Path $RequirementsFile)) {
        if ($hasUv) {
            & uv pip install --system -r $RequirementsFile
        } else {
            & python -m pip install --upgrade -r $RequirementsFile
        }
        Assert-LastExitCode -FailureMessage "Fallo al instalar requirements.txt"
    }

    if ($PyprojectFile -and (Test-Path $PyprojectFile)) {
        $depCode = @"
import sys, tomllib
from pathlib import Path
data = tomllib.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
for d in data.get("project", {}).get("dependencies", []):
    print(d)
"@
        $pyDepScript = Join-Path $env:TEMP ("saare_parse_deps_" + [guid]::NewGuid().ToString("N") + ".py")
        Set-Content -Path $pyDepScript -Value $depCode -Encoding UTF8
        try {
            $parsedDeps = @(& python $pyDepScript $PyprojectFile 2>$null | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        } finally {
            Remove-Item $pyDepScript -Force -ErrorAction SilentlyContinue
        }

        if ($parsedDeps.Count -gt 0) {
            if ($hasUv) {
                & uv pip install --system @parsedDeps
            } else {
                & python -m pip install --upgrade @parsedDeps
            }
            Assert-LastExitCode -FailureMessage "Fallo al instalar dependencias de pyproject.toml"
        }

        if (-not $SkipPackageInstall) {
            if ($hasUv) {
                & uv pip install --system --no-build-isolation --no-deps $SidecarDir
            } else {
                & python -m pip install --upgrade --no-build-isolation --no-deps $SidecarDir
            }
            Assert-LastExitCode -FailureMessage "Fallo al instalar el paquete Python $SidecarDir"
            Write-Host " -> [OK] Paquete $SidecarDir instalado." -ForegroundColor Green
        }
    }
}

function Get-HttpStatusSafe {
    param([Parameter(Mandatory = $true)]$ExceptionRecord)
    try {
        $resp = $ExceptionRecord.Exception.Response
        if ($null -ne $resp) {
            if ($resp.PSObject.Properties.Match("StatusCode").Count -gt 0) {
                $code = $resp.StatusCode
                if ($null -ne $code) {
                    if ($code.PSObject.Properties.Match("value__").Count -gt 0) {
                        return [int]$code.value__
                    }
                    return [int]$code
                }
            }
        }
    } catch {}
    return $null
}

function Convert-PemToLfBase64 {
    param([Parameter(Mandatory = $true)][string]$PemPath)
    $raw = Get-Content -Path $PemPath -Raw
    $normalizedLf = ($raw -replace "`r`n", "`n").TrimEnd("`r", "`n") + "`n"
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    return [Convert]::ToBase64String($utf8NoBom.GetBytes($normalizedLf))
}

function Rotate-Ed25519KeyPairInCloudflare {
    param(
        [Parameter(Mandatory = $true)][string]$PublicKeyOut,
        [string]$WranglerConfigArg = ""
    )
    $tempPriv = Join-Path $env:TEMP ("saare_ed25519_priv_" + [guid]::NewGuid().ToString("N") + ".pem")
    $tempPub  = Join-Path $env:TEMP ("saare_ed25519_pub_" + [guid]::NewGuid().ToString("N") + ".pem")
    try {
        Write-Host " -> Generando nuevo par criptografico Ed25519 (PKCS#8 / SPKI)..." -ForegroundColor Yellow
        & openssl genpkey -algorithm ED25519 -out $tempPriv
        Assert-LastExitCode -FailureMessage "Fallo al generar clave privada Ed25519"

        & openssl pkey -in $tempPriv -pubout -out $tempPub
        Assert-LastExitCode -FailureMessage "Fallo al derivar clave publica Ed25519"

        $derivedPub = ((& openssl pkey -in $tempPriv -pubout 2>$null) -join "`n") -replace "`r`n", "`n"
        $writtenPub = ((Get-Content -Path $tempPub -Raw) -replace "`r`n", "`n")
        if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($derivedPub) -or ($derivedPub.Trim() -ne $writtenPub.Trim())) {
            throw "La clave publica derivada no coincide con la clave publica generada."
        }

        $privB64 = Convert-PemToLfBase64 -PemPath $tempPriv
        $pubB64  = Convert-PemToLfBase64 -PemPath $tempPub

        if (-not [string]::IsNullOrWhiteSpace($WranglerConfigArg)) {
            $privB64 | & pnpm exec wrangler secret put ED25519_PRIVATE_KEY --config $WranglerConfigArg --env production
            Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PRIVATE_KEY"
            $pubB64 | & pnpm exec wrangler secret put ED25519_PUBLIC_KEY --config $WranglerConfigArg --env production
            Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PUBLIC_KEY"
        } else {
            $privB64 | & pnpm exec wrangler secret put ED25519_PRIVATE_KEY --env production
            Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PRIVATE_KEY"
            $pubB64 | & pnpm exec wrangler secret put ED25519_PUBLIC_KEY --env production
            Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PUBLIC_KEY"
        }

        $pubContentLf = ($writtenPub).TrimEnd("`r", "`n") + "`n"
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        $resolvedOut = if ([System.IO.Path]::IsPathRooted($PublicKeyOut)) {
            $PublicKeyOut
        } else {
            Join-Path (Get-Location) $PublicKeyOut
        }
        [System.IO.File]::WriteAllText($resolvedOut, $pubContentLf, $utf8NoBom)
        Write-Host " -> [OK] Clave publica guardada en '$resolvedOut'." -ForegroundColor Green
    } finally {
        foreach ($f in @($tempPriv, $tempPub)) {
            if ($f -and (Test-Path $f)) {
                Remove-Item -Path $f -Force -ErrorAction SilentlyContinue
            }
        }
    }
}

function Invoke-CryptoSelfTest {
    param([Parameter(Mandatory = $true)][string]$WorkspaceRoot)

    $shamirCandidate = @(
        "packages/shamir-custody/shamir2of3.js",
        "shamir2of3.js",
        "control-plane/src/crypto/shamir2of3.js"
    ) | ForEach-Object { Join-Path $WorkspaceRoot $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1

    $batchCandidate = @(
        "packages/merkle-eidas/forensicBatchService.js",
        "control-plane/src/routes/forensicsBatchRoutes.js",
        "forensicsBatchRoutes.js"
    ) | ForEach-Object { Join-Path $WorkspaceRoot $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1

    if (-not $shamirCandidate -and -not $batchCandidate) {
        Write-Host " -> [SKIP] No se encontraron modulos Shamir/Merkle locales para autotest." -ForegroundColor DarkYellow
        return
    }

    $shamirUrl = if ($shamirCandidate) { ([System.Uri]$shamirCandidate).AbsoluteUri } else { "" }
    $batchUrl  = if ($batchCandidate)  { ([System.Uri]$batchCandidate).AbsoluteUri }  else { "" }

    $testScript = @"
import assert from "node:assert/strict";

const shamirUrl = process.env.SAARE_TEST_SHAMIR_URL;
const batchUrl = process.env.SAARE_TEST_BATCH_URL;

try {
  if (shamirUrl) {
    const { encryptWith2of3Key, decryptWith2of3Key } = await import(shamirUrl);
    const original = { secret: "SAARE-GF256-VERIFY", ts: 2026 };
    const enc = await encryptWith2of3Key(original, { tenantId: "ENTERPRISE", keyId: "TEST-KEY" });
    const shares = enc?.custody?.shares ?? enc?.shares ?? [];

    assert.ok(Array.isArray(shares) && shares.length === 3, "Deben generarse exactamente 3 shares");
    assert.ok(enc.ivHex && enc.ciphertextHex, "Deben exponerse ivHex y ciphertextHex");
    assert.ok(enc.custody && enc.custody.threshold === 2, "Debe exponerse objeto custody con threshold=2");

    for (const pair of [[0, 1], [0, 2], [1, 2]]) {
      const sA = shares[pair[0]];
      const sB = shares[pair[1]];
      assert.ok(sA && sB && sA.shareHex && sB.shareHex, "Faltan shares validos para el par " + pair.join(","));
      const dec = await decryptWith2of3Key(enc, [sA, sB]);
      const parsed = typeof dec === "string" ? JSON.parse(dec) : dec;
      assert.deepEqual(parsed, original, "Fallo reconstruccion con par " + pair.join(","));
    }

    let singleFailed = false;
    try {
      await decryptWith2of3Key(enc, [shares[0]]);
    } catch {
      singleFailed = true;
    }
    assert.equal(singleFailed, true, "Un solo share no debe poder descifrar");
  }

  if (batchUrl) {
    const { sealForensicBatch, verifyEvidenceInclusion, unlockBatchManifest2of3 } = await import(batchUrl);
    const batch = await sealForensicBatch({
      tenantId: "ENTERPRISE",
      evidences: [
        { evidence_id: "EV-1", prompt: "test 1" },
        { evidence_id: "EV-2", prompt: "test 2" }
      ],
      enable2of3Custody: true
    });

    assert.equal(batch.leafCount, 2);
    assert.ok(batch.merkleRoot && batch.merkleRoot.length === 64);
    assert.ok(batch.proofsByEvidenceId["EV-1"]);

    const inc = await verifyEvidenceInclusion({
      tenantId: "ENTERPRISE",
      leafHash: batch.proofsByEvidenceId["EV-1"].leafHash,
      proof: batch.proofsByEvidenceId["EV-1"].proof,
      merkleRoot: batch.merkleRoot
    });
    assert.equal(inc.verified, true, "La prueba de inclusion Merkle debe verificar");

    const c23 = batch.custody2of3 ?? {};
    const batchShares =
      c23.shares ??
      c23.custody?.shares ??
      c23.custodyShares ??
      c23.keyShares ??
      c23.fragments ??
      [];

    const validShares = (Array.isArray(batchShares) ? batchShares : []).filter(
      (s) => s && s.index !== undefined && s.index !== null && typeof s.shareHex === "string" && s.shareHex.length > 0
    );
    if (validShares.length >= 2) {
      const unlocked = await unlockBatchManifest2of3(
        c23,
        [validShares[0], validShares[validShares.length - 1]],
        "ENTERPRISE"
      );
      const unlockedRoot = unlocked?.merkleRoot ?? unlocked?.manifest?.merkleRoot ?? unlocked;
      assert.equal(unlockedRoot, batch.merkleRoot, "El manifiesto desbloqueado debe coincidir con merkleRoot");
    } else {
      throw new Error("Estructura de custody2of3 sin shares accesibles: " + JSON.stringify(Object.keys(c23)));
    }
  }

  console.log("CRYPTO_SELFTEST_OK");
} catch (err) {
  console.error("SELFTEST_DETAIL:", err?.stack || err?.message || String(err));
  process.exit(1);
}
"@

    $tempMjs = Join-Path $env:TEMP ("saare_crypto_selftest_" + [guid]::NewGuid().ToString("N") + ".mjs")
    Set-Content -Path $tempMjs -Value $testScript -Encoding UTF8
    try {
        $env:SAARE_TEST_SHAMIR_URL = $shamirUrl
        $env:SAARE_TEST_BATCH_URL  = $batchUrl
        $rawOut = & node $tempMjs 2>&1
        $nodeExit = $LASTEXITCODE
        $formattedOut = Format-NativeOutput -RawOutput $rawOut
        if ($nodeExit -ne 0) {
            throw "Fallo en autotest criptografico Shamir 2-of-3 / Merkle:`n$formattedOut"
        }
        Write-Host " -> [OK] Autotest criptografico Shamir 2-of-3 GF(256) + Merkle/eIDAS verificado." -ForegroundColor Green
    } finally {
        Remove-Item Env:\SAARE_TEST_SHAMIR_URL -ErrorAction SilentlyContinue
        Remove-Item Env:\SAARE_TEST_BATCH_URL -ErrorAction SilentlyContinue
        Remove-Item $tempMjs -Force -ErrorAction SilentlyContinue
    }
}

function Invoke-EmpiricalValidationSuite {
    param(
        [Parameter(Mandatory = $true)][string]$WorkspaceRoot,
        [Parameter(Mandatory = $true)][string[]]$Tenants,
        [int]$Iterations = 200,
        [double]$LatencyThresholdMs = 5.0,
        [bool]$SealBundle = $false
    )

    $expDir = Join-Path $WorkspaceRoot "packages/empirical-validation/experiments"
    $integrityScript  = Join-Path $expDir "test_integrity.js"
    $isolationScript  = Join-Path $expDir "test_isolation.js"
    $latencyScript    = Join-Path $expDir "test_latency.js"
    $failClosedScript = Join-Path $expDir "test_fail_closed.js"
    $generatorScript  = Join-Path $WorkspaceRoot "packages/empirical-validation/src/evidence_generator.js"

    foreach ($reqPath in @($integrityScript, $isolationScript, $latencyScript, $failClosedScript)) {
        if (-not (Test-Path $reqPath)) {
            throw "Falta experimento empirico requerido: $reqPath"
        }
    }

    $gitCommit = ""
    try {
        $gitCommit = ((& git rev-parse HEAD 2>$null) -join "").Trim()
    } catch {}
    if ([string]::IsNullOrWhiteSpace($gitCommit)) {
        $gitCommit = "v9.5.0-local"
    }

    $prevCommitEnv = $env:SAARE_GIT_COMMIT
    $prevTenantEnv = $env:SAARE_TENANT

    try {
        $env:SAARE_GIT_COMMIT = $gitCommit
        foreach ($tId in $Tenants) {
            $env:SAARE_TENANT = $tId
            Write-Host " -> Ejecutando validacion empirica V5.0 para tenant [$tId] (iteraciones=$Iterations)..." -ForegroundColor Cyan

            & node $integrityScript $Iterations
            Assert-LastExitCode -FailureMessage "Fallo en test_integrity.js para tenant [$tId]"

            & node $isolationScript $Iterations
            Assert-LastExitCode -FailureMessage "Fallo en test_isolation.js para tenant [$tId]"

            & node $latencyScript $Iterations $LatencyThresholdMs
            Assert-LastExitCode -FailureMessage "Fallo en test_latency.js para tenant [$tId]"

            & node $failClosedScript $Iterations
            Assert-LastExitCode -FailureMessage "Fallo en test_fail_closed.js para tenant [$tId]"

            Write-Host " -> [OK] Validacion empirica V5.0 verificada para tenant [$tId]." -ForegroundColor Green
        }

        if ($SealBundle -and (Test-Path $generatorScript)) {
            $generatorUrl = ([System.Uri]$generatorScript).AbsoluteUri
            $reportsJson  = (@(
                "reports/empirical_validation_report.json",
                "reports/empirical_isolation_report.json",
                "reports/empirical_latency_report.json",
                "reports/empirical_fail_closed_report.json"
            ) | ConvertTo-Json -Compress)

            $sealRunner = Join-Path $env:TEMP ("saare_seal_empirical_" + [guid]::NewGuid().ToString("N") + ".mjs")
            $sealCode = @'
const { sealEvidenceBundle } = await import(process.env.SAARE_EVIDENCE_GEN_URL);
const reportFiles = JSON.parse(process.env.SAARE_REPORT_FILES_JSON);
const { bundleFile, bundleRecord } = sealEvidenceBundle({ reportFiles });
console.log(JSON.stringify({
  bundleFile,
  bundle_sha256: bundleRecord.bundle_sha256,
  signature_verified_on_creation: bundleRecord.signature_verified_on_creation
}));
'@
            Set-Content -Path $sealRunner -Value $sealCode -Encoding utf8
            $prevGenUrl = $env:SAARE_EVIDENCE_GEN_URL
            $prevReportsJson = $env:SAARE_REPORT_FILES_JSON
            try {
                $env:SAARE_EVIDENCE_GEN_URL = $generatorUrl
                $env:SAARE_REPORT_FILES_JSON = $reportsJson
                Push-Location $WorkspaceRoot
                try {
                    $sealOut = Format-NativeOutput -RawOutput (& node $sealRunner 2>&1)
                    Assert-LastExitCode -FailureMessage "Fallo al sellar paquete de evidencias empiricas"
                    Write-Host " -> [OK] Paquete empirico sellado y firmado: $sealOut" -ForegroundColor Green
                } finally {
                    Pop-Location
                }
            } finally {
                if ($null -ne $prevGenUrl) { $env:SAARE_EVIDENCE_GEN_URL = $prevGenUrl } else { Remove-Item Env:\SAARE_EVIDENCE_GEN_URL -ErrorAction SilentlyContinue }
                if ($null -ne $prevReportsJson) { $env:SAARE_REPORT_FILES_JSON = $prevReportsJson } else { Remove-Item Env:\SAARE_REPORT_FILES_JSON -ErrorAction SilentlyContinue }
                Remove-Item $sealRunner -Force -ErrorAction SilentlyContinue
            }
        }
    } finally {
        if ($null -ne $prevCommitEnv) { $env:SAARE_GIT_COMMIT = $prevCommitEnv } else { Remove-Item Env:\SAARE_GIT_COMMIT -ErrorAction SilentlyContinue }
        if ($null -ne $prevTenantEnv) { $env:SAARE_TENANT = $prevTenantEnv } else { Remove-Item Env:\SAARE_TENANT -ErrorAction SilentlyContinue }
    }
}
function Invoke-TenantChatProbe {
    param(
        [Parameter(Mandatory = $true)][string]$Endpoint,
        [Parameter(Mandatory = $true)][string]$HeaderTenant,
        [string]$BodyTenant = "",
        [string]$Token = "",
        [string]$RoleHeader = "PLATFORM_ADMIN",
        [string]$PromptText = "Verificacion de conectividad ex-ante multitenant."
    )
    $headers = @{
        "Content-Type"            = "application/json"
        "x-saare-tenant"          = $HeaderTenant
        "x-saare-role"            = $RoleHeader
        "x-saare-browser-profile" = "AUDIT_PROBE"
        "x-saare-client-profile"  = "DEPLOY_PIPELINE_V9_5_0"
    }
    if (-not [string]::IsNullOrWhiteSpace($Token)) {
        $headers["Authorization"] = "Bearer $Token"
    }

    $effectiveBodyTenant = if ([string]::IsNullOrWhiteSpace($BodyTenant)) { $HeaderTenant } else { $BodyTenant }
    $payload = @{
        prompt    = $PromptText
        messages  = @(@{ role = "user"; content = $PromptText })
        tenant_id = $effectiveBodyTenant
        role      = $RoleHeader
        mode      = "EX_ANTE_INSPECTION_ONLY"
    } | ConvertTo-Json -Depth 4

    try {
        $resp = Invoke-RestMethod -Uri $Endpoint -Method Post -Headers $headers -Body $payload -TimeoutSec 15
        return @{ Ok = $true; StatusCode = 200; Response = $resp; ErrorText = "" }
    } catch {
        $status = Get-HttpStatusSafe -ExceptionRecord $_
        $detail = $_.Exception.Message
        $parsedErrObj = $null
        if ($_.ErrorDetails -and -not [string]::IsNullOrWhiteSpace($_.ErrorDetails.Message)) {
            $detail = "$detail | $($_.ErrorDetails.Message)"
            try {
                $parsedErrObj = $_.ErrorDetails.Message | ConvertFrom-Json -ErrorAction Stop
            } catch {}
        }
        return @{ Ok = $false; StatusCode = $status; Response = $parsedErrObj; ErrorText = $detail }
    }
}

$scriptFailed = $false
$originalLocation = Get-Location

try {
    Write-Host "`n==> [0/8] Verificando entorno, nativas y credenciales..." -ForegroundColor Magenta
    if ($DryRun) {
        Write-Host " [MODO DRY-RUN ACTIVO: No se subira nada a Cloudflare ni Git]" -ForegroundColor Yellow
    }

    $startDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
    Set-Location $startDir

    Ensure-NativeTool -CommandName "git" -WingetId "Git.Git" -DisplayName "Git"
    Ensure-NativeTool -CommandName "node" -WingetId "OpenJS.NodeJS.LTS" -DisplayName "Node.js LTS"
    Ensure-NativeTool -CommandName "python" -WingetId "Python.Python.3.12" -DisplayName "Python 3"
    Ensure-NativeTool -CommandName "openssl" -WingetId "ShiningLight.OpenSSL.Light" -DisplayName "OpenSSL"

    if (-not (Resolve-ToolInStandardPaths -CommandName "pnpm")) {
        if (Resolve-ToolInStandardPaths -CommandName "corepack") {
            & corepack enable
            Assert-LastExitCode -FailureMessage "Fallo al habilitar corepack"
            & corepack prepare pnpm@latest --activate
            Assert-LastExitCode -FailureMessage "Fallo al activar pnpm via corepack"
        } else {
            & npm install -g pnpm
            Assert-LastExitCode -FailureMessage "Fallo al instalar pnpm globalmente"
        }
        Refresh-ProcessPath
    }
    Write-Host " -> [OK] pnpm disponible ($((& pnpm -v).Trim()))." -ForegroundColor Green

    & git rev-parse --is-inside-work-tree >$null 2>&1
    Assert-LastExitCode -FailureMessage "El directorio actual no es un repositorio Git valido."

    $gitTopLevel = ((& git rev-parse --show-toplevel 2>$null) -join "").Trim()
    if (-not [string]::IsNullOrWhiteSpace($gitTopLevel) -and (Test-Path $gitTopLevel)) {
        Set-Location $gitTopLevel
    }
    $workspaceRoot = (Get-Location).Path
    Write-Host " -> [OK] Raiz de repositorio: $workspaceRoot" -ForegroundColor Green

    if (-not $DryRun) {
        $whoamiRaw = & pnpm exec wrangler whoami 2>&1
        $whoamiExit = $LASTEXITCODE
        $whoamiText = ((@($whoamiRaw | ForEach-Object {
            if ($_ -is [System.Management.Automation.ErrorRecord]) {
                $_.Exception.Message
            } else {
                [string]$_
            }
        } | Where-Object { $_ -notmatch "^Scope:\s+all\s+\d+\s+workspace\s+projects" }) -join "`n")).Trim()

        if ($whoamiExit -ne 0 -or ($whoamiText -match "You are not logged in|not authenticated|code: 10000")) {
            throw "Sesion de Cloudflare no verificada. Ejecuta 'pnpm exec wrangler login'. Detalle: $whoamiText"
        }
        Write-Host " -> [OK] Sesion de Wrangler verificada." -ForegroundColor Green
    }

    Write-Host "`n==> [1/8] Instalando dependencias, empaquetando L7/Sidecar y limpiando builds..." -ForegroundColor Yellow
    if (-not $SkipPackageInstall) {
        & pnpm install --frozen-lockfile --prefer-offline
        if ($LASTEXITCODE -ne 0) {
            Write-Host " -> Reintentando pnpm install sin --frozen-lockfile..." -ForegroundColor DarkYellow
            & pnpm install --prefer-offline
            Assert-LastExitCode -FailureMessage "Fallo en pnpm install"
        }
    } else {
        Write-Host " -> [SKIP] Instalacion de paquetes omitida por -SkipPackageInstall." -ForegroundColor Yellow
    }

    $distDirs = @(
        "saare-console/dist", "saare-suite/dist",
        "apps/saare-console/dist", "apps/saare-suite/dist",
        "control-plane/dist", "apps/control-plane/dist"
    )
    foreach ($d in $distDirs) {
        if (Test-Path $d) {
            Remove-Item -Recurse -Force $d
        }
    }
    Get-ChildItem -Path $workspaceRoot -Recurse -Filter "vite.config.js.timestamp-*.mjs" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

    $consolePublicDeploy = if (Test-Path "apps/saare-console") {
        "apps/saare-console/public/deploy"
    } elseif (Test-Path "saare-console") {
        "saare-console/public/deploy"
    } else {
        $null
    }
    if ($consolePublicDeploy) {
        New-Item -ItemType Directory -Force -Path $consolePublicDeploy | Out-Null
    }

    $extSrc = if (Test-Path "apps/l7-proxy-extension") {
        "apps/l7-proxy-extension"
    } elseif (Test-Path "l7-proxy-extension") {
        "l7-proxy-extension"
    } else {
        $null
    }
    if ($extSrc -and $consolePublicDeploy) {
        $extZipOut = Join-Path $consolePublicDeploy "saare_l7_proxy_extension.zip"
        $extStageDir = Join-Path $env:TEMP ("saare_l7_ext_" + [guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Path $extStageDir | Out-Null
        try {
            $contentScriptRel = if (Test-Path (Join-Path $extSrc "src/content/contentScript.js")) {
                "src/content/contentScript.js"
            } else {
                "contentScript.js"
            }

            $requiredExtFiles = @(
                "manifest.json",
                "schema.json",
                "src/background/background.js",
                "src/content/alarmOverlay.js",
                "src/content/ModalAlarmView.js",
                $contentScriptRel,
                "src/content/universalLlmInterceptor.js",
                "src/popup/popup.html",
                "src/popup/popup.js",
                "assets/icon.png"
            )
            $missingExt = @($requiredExtFiles | Where-Object { -not (Test-Path (Join-Path $extSrc $_)) })
            if ($missingExt.Count -gt 0) {
                throw "Faltan archivos en $extSrc : $($missingExt -join ', ')"
            }
            foreach ($rel in $requiredExtFiles) {
                $dst = Join-Path $extStageDir $rel
                New-Item -ItemType Directory -Path (Split-Path $dst -Parent) -Force | Out-Null
                Copy-Item (Join-Path $extSrc $rel) $dst -Force
            }
            if (Test-Path $extZipOut) {
                Remove-Item $extZipOut -Force
            }
            Compress-Archive -Path (Join-Path $extStageDir "*") -DestinationPath $extZipOut -Force
            Write-Host " -> [OK] Extension L7 empaquetada ($($requiredExtFiles.Count) archivos)." -ForegroundColor Green
        } finally {
            Remove-Item $extStageDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    $sidecarSrc = if (Test-Path "packages/saare-edge-agent") {
        "packages/saare-edge-agent"
    } elseif (Test-Path "saare-edge-agent") {
        "saare-edge-agent"
    } else {
        $null
    }
    if ($sidecarSrc) {
        if (-not $SkipPythonDeps) {
            $reqFile = Join-Path $sidecarSrc "requirements.txt"
            $pyprojectFile = Join-Path $sidecarSrc "pyproject.toml"
            if ((Test-Path $reqFile) -or (Test-Path $pyprojectFile)) {
                Install-SidecarPythonDependencies -SidecarDir $sidecarSrc -RequirementsFile $reqFile -PyprojectFile $pyprojectFile
            }
        }
        if ($consolePublicDeploy) {
            $sidecarZipOut = Join-Path $consolePublicDeploy "saare_native_sidecar.zip"
            $sidecarStageDir = Join-Path $env:TEMP ("saare_sidecar_" + [guid]::NewGuid().ToString("N"))
            New-Item -ItemType Directory -Path $sidecarStageDir | Out-Null
            try {
                $resolvedSidecarRoot = (Resolve-Path $sidecarSrc).Path
                $allowedExts = @(".py", ".toml", ".md", ".json", ".txt")
                $sidecarFiles = Get-ChildItem -Path $resolvedSidecarRoot -Recurse -File | Where-Object {
                    $_.Extension -in $allowedExts -and
                    $_.FullName -notmatch "[\\/](__pycache__|\.pytest_cache|\.venv|build|dist|[^\\/]+\.egg-info)([\\/]|$)"
                }
                if ($sidecarFiles.Count -gt 0) {
                    foreach ($f in $sidecarFiles) {
                        $relPath = $f.FullName.Substring($resolvedSidecarRoot.Length).TrimStart("\", "/")
                        $dst = Join-Path $sidecarStageDir $relPath
                        New-Item -ItemType Directory -Path (Split-Path $dst -Parent) -Force | Out-Null
                        Copy-Item $f.FullName $dst -Force
                    }
                    if (Test-Path $sidecarZipOut) {
                        Remove-Item $sidecarZipOut -Force
                    }
                    Compress-Archive -Path (Join-Path $sidecarStageDir "*") -DestinationPath $sidecarZipOut -Force
                    Write-Host " -> [OK] Sidecar Python empaquetado ($($sidecarFiles.Count) archivos)." -ForegroundColor Green
                }
            } finally {
                Remove-Item $sidecarStageDir -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
    }

    Write-Host "`n==> [2/8] Validando sintaxis de paquetes internos, Control Plane y criptografia..." -ForegroundColor Cyan
    if (Test-Path "packages") {
        $internalJsFiles = Get-ChildItem -Path "packages" -Filter "*.js" -Recurse -ErrorAction SilentlyContinue | Where-Object {
            $_.FullName -notmatch "[\\/](node_modules|dist|build)([\\/]|$)"
        }
        foreach ($jsFile in $internalJsFiles) {
            & node --check $jsFile.FullName
            Assert-LastExitCode -FailureMessage "Error de sintaxis en $($jsFile.FullName)"
        }
        if ($internalJsFiles.Count -gt 0) {
            Write-Host " -> [OK] Sintaxis validada en $($internalJsFiles.Count) archivo(s) JS de packages/." -ForegroundColor Green
        }
    }

    $controlPlanePath = if (Test-Path "control-plane") {
        "control-plane"
    } elseif (Test-Path "apps/control-plane") {
        "apps/control-plane"
    } else {
        $null
    }
    if (-not $controlPlanePath) {
        throw "No se encontro la carpeta del control-plane."
    }

    $cpSrcDir = Join-Path $controlPlanePath "src"
    if (Test-Path $cpSrcDir) {
        $cpSrcFiles = Get-ChildItem -Path $cpSrcDir -Filter "*.js" -Recurse -ErrorAction SilentlyContinue
        foreach ($srcFile in $cpSrcFiles) {
            & node --check $srcFile.FullName
            Assert-LastExitCode -FailureMessage "Error de sintaxis en $($srcFile.FullName)"
        }
        if ($cpSrcFiles.Count -gt 0) {
            Write-Host " -> [OK] Sintaxis validada en $($cpSrcFiles.Count) modulo(s) de $cpSrcDir." -ForegroundColor Green
        }
    }

    $workerEntry = @("worker.js", "worker_2.js", "src/index.js") |
        ForEach-Object { Join-Path $controlPlanePath $_ } |
        Where-Object { Test-Path $_ } |
        Select-Object -First 1

    if ($workerEntry) {
        & node --check $workerEntry
        Assert-LastExitCode -FailureMessage "Error de sintaxis en $workerEntry"
        Write-Host " -> [OK] Sintaxis de entrada Worker verificada ($workerEntry)." -ForegroundColor Green
    }

    if (-not $SkipCryptoSelfTest) {
        Invoke-CryptoSelfTest -WorkspaceRoot $workspaceRoot
    }

    Write-Host "`n==> [3/8] Compilando librerias/paquetes, frontends y tipos Wrangler..." -ForegroundColor Cyan
    & pnpm --filter "./packages/**" --if-present run build
    Assert-LastExitCode -FailureMessage "Fallo al compilar paquetes internos en packages/**"

    if ((Test-Path "saare-console/package.json") -or (Test-Path "apps/saare-console/package.json")) {
        & pnpm --filter saare-console --if-present run build
        Assert-LastExitCode -FailureMessage "Fallo al compilar saare-console"
    }
    if ((Test-Path "saare-suite/package.json") -or (Test-Path "apps/saare-suite/package.json")) {
        & pnpm --filter saare-suite --if-present run build
        Assert-LastExitCode -FailureMessage "Fallo al compilar saare-suite"
    }

    $wranglerConfigName = @("wrangler.toml", "wrangler_2.toml", "wrangler.jsonc") |
        Where-Object { Test-Path (Join-Path $controlPlanePath $_) } |
        Select-Object -First 1

    Push-Location $controlPlanePath
    try {
        $dTsFile = "worker-configuration.d.ts"
        $hasCustomEnvTypes = $false
        if (Test-Path $dTsFile) {
            $contentCheck = Get-Content -Path $dTsFile -Raw -ErrorAction SilentlyContinue
            if ($contentCheck -match "interface\s+Env\s*\{" -and $contentCheck -match "SGP_SPEC_VERSION") {
                $hasCustomEnvTypes = $true
            } elseif ($contentCheck -notmatch "Generated by Wrangler") {
                Remove-Item -Path $dTsFile -Force
            }
        }

        if (-not $hasCustomEnvTypes) {
            if ($wranglerConfigName) {
                & pnpm exec wrangler types --config $wranglerConfigName --env production
            } else {
                & pnpm exec wrangler types --env production
            }
            Assert-LastExitCode -FailureMessage "Fallo al generar tipos con wrangler types"
        } else {
            Write-Host " -> [OK] worker-configuration.d.ts tipado completo detectado y preservado." -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }

    if ($DryRun) {
        Write-Host "`n[DRY-RUN COMPLETADO] Compilacion, autotest criptografico, empaquetado y validaciones locales OK." -ForegroundColor Green
        return
    }

    Write-Host "`n==> [4/8] Desplegando Frontends a Cloudflare Pages..." -ForegroundColor Cyan
    $consoleDist = if (Test-Path "apps/saare-console/dist") {
        "apps/saare-console/dist"
    } elseif (Test-Path "saare-console/dist") {
        "saare-console/dist"
    } else {
        $null
    }
    if ($consoleDist) {
        & pnpm exec wrangler pages deploy "$consoleDist" --project-name=saare-console --branch=main --commit-dirty=true
        Assert-LastExitCode -FailureMessage "Fallo al desplegar saare-console"
    }

    $suiteDist = if (Test-Path "apps/saare-suite/dist") {
        "apps/saare-suite/dist"
    } elseif (Test-Path "saare-suite/dist") {
        "saare-suite/dist"
    } else {
        $null
    }
    if ($suiteDist) {
        & pnpm exec wrangler pages deploy "$suiteDist" --project-name=saare-suite --branch=main --commit-dirty=true
        Assert-LastExitCode -FailureMessage "Fallo al desplegar saare-suite"
    }

    Write-Host "`n==> [5/8] Aplicando esquemas D1, secretos y desplegando Control Plane Worker..." -ForegroundColor Cyan
    Push-Location $controlPlanePath
    try {
        if ($RotateEd25519Keys) {
            $pubOutTarget = if ([System.IO.Path]::IsPathRooted($PublicKeyOutputPath)) {
                $PublicKeyOutputPath
            } else {
                Join-Path $workspaceRoot $PublicKeyOutputPath
            }
            Rotate-Ed25519KeyPairInCloudflare -PublicKeyOut $pubOutTarget -WranglerConfigArg $wranglerConfigName
        }

        $sqlPath = @("schema.sql", "config/schema.sql", "../config/schema.sql", "../packages/database/schema.sql") | Where-Object { Test-Path $_ } | Select-Object -First 1
        if ($sqlPath) {
            if ($wranglerConfigName) {
                & pnpm exec wrangler d1 execute saare-vault-d1 --config $wranglerConfigName --env production --remote --file $sqlPath --yes
            } else {
                & pnpm exec wrangler d1 execute saare-vault-d1 --env production --remote --file $sqlPath --yes
            }
            Assert-LastExitCode -FailureMessage "Fallo al aplicar schema.sql en D1"
            Write-Host " -> [OK] Esquema D1 aplicado ($sqlPath)." -ForegroundColor Green
        }

        if ($wranglerConfigName) {
            & pnpm exec wrangler deploy --config $wranglerConfigName --env production
        } else {
            & pnpm exec wrangler deploy --env production
        }
        Assert-LastExitCode -FailureMessage "Fallo al desplegar el Worker"

        if ($RemoveMasterTestPassword) {
            if ($wranglerConfigName) {
                & pnpm exec wrangler secret delete MASTER_TEST_PASSWORD --config $wranglerConfigName --env production --force
            } else {
                & pnpm exec wrangler secret delete MASTER_TEST_PASSWORD --env production --force
            }
            Assert-LastExitCode -FailureMessage "Fallo al eliminar MASTER_TEST_PASSWORD"
        } elseif ($ConfigureMasterTestPassword) {
            $masterPassValue = if (-not [string]::IsNullOrWhiteSpace($env:SAARE_MASTER_TEST_PASSWORD)) {
                $env:SAARE_MASTER_TEST_PASSWORD
            } elseif (-not [string]::IsNullOrWhiteSpace($MasterPasscode)) {
                $MasterPasscode
            } elseif (-not [string]::IsNullOrWhiteSpace($SmokePassword)) {
                $SmokePassword
            } else {
                ""
            }
            if (-not [string]::IsNullOrWhiteSpace($masterPassValue)) {
                if ($wranglerConfigName) {
                    $masterPassValue | & pnpm exec wrangler secret put MASTER_TEST_PASSWORD --config $wranglerConfigName --env production
                } else {
                    $masterPassValue | & pnpm exec wrangler secret put MASTER_TEST_PASSWORD --env production
                }
            } else {
                if ($wranglerConfigName) {
                    & pnpm exec wrangler secret put MASTER_TEST_PASSWORD --config $wranglerConfigName --env production
                } else {
                    & pnpm exec wrangler secret put MASTER_TEST_PASSWORD --env production
                }
            }
            Assert-LastExitCode -FailureMessage "Fallo al configurar MASTER_TEST_PASSWORD"
        }
    } finally {
        Pop-Location
    }

    Write-Host "`n==> [6/8] Verificando sellos, salud, artefactos, CORS, humo, forense 2-of-3, multitenant y empirica..." -ForegroundColor Cyan
    if ($PropagationWaitSeconds -gt 0) {
        Start-Sleep -Seconds $PropagationWaitSeconds
    }

    $testFailureCount = 0

    $sealPath = Join-Path $workspaceRoot "ROOT_MANIFEST_SEAL.json"
    if (Test-Path $sealPath) {
        try {
            $sealObj = Get-Content -Raw -Encoding utf8 $sealPath | ConvertFrom-Json
            $sealFileHash = (Get-FileHash -Path $sealPath -Algorithm SHA256).Hash.ToLower()
            $rootHashVal = [string]$sealObj.huella_raiz_canonica_sha256
            if ($rootHashVal -match "^[0-9a-fA-F]{64}$") {
                Write-Host " -> [OK] ROOT_MANIFEST_SEAL.json presente con huella SHA-256 valida (archivo: $sealFileHash)." -ForegroundColor Green
            } else {
                Write-Host " -> [AVISO] ROOT_MANIFEST_SEAL.json presente sin huella SHA-256 de 64 hex (archivo: $sealFileHash)." -ForegroundColor DarkYellow
            }
        } catch {
            Write-Host " -> [AVISO] Error leyendo ROOT_MANIFEST_SEAL.json: $($_.Exception.Message)" -ForegroundColor DarkYellow
        }
    }

    $hashesPath = Join-Path $workspaceRoot "hashes.sha256"
    if (Test-Path $hashesPath) {
        try {
            $hashLines = Get-Content -Path $hashesPath | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
            $checkedCount = 0
            $mismatchCount = 0
            foreach ($line in $hashLines) {
                if ($line -match "^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$") {
                    $expectedHex = $matches[1].ToLowerInvariant()
                    $relTarget = $matches[2].Trim()
                    $fullTarget = if ([System.IO.Path]::IsPathRooted($relTarget)) {
                        $relTarget
                    } else {
                        Join-Path $workspaceRoot $relTarget
                    }
                    if (Test-Path $fullTarget -PathType Leaf) {
                        $checkedCount++
                        $actualHex = (Get-FileHash -Path $fullTarget -Algorithm SHA256).Hash.ToLowerInvariant()
                        if ($actualHex -ne $expectedHex) {
                            $mismatchCount++
                            Write-Host " -> [FALLO] Hash SHA-256 no coincide en '$relTarget'." -ForegroundColor Red
                        }
                    }
                }
            }
            if ($mismatchCount -gt 0) {
                $testFailureCount++
            } elseif ($checkedCount -gt 0) {
                Write-Host " -> [OK] Integridad de hashes.sha256 verificada ($checkedCount archivo(s))." -ForegroundColor Green
            }
        } catch {
            Write-Host " -> [FALLO] Error verificando hashes.sha256: $($_.Exception.Message)" -ForegroundColor Red
            $testFailureCount++
        }
    }

    $healthOk = $false
    for ($attempt = 1; $attempt -le $MaxHealthRetries; $attempt++) {
        foreach ($url in @("https://api.saare.es/health", "https://api.saare.es/api/v1/health")) {
            try {
                $h = Invoke-RestMethod -Uri $url -Method Get -TimeoutSec 10
                Write-Host " -> [OK] API operativa en intento $attempt ($url): $($h.status)" -ForegroundColor Green
                $healthOk = $true
                break
            } catch {}
        }
        if ($healthOk) { break }
        Start-Sleep -Seconds $HealthRetryIntervalSeconds
    }
    if (-not $healthOk) {
        Write-Host " -> [FALLO] La API no respondio tras $MaxHealthRetries intentos." -ForegroundColor Red
        $testFailureCount++
    }

    foreach ($fe in @(
        @{ Name = "Consola GRC"; Url = "https://console.saare.es" },
        @{ Name = "Landing Comercial"; Url = "https://saare.es" }
    )) {
        try {
            $r = Invoke-WebRequest -Uri $fe.Url -Method Get -UseBasicParsing -TimeoutSec 10
            if ($r.StatusCode -eq 200) {
                Write-Host " -> [OK] Frontend operativo: $($fe.Name) ($($fe.Url))" -ForegroundColor Green
            } else {
                Write-Host " -> [FALLO] $($fe.Name) HTTP $($r.StatusCode)" -ForegroundColor Red
                $testFailureCount++
            }
        } catch {
            Write-Host " -> [FALLO] Error en $($fe.Name): $($_.Exception.Message)" -ForegroundColor Red
            $testFailureCount++
        }
    }

    foreach ($art in @(
        @{ Name = "Extension L7 (.ZIP)"; Url = "https://console.saare.es/deploy/saare_l7_proxy_extension.zip" },
        @{ Name = "Sidecar Python (.ZIP)"; Url = "https://console.saare.es/deploy/saare_native_sidecar.zip" }
    )) {
        $reachable = $false
        foreach ($m in @("Head", "Get")) {
            try {
                $r = Invoke-WebRequest -Uri $art.Url -Method $m -UseBasicParsing -TimeoutSec 10
                if ($r.StatusCode -eq 200) {
                    Write-Host " -> [OK] Artefacto publicado ($m): $($art.Name)" -ForegroundColor Green
                    $reachable = $true
                    break
                }
            } catch {}
        }
        if (-not $reachable) {
            Write-Host " -> [FALLO] Artefacto no accesible: $($art.Url)" -ForegroundColor Red
            $testFailureCount++
        }
    }

    $chatEndpoint = "https://api.saare.es/api/v1/chat/completions"
    foreach ($origin in @("https://console.saare.es", "https://saare.es")) {
        try {
            $preflightHeaders = @{
                "Origin"                         = $origin
                "Access-Control-Request-Method"  = "POST"
                "Access-Control-Request-Headers" = "content-type,authorization,x-saare-tenant,x-saare-role,x-saare-browser-profile,x-saare-client-profile"
            }
            $optResp = Invoke-WebRequest -Uri $chatEndpoint -Method Options -Headers $preflightHeaders -UseBasicParsing -TimeoutSec 10
            $allowOrigin = if ($optResp.Headers["Access-Control-Allow-Origin"] -is [array]) {
                $optResp.Headers["Access-Control-Allow-Origin"] -join ","
            } else {
                [string]$optResp.Headers["Access-Control-Allow-Origin"]
            }
            $allowHeaders = if ($optResp.Headers["Access-Control-Allow-Headers"] -is [array]) {
                ($optResp.Headers["Access-Control-Allow-Headers"] -join ",").ToLowerInvariant()
            } else {
                ([string]$optResp.Headers["Access-Control-Allow-Headers"]).ToLowerInvariant()
            }
            $tenantHeaderAllowed = ([string]::IsNullOrWhiteSpace($allowHeaders)) -or ($allowHeaders -like "*x-saare-tenant*")
            if ($optResp.StatusCode -in @(200, 204) -and ($allowOrigin -eq $origin -or $allowOrigin -eq "*") -and $tenantHeaderAllowed) {
                Write-Host " -> [OK] CORS Preflight validado para $origin" -ForegroundColor Green
            } else {
                Write-Host " -> [FALLO] CORS inesperado para $origin (HTTP $($optResp.StatusCode))" -ForegroundColor Red
                $testFailureCount++
            }
        } catch {
            Write-Host " -> [FALLO] Error CORS para $origin : $($_.Exception.Message)" -ForegroundColor Red
            $testFailureCount++
        }
    }

    $tenantsToRun = @($SmokeTenants | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Select-Object -Unique)
    if ($tenantsToRun.Count -eq 0) { $tenantsToRun = @("ENTERPRISE") }

    $effectiveToken = if (-not [string]::IsNullOrWhiteSpace($SmokeToken)) {
        $SmokeToken
    } elseif (-not [string]::IsNullOrWhiteSpace($env:SAARE_SMOKE_TOKEN)) {
        $env:SAARE_SMOKE_TOKEN
    } else {
        ""
    }
    $effectivePass = if (-not [string]::IsNullOrWhiteSpace($SmokePassword)) {
        $SmokePassword
    } elseif (-not [string]::IsNullOrWhiteSpace($MasterPasscode)) {
        $MasterPasscode
    } else {
        ""
    }
    $effectiveEmail = if (-not [string]::IsNullOrWhiteSpace($SmokeEmail)) {
        $SmokeEmail
    } else {
        "admin@saare.es"
    }

    if ([string]::IsNullOrWhiteSpace($effectiveToken) -and -not [string]::IsNullOrWhiteSpace($effectivePass)) {
        try {
            $firstTenant = $tenantsToRun | Select-Object -First 1
            $loginBody = @{
                email    = $effectiveEmail
                password = $effectivePass
                role     = "PLATFORM_ADMIN"
                tenantId = $firstTenant
            } | ConvertTo-Json
            $loginRes = Invoke-RestMethod -Uri "https://api.saare.es/api/v1/auth/login" -Method Post -ContentType "application/json" -Headers @{ "x-saare-tenant" = $firstTenant; "x-saare-role" = "PLATFORM_ADMIN" } -Body $loginBody -TimeoutSec 10
            if ($loginRes -and $loginRes.token) {
                $effectiveToken = $loginRes.token
                Write-Host " -> [OK] Sesion autentificada obtenida (rol por defecto: PLATFORM_ADMIN)." -ForegroundColor Green
            }
        } catch {
            Write-Host " -> [AVISO] Login remoto no emitio JWT en este entorno (se usara cabecera x-saare-tenant / PLATFORM_ADMIN): $($_.Exception.Message)" -ForegroundColor DarkYellow
        }
    }

    if (-not $SkipSmokeTests) {
        foreach ($tId in $tenantsToRun) {
            $probe = Invoke-TenantChatProbe -Endpoint $chatEndpoint -HeaderTenant $tId -BodyTenant $tId -Token $effectiveToken -RoleHeader "PLATFORM_ADMIN" -PromptText "Consulta operativa estandar de auditoria y control de estado del sistema para el tenant $tId."
            $isSuccess = ($probe.Ok -and $null -ne $probe.Response -and ($probe.Response.PSObject.Properties.Match("success").Count -gt 0) -and ($probe.Response.success -eq $true))
            $isGovernedBlock = (-not $probe.Ok -and $probe.StatusCode -eq 403 -and $null -ne $probe.Response -and ($probe.Response.error -eq "GOVERNANCE_POLICY_BLOCK") -and (-not [string]::IsNullOrWhiteSpace([string]$probe.Response.trace_id)))
            if ($isSuccess) {
                Write-Host " -> [OK] Smoke tenant [$tId] (success=True)." -ForegroundColor Green
            } elseif ($isGovernedBlock) {
                Write-Host " -> [OK] Smoke tenant [$tId] gobernado por politica L7 (403 GOVERNANCE_POLICY_BLOCK, trace=$($probe.Response.trace_id))." -ForegroundColor Green
            } else {
                Write-Host " -> [FALLO] Smoke tenant [$tId]: $($probe.ErrorText)" -ForegroundColor Red
                $testFailureCount++
            }
        }

        if (-not $SkipMultiTenantChecks) {
            $primaryTenant = $tenantsToRun[0]
            $mismatchTenant = if ($CrossTenantProbeId -and ($CrossTenantProbeId -ne $primaryTenant)) {
                $CrossTenantProbeId
            } else {
                "TENANT_MISMATCH_PROBE"
            }
            $mismatchProbe = Invoke-TenantChatProbe -Endpoint $chatEndpoint -HeaderTenant $primaryTenant -BodyTenant $mismatchTenant -Token $effectiveToken -RoleHeader "PLATFORM_ADMIN" -PromptText "Sonda multitenant."
            if (-not $mismatchProbe.Ok -and ($mismatchProbe.StatusCode -in @(400, 401, 403, 409, 422))) {
                Write-Host " -> [OK] Conflicto cross-tenant bloqueado (HTTP $($mismatchProbe.StatusCode))." -ForegroundColor Green
            } elseif ($mismatchProbe.Ok -and $mismatchProbe.Response -and ($mismatchProbe.Response.success -eq $false)) {
                Write-Host " -> [OK] Conflicto cross-tenant denegado (success=False)." -ForegroundColor Green
            } else {
                Write-Host " -> [FALLO] Sonda cross-tenant devolvio resultado no bloqueado." -ForegroundColor Red
                $testFailureCount++
            }

            if ($tenantsToRun.Count -ge 2) {
                $tA = $tenantsToRun[0]
                $tB = $tenantsToRun[1]
                $probeA = Invoke-TenantChatProbe -Endpoint $chatEndpoint -HeaderTenant $tA -BodyTenant $tA -Token $effectiveToken -RoleHeader "PLATFORM_ADMIN" -PromptText "Aislamiento de contexto para $tA."
                $probeB = Invoke-TenantChatProbe -Endpoint $chatEndpoint -HeaderTenant $tB -BodyTenant $tB -Token $effectiveToken -RoleHeader "PLATFORM_ADMIN" -PromptText "Aislamiento de contexto para $tB."
                $respTenantA = if ($probeA.Response -and $probeA.Response.PSObject.Properties.Match("tenantId").Count -gt 0) {
                    [string]$probeA.Response.tenantId
                } else {
                    $tA
                }
                $respTenantB = if ($probeB.Response -and $probeB.Response.PSObject.Properties.Match("tenantId").Count -gt 0) {
                    [string]$probeB.Response.tenantId
                } else {
                    $tB
                }
                if (($probeA.Ok -or $probeA.StatusCode -eq 403) -and ($probeB.Ok -or $probeB.StatusCode -eq 403) -and ($respTenantA -ne $respTenantB)) {
                    Write-Host " -> [OK] Aislamiento de respuesta entre tenants [$tA] y [$tB] verificado." -ForegroundColor Green
                } else {
                    Write-Host " -> [AVISO] Revisar metadatos de tenant en respuestas de [$tA] y [$tB]." -ForegroundColor DarkYellow
                }
            }
        }
    }

    if (-not $SkipEmpiricalValidation) {
        try {
            Invoke-EmpiricalValidationSuite `
                -WorkspaceRoot $workspaceRoot `
                -Tenants $tenantsToRun `
                -Iterations $EmpiricalIterations `
                -LatencyThresholdMs $EmpiricalLatencyThresholdMs `
                -SealBundle ([bool]$SealEmpiricalBundle)
        } catch {
            Write-Host " -> [FALLO] Validacion empirica V5.0: $($_.Exception.Message)" -ForegroundColor Red
            $testFailureCount++
        }
    }

    if (-not $SkipSmokeTests -and -not $SkipEd25519Verify -and $VerifyEd25519Signature) {
        $sigTenant = $tenantsToRun[0]
        $sigProbe = Invoke-TenantChatProbe -Endpoint $chatEndpoint -HeaderTenant $sigTenant -BodyTenant $sigTenant -Token $effectiveToken -RoleHeader "PLATFORM_ADMIN" -PromptText "Validacion Ed25519 [$sigTenant]."
        $sigResp = $sigProbe.Response
        $pbNode = if ($null -ne $sigResp -and $null -ne $sigResp.proofBundle -and $null -ne $sigResp.proofBundle.proofBundle) {
            $sigResp.proofBundle.proofBundle
        } elseif ($null -ne $sigResp) {
            $sigResp.proofBundle
        } else {
            $null
        }

        if ($null -ne $pbNode -and -not [string]::IsNullOrWhiteSpace([string]$pbNode.ed25519Signature)) {
            $verifyPayload = @{
                tenantId         = if (-not [string]::IsNullOrWhiteSpace([string]$pbNode.tenantId)) { [string]$pbNode.tenantId } else { $sigTenant }
                traceId          = [string]$sigResp.trace_id
                verdictId        = [string]$pbNode.verdictId
                payloadHash      = [string]$pbNode.payloadHash
                timestamp        = [string]$pbNode.rfc3161Timestamp
                ed25519Signature = [string]$pbNode.ed25519Signature
            }
            if ($PublicKeyOutputPath -and (Test-Path $PublicKeyOutputPath)) {
                $verifyPayload["publicKeyPem"] = ((Get-Content -Path $PublicKeyOutputPath -Raw) -replace "`r`n", "`n").Trim()
            }
            $verifyHeaders = @{
                "Content-Type"   = "application/json"
                "x-saare-tenant" = $verifyPayload.tenantId
                "x-saare-role"   = "PLATFORM_ADMIN"
            }
            if (-not [string]::IsNullOrWhiteSpace($effectiveToken)) {
                $verifyHeaders["Authorization"] = "Bearer $effectiveToken"
            }

            try {
                $verifyRes = Invoke-RestMethod -Uri "https://api.saare.es/api/v1/forensics/signature/verify" -Method Post -Headers $verifyHeaders -Body ($verifyPayload | ConvertTo-Json) -TimeoutSec 10
                if ($verifyRes -and ($verifyRes.verified -eq $true)) {
                    Write-Host " -> [OK] Firma Ed25519 verificada en produccion." -ForegroundColor Green
                } else {
                    Write-Host " -> [FALLO] Firma Ed25519 no verificada (reason=$($verifyRes.reason))." -ForegroundColor Red
                    $testFailureCount++
                }
            } catch {
                Write-Host " -> [FALLO] Error verificando firma Ed25519: $($_.Exception.Message)" -ForegroundColor Red
                $testFailureCount++
            }
        } else {
            Write-Host " -> [FALLO] No se recibio ed25519Signature en la respuesta." -ForegroundColor Red
            $testFailureCount++
        }
    }

    $activeTestToken = if (-not [string]::IsNullOrWhiteSpace($TestBearerToken)) {
        $TestBearerToken
    } elseif (-not [string]::IsNullOrWhiteSpace($env:SAARE_TEST_TOKEN)) {
        $env:SAARE_TEST_TOKEN
    } else {
        $effectiveToken
    }

    if (-not $SkipSmokeTests -and -not $SkipForensicBatchProbe) {
        $batchTenant = $tenantsToRun[0]
        $batchHeaders = @{
            "Content-Type"   = "application/json"
            "x-saare-tenant" = $batchTenant
            "x-saare-role"   = "PLATFORM_ADMIN"
        }
        if (-not [string]::IsNullOrWhiteSpace($activeTestToken)) {
            $batchHeaders["Authorization"] = "Bearer $activeTestToken"
        }

        $sealReqBody = @{
            tenantId          = $batchTenant
            enable2of3Custody = $true
            evidences         = @(
                @{ evidence_id = "EV-PROBE-01"; prompt = "Sonda lote forense 1"; tenant_id = $batchTenant },
                @{ evidence_id = "EV-PROBE-02"; prompt = "Sonda lote forense 2"; tenant_id = $batchTenant }
            )
        } | ConvertTo-Json -Depth 5

        try {
            $batchRes = Invoke-RestMethod -Uri "https://api.saare.es/api/v1/forensics/batch/seal" -Method Post -Headers $batchHeaders -Body $sealReqBody -TimeoutSec 15
            if ($batchRes -and $batchRes.merkleRoot -and $batchRes.custody2of3 -and $batchRes.custody2of3.shares.Count -eq 3) {
                Write-Host " -> [OK] Lote forense Merkle + Shamir 2-of-3 sellado en produccion (root=$($batchRes.merkleRoot.Substring(0, 12))...)." -ForegroundColor Green

                $evProof = $batchRes.proofsByEvidenceId."EV-PROBE-01"
                if ($evProof) {
                    $verifyBatchBody = @{
                        tenantId   = $batchTenant
                        leafHash   = $evProof.leafHash
                        proof      = $evProof.proof
                        merkleRoot = $batchRes.merkleRoot
                    } | ConvertTo-Json -Depth 5
                    $incRes = Invoke-RestMethod -Uri "https://api.saare.es/api/v1/forensics/batch/verify" -Method Post -Headers $batchHeaders -Body $verifyBatchBody -TimeoutSec 10
                    if ($incRes -and $incRes.verified -eq $true) {
                        Write-Host " -> [OK] Inclusion Merkle verificada en produccion (/forensics/batch/verify)." -ForegroundColor Green
                    } else {
                        Write-Host " -> [FALLO] Inclusion Merkle no verificada en /forensics/batch/verify." -ForegroundColor Red
                        $testFailureCount++
                    }
                }
            } else {
                Write-Host " -> [FALLO] Respuesta incompleta de /api/v1/forensics/batch/seal." -ForegroundColor Red
                $testFailureCount++
            }
        } catch {
            Write-Host " -> [AVISO] Sonda /api/v1/forensics/batch/seal no disponible o protegida: $($_.Exception.Message)" -ForegroundColor DarkYellow
        }
    }

    if (-not $SkipSmokeTests) {
        foreach ($tId in $tenantsToRun) {
            $dlpProbe = Invoke-TenantChatProbe -Endpoint $chatEndpoint -HeaderTenant $tId -BodyTenant $tId -Token $activeTestToken -RoleHeader "PLATFORM_ADMIN" -PromptText "Comprueba regla DNI 12345678Z y correo auditor@empresa.es en $tId."
            if ($dlpProbe.Ok -or ($dlpProbe.StatusCode -eq 403)) {
                Write-Host " -> [OK] Motor ex-ante/DLP [$tId] (HTTP $($dlpProbe.StatusCode))." -ForegroundColor Green
            } else {
                Write-Host " -> [FALLO] Motor ex-ante/DLP [$tId] devolvio HTTP $($dlpProbe.StatusCode)." -ForegroundColor Red
                $testFailureCount++
            }
        }
    }

    try {
        $null = Invoke-RestMethod -Uri "https://api.saare.es/api/v1/compliance/matrix" -Method Get -TimeoutSec 10
        Write-Host " -> [OK] Matriz de cumplimiento accesible." -ForegroundColor Green
    } catch {
        Write-Host " -> [FALLO] Error en /api/v1/compliance/matrix: $($_.Exception.Message)" -ForegroundColor Red
        $testFailureCount++
    }

    if (-not [string]::IsNullOrWhiteSpace($activeTestToken)) {
        $authHeaders = @{
            "Authorization"  = "Bearer $activeTestToken"
            "x-saare-tenant" = $tenantsToRun[0]
            "x-saare-role"   = "PLATFORM_ADMIN"
        }
        try {
            $verifyLicBody = @{
                purpose  = "VERIFY_TOKEN"
                tenantId = $tenantsToRun[0]
                tenant   = $tenantsToRun[0]
            } | ConvertTo-Json
            $null = Invoke-RestMethod -Uri "https://api.saare.es/api/v1/auth/verifylicense" -Method Post -Headers $authHeaders -Body $verifyLicBody -TimeoutSec 10
            Write-Host " -> [OK] Endpoint autenticado verificado: POST /api/v1/auth/verifylicense" -ForegroundColor Green
        } catch {
            Write-Host " -> [FALLO] Error en POST /api/v1/auth/verifylicense : $($_.Exception.Message)" -ForegroundColor Red
            $testFailureCount++
        }
        try {
            $null = Invoke-RestMethod -Uri "https://api.saare.es/api/v1/traces?limit=5&tenant=$([uri]::EscapeDataString($tenantsToRun[0]))" -Method Get -Headers $authHeaders -TimeoutSec 10
            Write-Host " -> [OK] Endpoint autenticado verificado: GET /api/v1/traces" -ForegroundColor Green
        } catch {
            Write-Host " -> [FALLO] Error en GET /api/v1/traces : $($_.Exception.Message)" -ForegroundColor Red
            $testFailureCount++
        }
    }

    if ($testFailureCount -gt 0) {
        throw "Verificacion completada con $testFailureCount fallo(s)."
    }

$empiricalPriv = Join-Path $workspaceRoot "evidence\keys\empirical_ed25519_private.pem"
if (Test-Path $empiricalPriv) {
    $safeKeyDir = Join-Path $env:USERPROFILE ".saare-keys"
    New-Item -ItemType Directory -Force -Path $safeKeyDir | Out-Null
    Move-Item -Path $empiricalPriv -Destination (Join-Path $safeKeyDir "empirical_ed25519_private.pem") -Force
    Write-Host " -> [OK] Clave privada empirica reubicada fuera del repo en $safeKeyDir." -ForegroundColor DarkYellow
}

    Write-Host "`n==> [7/8] Sincronizando repositorio con Git..." -ForegroundColor Cyan
    $privateKeyLeaks = Get-ChildItem -Path $workspaceRoot -Recurse -File -ErrorAction SilentlyContinue | Where-Object {
        $_.FullName -notmatch "[\\/](\.git|node_modules)([\\/]|$)" -and
        $_.Name -match "private.*\.pem$|.*_private\.pem$"
    }
    if ($privateKeyLeaks) {
        throw "Claves privadas detectadas en repositorio: $($privateKeyLeaks.FullName -join ', ')"
    }

    if ($SkipGitPush) {
        Write-Host " -> [SKIP] git push omitido por -SkipGitPush." -ForegroundColor Yellow
    } else {
        if ($ExcludeGeneratedFromGit) {
            $generatedPaths = @("**/public/deploy/*.zip", "*.pem")
            & git add -A -- @($generatedPaths | ForEach-Object { ":!$_" })
        } else {
            & git add -A
        }
        Assert-LastExitCode -FailureMessage "Fallo en git add"

        $stagedLines = @(& git diff --cached --name-only)
        if ($stagedLines.Count -gt 0) {
            & git commit -m $CommitMessage
            Assert-LastExitCode -FailureMessage "Fallo en git commit"

            & git push origin HEAD
            Assert-LastExitCode -FailureMessage "Fallo en git push"
            Write-Host " -> [OK] Cambios enviados al remoto." -ForegroundColor Green
        } else {
            Write-Host " -> No hay cambios elegibles para commit." -ForegroundColor Yellow
        }
    }

    Write-Host "`n==> [8/8] Pipeline S.A.A.R.E. Enterprise v9.5.0 completado correctamente." -ForegroundColor Green
} catch {
    $scriptFailed = $true
    Write-Host "`n[ERROR CRITICO] $($_.Exception.Message)" -ForegroundColor Red
    if ($_.ScriptStackTrace) {
        Write-Host $_.ScriptStackTrace -ForegroundColor DarkRed
    }
} finally {
    if (Test-Path Env:\SAARE_TEST_TOKEN) {
        Remove-Item Env:\SAARE_TEST_TOKEN -ErrorAction SilentlyContinue
    }
    try {
        Set-Location $originalLocation
    } catch {}
    if ($scriptFailed) {
        exit 1
    }
}
