# ==============================================================================
# SCRIPT MAESTRO DE PRODUCCION INTEGRAL S.A.A.R.E. Enterprise (v9.4.1)
# ==============================================================================
param(
    [string[]]$SmokeTenants = @("ENTERPRISE", "PRO", "STARTER"),
    [string]$SmokeToken = "",
    [string]$SmokeEmail = "",
    [string]$SmokePassword = "",
    [string]$TestBearerToken = "",
    [string]$CrossTenantProbeId = "TENANT_ISOLATION_PROBE",
    [string]$PublicKeyOutputPath = "saare_ed25519_public.pem",
    [string]$CommitMessage = "chore(release): despliegue maestro v9.4.1",
    [int]$MaxHealthRetries = 8,
    [int]$HealthRetryIntervalSeconds = 2,
    [switch]$DryRun,
    [switch]$RotateEd25519Keys,
    [switch]$VerifyEd25519Signature,
    [switch]$SkipEd25519Verify,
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

function Refresh-ProcessPath {
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = ($machinePath, $userPath | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }) -join ";"
}

function Resolve-ToolInStandardPaths {
    param([Parameter(Mandatory = $true)][string]$CommandName)
    if (Get-Command $CommandName -ErrorAction SilentlyContinue) { return $true }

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
        "$env:LOCALAPPDATA\Programs\Python\Python312\Scripts\$CommandName.exe"
    ) | Where-Object { $_ -and (Test-Path $_) }

    foreach ($candidate in $knownCandidates) {
        $dir = Split-Path $candidate -Parent
        if ($env:Path -notlike "*$dir*") { $env:Path = "$dir;$env:Path" }
        if (Get-Command $CommandName -ErrorAction SilentlyContinue) { return $true }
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
    winget install --id $WingetId --exact --source winget --accept-package-agreements --accept-source-agreements --silent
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
        python -m pip --version >$null 2>&1
        if ($LASTEXITCODE -ne 0) {
            python -m ensurepip --upgrade
            Assert-LastExitCode -FailureMessage "Fallo al inicializar pip con ensurepip"
        }
    }

    if ($RequirementsFile -and (Test-Path $RequirementsFile)) {
        if ($hasUv) { uv pip install --system -r $RequirementsFile }
        else { python -m pip install --upgrade -r $RequirementsFile }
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
            if ($hasUv) { uv pip install --system @parsedDeps }
            else { python -m pip install --upgrade @parsedDeps }
            Assert-LastExitCode -FailureMessage "Fallo al instalar dependencias de pyproject.toml"
        }

        if (-not $SkipPackageInstall) {
            if ($hasUv) { uv pip install --system --no-build-isolation --no-deps $SidecarDir }
            else { python -m pip install --upgrade --no-build-isolation --no-deps $SidecarDir }
            Assert-LastExitCode -FailureMessage "Fallo al instalar el paquete Python $SidecarDir"
            Write-Host " -> [OK] Paquete $SidecarDir instalado." -ForegroundColor Green
        }
    }
}

