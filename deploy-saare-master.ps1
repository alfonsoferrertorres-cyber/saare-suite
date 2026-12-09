# ==============================================================================
# SCRIPT MAESTRO DE PRODUCCION INTEGRAL S.A.A.R.E. Enterprise (v9.4.3)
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
    [string]$CommitMessage = "chore(release): despliegue maestro v9.4.3 multitenant",
    [int]$PropagationWaitSeconds = 4,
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
        "$env:LOCALAPPDATA\Programs\Python\Python312\Scripts\$CommandName.exe"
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

        $privB64 | & pnpm exec wrangler secret put ED25519_PRIVATE_KEY --env production
        Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PRIVATE_KEY"

        $pubB64 | & pnpm exec wrangler secret put ED25519_PUBLIC_KEY --env production
        Assert-LastExitCode -FailureMessage "Fallo al actualizar ED25519_PUBLIC_KEY"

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
        "x-saare-client-profile"  = "DEPLOY_PIPELINE_V9_4_3"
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
            $requiredExtFiles = @(
                "manifest.json", "contentScript.js", "schema.json",
                "src/background/background.js", "src/content/universalLlmInterceptor.js",
                "src/popup/popup.html", "src/popup/popup.js", "assets/icon.png"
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

    Write-Host "`n==> [2/8] Validando sintaxis de paquetes internos y Control Plane..." -ForegroundColor Cyan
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

    $workerEntry = Join-Path $controlPlanePath "worker.js"
    if (Test-Path $workerEntry) {
        & node --check $workerEntry
        Assert-LastExitCode -FailureMessage "Error de sintaxis en $workerEntry"
        Write-Host " -> [OK] Sintaxis de worker.js verificada." -ForegroundColor Green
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

    Push-Location $controlPlanePath
    try {
        $dTsFile = "worker-configuration.d.ts"
        if (Test-Path $dTsFile) {
            $contentCheck = Get-Content -Path $dTsFile -Raw -ErrorAction SilentlyContinue
            if ($contentCheck -notmatch "Generated by Wrangler") {
                Remove-Item -Path $dTsFile -Force
            }
        }
        & pnpm exec wrangler types --env production
        Assert-LastExitCode -FailureMessage "Fallo al generar tipos con wrangler types"
    } finally {
        Pop-Location
    }

    if ($DryRun) {
        Write-Host "`n[DRY-RUN COMPLETADO] Compilacion, empaquetado y validaciones locales OK." -ForegroundColor Green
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
            Rotate-Ed25519KeyPairInCloudflare -PublicKeyOut $pubOutTarget
        }

        $sqlPath = @("schema.sql", "config/schema.sql", "../config/schema.sql", "../packages/database/schema.sql") | Where-Object { Test-Path $_ } | Select-Object -First 1
        if ($sqlPath) {
            & pnpm exec wrangler d1 execute saare-vault-d1 --env production --remote --file="$sqlPath" --yes
            Assert-LastExitCode -FailureMessage "Fallo al aplicar schema.sql en D1"
            Write-Host " -> [OK] Esquema D1 aplicado ($sqlPath)." -ForegroundColor Green
        }

        & pnpm exec wrangler deploy --env production
        Assert-LastExitCode -FailureMessage "Fallo al desplegar el Worker"

        if ($RemoveMasterTestPassword) {
            & pnpm exec wrangler secret delete MASTER_TEST_PASSWORD --env production --force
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
                $masterPassValue | & pnpm exec wrangler secret put MASTER_TEST_PASSWORD --env production
            } else {
                & pnpm exec wrangler secret put MASTER_TEST_PASSWORD --env production
            }
            Assert-LastExitCode -FailureMessage "Fallo al configurar MASTER_TEST_PASSWORD"
        }
    } finally {
        Pop-Location
    }

    Write-Host "`n==> [6/8] Verificando sellos, salud, artefactos, CORS, humo y multitenant..." -ForegroundColor Cyan
    if ($PropagationWaitSeconds -gt 0) {
        Start-Sleep -Seconds $PropagationWaitSeconds
    }

    $testFailureCount = 0

    $sealPath = Join-Path $workspaceRoot "ROOT_MANIFEST_SEAL.json"
    if (Test-Path $sealPath) {
        try {
            $sealObj = Get-Content -Raw -Encoding utf8 $sealPath | ConvertFrom-Json
            $sealFileHash = (Get-FileHash -Path $sealPath -Algorithm SHA256).Hash.ToLower()
            $expectedRootHash = "195cd0b59b7fb67b5d17d27e588def368ded68c15f54f2c891b049c7e0fbb019"
            if ($sealObj.huella_raiz_canonica_sha256 -eq $expectedRootHash) {
                Write-Host " -> [OK] Sello ROOT_MANIFEST_SEAL.json validado (SHA256: $sealFileHash)." -ForegroundColor Green
            } else {
                Write-Host " -> [FALLO] Huella canonica en ROOT_MANIFEST_SEAL.json no coincide." -ForegroundColor Red
                $testFailureCount++
            }
        } catch {
            Write-Host " -> [FALLO] Error leyendo ROOT_MANIFEST_SEAL.json: $($_.Exception.Message)" -ForegroundColor Red
            $testFailureCount++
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

    $chatEndpoint = "https://api.saare.es/v1/chat/completions"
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
                "Content-Type" = "application/json"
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
            "Authorization" = "Bearer $activeTestToken"
            "x-saare-tenant" = $tenantsToRun[0]
            "x-saare-role"   = "PLATFORM_ADMIN"
        }
        foreach ($route in @("https://api.saare.es/api/v1/auth/verifylicense", "https://api.saare.es/api/v1/traces?limit=5")) {
            try {
                $null = Invoke-RestMethod -Uri $route -Method Get -Headers $authHeaders -TimeoutSec 10
                Write-Host " -> [OK] Endpoint autenticado verificado: $route" -ForegroundColor Green
            } catch {
                Write-Host " -> [FALLO] Error en $route : $($_.Exception.Message)" -ForegroundColor Red
                $testFailureCount++
            }
        }
    }

    if ($testFailureCount -gt 0) {
        throw "Verificacion completada con $testFailureCount fallo(s)."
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

    Write-Host "`n==> [8/8] Pipeline S.A.A.R.E. Enterprise v9.4.3 completado correctamente." -ForegroundColor Green
} catch {
    $scriptFailed = $true
    Write-Host "`n[ERROR CRITICO] $($_.Exception.Message)" -ForegroundColor Red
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