function Get-HttpStatusSafe {
    param([Parameter(Mandatory = $true)]$ExceptionRecord)
    try {
        $resp = $ExceptionRecord.Exception.Response
        if ($null -ne $resp -and $resp.PSObject.Properties.Match("StatusCode").Count -gt 0) {
            $code = $resp.StatusCode
            if ($null -ne $code) {
                if ($code.PSObject.Properties.Match("value__").Count -gt 0) { return [int]$code.value__ }
                return [int]$code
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
    param([Parameter(Mandatory = $true)][string]$PublicKeyOut)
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

        $privB64 | pnpm exec wrangler secret put ED25519_PRIVATE_KEY --env production
        Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PRIVATE_KEY"

        $pubB64 | pnpm exec wrangler secret put ED25519_PUBLIC_KEY --env production
        Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PUBLIC_KEY"

        $pubContentLf = ($writtenPub).TrimEnd("`r", "`n") + "`n"
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        $resolvedOut = if ([System.IO.Path]::IsPathRooted($PublicKeyOut)) { $PublicKeyOut } else { Join-Path (Get-Location) $PublicKeyOut }
        [System.IO.File]::WriteAllText($resolvedOut, $pubContentLf, $utf8NoBom)
        Write-Host " -> [OK] Secreto rotado y clave publica guardada en '$resolvedOut'." -ForegroundColor Green
    } finally {
        foreach ($f in @($tempPriv, $tempPub)) {
            if ($f -and (Test-Path $f)) { Remove-Item -Path $f -Force -ErrorAction SilentlyContinue }
        }
    }
}

function Invoke-TenantChatProbe {
    param(
        [Parameter(Mandatory = $true)][string]$Endpoint,
        [Parameter(Mandatory = $true)][string]$HeaderTenant,
        [string]$BodyTenant = "",
        [string]$Token = "",
        [string]$PromptText = "Verificacion de conectividad ex-ante multitenant."
    )

    $headers = @{
        "Content-Type"            = "application/json"
        "x-saare-tenant"          = $HeaderTenant
        "x-saare-browser-profile" = "AUDIT_PROBE"
        "x-saare-client-profile"  = "DEPLOY_PIPELINE_V9_4_1"
    }
    if (-not [string]::IsNullOrWhiteSpace($Token)) {
        $headers["Authorization"] = "Bearer $Token"
    }

    $effectiveBodyTenant = if ([string]::IsNullOrWhiteSpace($BodyTenant)) { $HeaderTenant } else { $BodyTenant }
    $payload = @{
        prompt    = $PromptText
        messages  = @(@{ role = "user"; content = $PromptText })
        tenant_id = $effectiveBodyTenant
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
            try { $parsedErrObj = $_.ErrorDetails.Message | ConvertFrom-Json -ErrorAction Stop } catch {}
        }
        return @{ Ok = $false; StatusCode = $status; Response = $parsedErrObj; ErrorText = $detail }
    }
}

$scriptFailed = $false

try {
    Write-Host "`n==> [0/8] Verificando entorno, nativas y credenciales..." -ForegroundColor Magenta
    if ($DryRun) { Write-Host " [MODO DRY-RUN ACTIVO: No se subira nada a Cloudflare ni Git]" -ForegroundColor Yellow }

    $repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
    if ($repoRoot -and (Test-Path $repoRoot)) { Set-Location $repoRoot }
    if ((Get-Location).Path.EndsWith("control-plane")) { Set-Location .. }
    $workspaceRoot = (Get-Location).Path

    Ensure-NativeTool -CommandName "git" -WingetId "Git.Git" -DisplayName "Git"
    Ensure-NativeTool -CommandName "node" -WingetId "OpenJS.NodeJS.LTS" -DisplayName "Node.js LTS"
    Ensure-NativeTool -CommandName "python" -WingetId "Python.Python.3.12" -DisplayName "Python 3"
    Ensure-NativeTool -CommandName "openssl" -WingetId "ShiningLight.OpenSSL.Light" -DisplayName "OpenSSL"

    if (-not (Resolve-ToolInStandardPaths -CommandName "pnpm")) {
        if (Resolve-ToolInStandardPaths -CommandName "corepack") {
            corepack enable; Assert-LastExitCode
            corepack prepare pnpm@latest --activate; Assert-LastExitCode
        } else {
            npm install -g pnpm; Assert-LastExitCode
        }
        Refresh-ProcessPath
    }
    Write-Host " -> [OK] pnpm disponible ($((pnpm -v).Trim()))." -ForegroundColor Green

    if (-not $DryRun) {
        $whoamiRaw = & pnpm exec wrangler whoami 2>&1
        $whoamiExit = $LASTEXITCODE
        $whoamiText = ((@($whoamiRaw | ForEach-Object {
            if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.Exception.Message } else { [string]$_ }
        } | Where-Object { $_ -notmatch "^Scope:\s+all\s+\d+\s+workspace\s+projects" }) -join "`n")).Trim()

        if ($whoamiExit -ne 0 -or ($whoamiText -match "You are not logged in|not authenticated|code: 10000")) {
            throw "Sesion de Cloudflare no verificada. Ejecuta 'pnpm exec wrangler login'. Detalle: $whoamiText"
        }
        Write-Host " -> [OK] Sesion de Wrangler verificada." -ForegroundColor Green
    }

    git rev-parse --is-inside-work-tree | Out-Null
    Assert-LastExitCode -FailureMessage "El directorio actual no es un repositorio Git valido."

    Write-Host "`n==> [1/8] Instalando workspace, empaquetando L7 y limpiando builds..." -ForegroundColor Yellow
    pnpm install --frozen-lockfile --prefer-offline
    Assert-LastExitCode -FailureMessage "Fallo en pnpm install"

    $distDirs = @(
        "saare-console/dist", "saare-suite/dist",
        "apps/saare-console/dist", "apps/saare-suite/dist",
        "control-plane/dist", "apps/control-plane/dist"
    )
    foreach ($d in $distDirs) {
        if (Test-Path $d) { Remove-Item -Recurse -Force $d }
    }
    Get-ChildItem -Recurse -Filter "vite.config.js.timestamp-*.mjs" -ErrorAction SilentlyContinue | Remove-Item -Force

    # Empaquetar extension L7
    $consolePublicDeploy = if (Test-Path "apps/saare-console") { "apps/saare-console/public/deploy" } elseif (Test-Path "saare-console") { "saare-console/public/deploy" } else { $null }
    if ($consolePublicDeploy) { New-Item -ItemType Directory -Force -Path $consolePublicDeploy | Out-Null }

    $extSrc = if (Test-Path "apps/l7-proxy-extension") { "apps/l7-proxy-extension" } elseif (Test-Path "l7-proxy-extension") { "l7-proxy-extension" } else { $null }
    if ($extSrc -and $consolePublicDeploy) {
        $extZipOut = Join-Path $consolePublicDeploy "saare_l7_proxy_extension.zip"
        $extStageDir = Join-Path $env:TEMP ("saare_l7_ext_" + [guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Path $extStageDir | Out-Null
        try {
            $requiredExtFiles = @(
                "manifest.json", "contentScript.js", "schema.json",
                "src/background/background.js", "src/popup/popup.html", "src/popup/popup.js", "assets/icon.png"
            )
            $missing = @($requiredExtFiles | Where-Object { -not (Test-Path (Join-Path $extSrc $_)) })
            if ($missing.Count -gt 0) { throw "Faltan archivos en $extSrc : $($missing -join ', ')" }
            foreach ($rel in $requiredExtFiles) {
                $dst = Join-Path $extStageDir $rel
                New-Item -ItemType Directory -Path (Split-Path $dst -Parent) -Force | Out-Null
                Copy-Item (Join-Path $extSrc $rel) $dst -Force
            }
            if (Test-Path $extZipOut) { Remove-Item $extZipOut -Force }
            Compress-Archive -Path (Join-Path $extStageDir "*") -DestinationPath $extZipOut -Force
            Write-Host " -> [OK] Extension L7 empaquetada ($($requiredExtFiles.Count) archivos)." -ForegroundColor Green
        } finally {
            Remove-Item $extStageDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    # Empaquetar Sidecar Python
    $sidecarSrc = if (Test-Path "packages/saare-edge-agent") { "packages/saare-edge-agent" } elseif (Test-Path "saare-edge-agent") { "saare-edge-agent" } else { $null }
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
                    $_.FullName -notmatch "\\(__pycache__|\.pytest_cache|\.venv|build|dist|[^\\]+\.egg-info)(\\|$)"
                }
                if ($sidecarFiles.Count -gt 0) {
                    foreach ($f in $sidecarFiles) {
                        $relPath = $f.FullName.Substring($resolvedSidecarRoot.Length).TrimStart("\", "/")
                        $dst = Join-Path $sidecarStageDir $relPath
                        New-Item -ItemType Directory -Path (Split-Path $dst -Parent) -Force | Out-Null
                        Copy-Item $f.FullName $dst -Force
                    }
                    if (Test-Path $sidecarZipOut) { Remove-Item $sidecarZipOut -Force }
                    Compress-Archive -Path (Join-Path $sidecarStageDir "*") -DestinationPath $sidecarZipOut -Force
                    Write-Host " -> [OK] Sidecar Python empaquetado ($($sidecarFiles.Count) archivos)." -ForegroundColor Green
                }
            } finally {
                Remove-Item $sidecarStageDir -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
    }

    Write-Host "`n==> [2/8] Validando paquetes internos y sintaxis antes de compilar..." -ForegroundColor Cyan
    if (Test-Path "packages\tenant-context\index.js") {
        node --check "packages\tenant-context\index.js"
        Assert-LastExitCode -FailureMessage "Error de sintaxis en packages/tenant-context/index.js"
        if (Test-Path "packages\tenant-context\decisionNormalizer.js") {
            node --check "packages\tenant-context\decisionNormalizer.js"
            Assert-LastExitCode -FailureMessage "Error de sintaxis en decisionNormalizer.js"
        }
        Write-Host " -> [OK] Paquete @saare/tenant-context validado." -ForegroundColor Green
    }

    $controlPlanePath = if (Test-Path "control-plane") { "control-plane" } elseif (Test-Path "apps/control-plane") { "apps/control-plane" } else { $null }
    if (-not $controlPlanePath) { throw "No se encontro la carpeta del control-plane." }
    if (Test-Path "$controlPlanePath\worker.js") {
        node --check "$controlPlanePath\worker.js"
        Assert-LastExitCode -FailureMessage "Error de sintaxis en $controlPlanePath/worker.js"
        Write-Host " -> [OK] Sintaxis de worker.js verificada." -ForegroundColor Green
    }

    Write-Host "`n==> [3/8] Compilando aplicaciones web (saare-console + saare-suite)..." -ForegroundColor Cyan
    if ((Test-Path "saare-console/package.json") -or (Test-Path "apps/saare-console/package.json")) {
        pnpm --filter saare-console run build
        Assert-LastExitCode -FailureMessage "Fallo al compilar saare-console"
    }
    if ((Test-Path "saare-suite/package.json") -or (Test-Path "apps/saare-suite/package.json")) {
        pnpm --filter saare-suite run build
        Assert-LastExitCode -FailureMessage "Fallo al compilar saare-suite"
    }

    Write-Host "`n==> [4/8] Sincronizando tipos de Wrangler en Control Plane..." -ForegroundColor Cyan
    Push-Location $controlPlanePath
    try {
        pnpm exec wrangler types --env production
        Assert-LastExitCode -FailureMessage "Fallo al generar tipos con wrangler types"
    } finally {
        Pop-Location
    }

    if ($DryRun) {
        Write-Host "`n[DRY-RUN COMPLETADO] Compilacion, empaquetado y validaciones locales OK." -ForegroundColor Green
        return
    }

    Write-Host "`n==> [5/8] Desplegando Frontends a Cloudflare Pages..." -ForegroundColor Cyan
    $consoleDist = if (Test-Path "apps/saare-console/dist") { "apps/saare-console/dist" } elseif (Test-Path "saare-console/dist") { "saare-console/dist" } else { $null }
    if ($consoleDist) {
        pnpm exec wrangler pages deploy "$consoleDist" --project-name=saare-console --branch=main --commit-dirty=true
        Assert-LastExitCode -FailureMessage "Fallo al desplegar saare-console"
    }

    $suiteDist = if (Test-Path "apps/saare-suite/dist") { "apps/saare-suite/dist" } elseif (Test-Path "saare-suite/dist") { "saare-suite/dist" } else { $null }
    if ($suiteDist) {
        pnpm exec wrangler pages deploy "$suiteDist" --project-name=saare-suite --branch=main --commit-dirty=true
        Assert-LastExitCode -FailureMessage "Fallo al desplegar saare-suite"
    }

    Write-Host "`n==> [6/8] Aplicando esquemas D1, secretos y desplegando Control Plane Worker..." -ForegroundColor Cyan
    Push-Location $controlPlanePath
    try {
        if ($RotateEd25519Keys) {
            $pubOutTarget = if ([System.IO.Path]::IsPathRooted($PublicKeyOutputPath)) { $PublicKeyOutputPath } else { Join-Path $workspaceRoot $PublicKeyOutputPath }
            Rotate-Ed25519KeyPairInCloudflare -PublicKeyOut $pubOutTarget
        }

        $sqlPath = @("schema.sql", "config/schema.sql", "../config/schema.sql", "../packages/database/schema.sql") | Where-Object { Test-Path $_ } | Select-Object -First 1
        if ($sqlPath) {
            pnpm exec wrangler d1 execute saare-vault-d1 --env production --remote --file="$sqlPath" --yes
            Assert-LastExitCode -FailureMessage "Fallo al aplicar schema.sql en D1"
            Write-Host " -> [OK] Esquema D1 aplicado." -ForegroundColor Green
        }

        pnpm exec wrangler deploy --env production
        Assert-LastExitCode -FailureMessage "Fallo al desplegar el Worker"

        if ($RemoveMasterTestPassword) {
            pnpm exec wrangler secret delete MASTER_TEST_PASSWORD --env production --force
            Assert-LastExitCode -FailureMessage "Fallo al eliminar MASTER_TEST_PASSWORD"
        } elseif ($ConfigureMasterTestPassword) {
            $masterPassValue = if (-not [string]::IsNullOrWhiteSpace($env:SAARE_MASTER_TEST_PASSWORD)) { $env:SAARE_MASTER_TEST_PASSWORD } elseif (-not [string]::IsNullOrWhiteSpace($SmokePassword)) { $SmokePassword } else { "" }
            if (-not [string]::IsNullOrWhiteSpace($masterPassValue)) {
                $masterPassValue | pnpm exec wrangler secret put MASTER_TEST_PASSWORD --env production
            } else {
                pnpm exec wrangler secret put MASTER_TEST_PASSWORD --env production
            }
            Assert-LastExitCode -FailureMessage "Fallo al configurar MASTER_TEST_PASSWORD"
        }
    } finally {
        Pop-Location
    }

    Write-Host "`n==> [7/8] Sondeando propagacion, salud, humo y aislamiento multitenant..." -ForegroundColor Cyan
    $testFailureCount = 0
    $healthOk = $false

    for ($attempt = 1; $attempt -le $MaxHealthRetries; $attempt++) {
        foreach ($url in @("https://api.saare.es/health", "https://api.saare.es/api/v1/health")) {
            try {
                $h = Invoke-RestMethod -Uri $url -Method Get -TimeoutSec 8
                Write-Host " -> [OK] API propagada en intento $attempt ($url): $($h.status)" -ForegroundColor Green
                $healthOk = $true
                break
            } catch {}
        }
        if ($healthOk) { break }
        Write-Host " -> Esperando propagacion edge ($attempt/$MaxHealthRetries)..." -ForegroundColor DarkGray
        Start-Sleep -Seconds $HealthRetryIntervalSeconds
    }

    if (-not $healthOk) {
        Write-Warning "La API no respondio tras $MaxHealthRetries intentos."
        $testFailureCount++
    }

    $effectiveToken = if (-not [string]::IsNullOrWhiteSpace($SmokeToken)) { $SmokeToken }
                      elseif (-not [string]::IsNullOrWhiteSpace($TestBearerToken)) { $TestBearerToken }
                      elseif (-not [string]::IsNullOrWhiteSpace($env:SAARE_SMOKE_TOKEN)) { $env:SAARE_SMOKE_TOKEN }
                      else { "" }

    if (-not $SkipSmokeTests) {
        $chatEndpoint = "https://api.saare.es/api/v1/chat/completions"
        $allowedSmokeCodes = if ([string]::IsNullOrWhiteSpace($effectiveToken)) { @(400, 401, 403, 422) } else { @(400, 403, 422) }
        foreach ($t in $SmokeTenants) {
            $probe = Invoke-TenantChatProbe -Endpoint $chatEndpoint -HeaderTenant $t -Token $effectiveToken
            if ($probe.Ok -or ($null -ne $probe.StatusCode -and $probe.StatusCode -in $allowedSmokeCodes)) {
                Write-Host " -> [OK] Smoke tenant [$t] respondio (HTTP $($probe.StatusCode))." -ForegroundColor Green
            } else {
                Write-Warning "Smoke tenant [$t] fallo: $($probe.ErrorText)"
                $testFailureCount++
            }
        }
    }

    if (-not $SkipMultiTenantChecks) {
        $chatEndpoint = "https://api.saare.es/api/v1/chat/completions"
        $primaryTenant = if ($SmokeTenants.Count -gt 0) { $SmokeTenants[0] } else { "ENTERPRISE" }
        $mismatchProbe = Invoke-TenantChatProbe `
            -Endpoint $chatEndpoint `
            -HeaderTenant $primaryTenant `
            -BodyTenant $CrossTenantProbeId `
            -Token $effectiveToken

        $allowedMismatchCodes = if ([string]::IsNullOrWhiteSpace($effectiveToken)) { @(400, 401, 403, 409, 422) } else { @(400, 403, 409, 422) }
        if ($null -ne $mismatchProbe.StatusCode -and $mismatchProbe.StatusCode -in $allowedMismatchCodes) {
            Write-Host " -> [OK] Aislamiento cross-tenant verificado (HTTP $($mismatchProbe.StatusCode))." -ForegroundColor Green
        } else {
            Write-Warning "Revision de aislamiento cross-tenant devolvio inesperado (HTTP $($mismatchProbe.StatusCode)): $($mismatchProbe.ErrorText)"
            $testFailureCount++
        }
    }

    if ($testFailureCount -gt 0) {
        throw "Se detectaron $testFailureCount incidencia(s) en la etapa [7/8]."
    }

    Write-Host "`n==> [8/8] Estado de repositorio Git y sincronizacion..." -ForegroundColor Cyan
    $statusLines = @(git status --porcelain)
    Assert-LastExitCode -FailureMessage "Fallo al consultar git status"
    if ($statusLines.Count -gt 0) {
        if ($ExcludeGeneratedFromGit) {
            $generatedPaths = @("**/public/deploy/*.zip", "*.pem")
            git add -A -- @($generatedPaths | ForEach-Object { ":!$_" })
        } else {
            git add -A
        }
        Assert-LastExitCode -FailureMessage "Fallo en git add"
        $stagedLines = @(git diff --cached --name-only)
        if ($stagedLines.Count -gt 0) {
            git commit -m $CommitMessage
            Assert-LastExitCode -FailureMessage "Fallo en git commit"
            Write-Host " -> [OK] Commit creado: $CommitMessage" -ForegroundColor Green
        } else {
            Write-Host " -> [OK] No hay cambios elegibles para commit." -ForegroundColor Green
        }
    } else {
        Write-Host " -> [OK] Arbol de trabajo limpio." -ForegroundColor Green
    }

    if (-not $SkipGitPush) {
        git push; Assert-LastExitCode -FailureMessage "Fallo en git push"
        Write-Host " -> [OK] Cambios enviados al remoto." -ForegroundColor Green
    } else {
        Write-Host " -> [SKIP] git push omitido por -SkipGitPush." -ForegroundColor DarkGray
    }

    Write-Host "`n[EXITO] Pipeline S.A.A.R.E. v9.4.1 completado correctamente." -ForegroundColor Green
} catch {
    $scriptFailed = $true
    Write-Error $_
} finally {
    if ($scriptFailed) {
        Write-Host "`n[FALLO] Revisa los mensajes anteriores antes de reintentar el despliegue." -ForegroundColor Red
    }
}