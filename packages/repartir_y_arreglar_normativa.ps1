param(
    [string]$ControlPlaneRoot = "",
    [string[]]$SearchRoots = @(
        "$env:USERPROFILE\Desktop",
        "$env:USERPROFILE\Desktop\Escritorio",
        "$env:USERPROFILE\Downloads",
        "$env:USERPROFILE\OneDrive\Escritorio",
        "$env:USERPROFILE\OneDrive\Documentos"
    )
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($ControlPlaneRoot)) {
    $candidates = @(
        "$env:USERPROFILE\Desktop\CLOUD_ISV_DESARROLLO_AGOSTO\apps\control-plane",
        "$env:USERPROFILE\Desktop\Escritorio\CLOUD_ISV_DESARROLLO_AGOSTO\apps\control-plane"
    )
    $ControlPlaneRoot = ($candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1)
    if ([string]::IsNullOrWhiteSpace($ControlPlaneRoot)) {
        $ControlPlaneRoot = $candidates[0]
    }
}

$ManifestDir = Join-Path $ControlPlaneRoot "manifest"
$DocsNormDir = Join-Path $ControlPlaneRoot "docs\normativa"
$DocsCmdDir  = Join-Path $ControlPlaneRoot "docs\comandos"

foreach ($dir in @($ManifestDir, $DocsNormDir, $DocsCmdDir)) {
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
}

$RootHash = "195cd0b59b7fb67b5d17d27e588def368ded68c15f54f2c891b049c7e0fbb019"
$ExpedienteCanónico = "MS3V-RECON-VALID-2026-ALF-0521"

$ManifestFiles = @(
    "iso27037-attestation-manifest.json",
    "iso42001-attestation-manifest.json"
)

$NormativePdfs = @(
    "INFORME_OFICIAL_ISO42001_MS3V.pdf",
    "INFORME_OFICIAL_METROLOGIA_MS3V.pdf",
    "INFORME_OFICIAL_RGPD_MS3V.pdf",
    "INFORME_OFICIAL_DORA_MS3V.pdf",
    "INFORME_OFICIAL_EU_AI_ACT_MS3V.pdf",
    "INFORME_OFICIAL_FRIA_ART27_MS3V.pdf",
    "ISO 27001 _ ISO 42001 - Statement of Applicability (SoA) - SAARE V7.0 PRO.pdf"
)

$CommandTxts = @(
    "ISO 27001.txt",
    "ISO 42001.txt"
)

function Find-And-Move {
    param(
        [string[]]$FileNames,
        [string]$DestinationDir
    )
    foreach ($name in $FileNames) {
        $foundPath = $null
        foreach ($root in $SearchRoots) {
            if (Test-Path -LiteralPath $root) {
                $match = Get-ChildItem -Path $root -Filter $name -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($match) {
                    $foundPath = $match.FullName
                    break
                }
            }
        }

        if ($foundPath) {
            $dst = Join-Path $DestinationDir $name
            if ($foundPath -ne $dst) {
                Move-Item -LiteralPath $foundPath -Destination $dst -Force
                Write-Host "[MOVIDO] $foundPath -> $dst" -ForegroundColor Green
            }
            else {
                Write-Host "[YA EN DESTINO] $dst" -ForegroundColor DarkGreen
            }
        }
        else {
            Write-Host "[NO ENCONTRADO] $name" -ForegroundColor DarkYellow
        }
    }
}

Write-Host "=== 1. BUSCANDO Y REPARTIENDO ARCHIVOS ===" -ForegroundColor Cyan
Find-And-Move -FileNames $ManifestFiles -DestinationDir $ManifestDir
Find-And-Move -FileNames $NormativePdfs -DestinationDir $DocsNormDir
Find-And-Move -FileNames $CommandTxts -DestinationDir $DocsCmdDir

Write-Host "=== 2. CORRIGIENDO TEXTOS, JSON Y MANIFIESTOS ===" -ForegroundColor Cyan
$TargetsToFix = Get-ChildItem -Path @($ManifestDir, $DocsCmdDir) -File -Include "*.json", "*.txt", "*.md" -ErrorAction SilentlyContinue

foreach ($file in $TargetsToFix) {
    $raw = Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8
    if ($null -eq $raw) { continue }

    $updated = $raw
    $updated = $updated -replace '\bPIl\b', 'PII'
    $updated = $updated -replace '\{SAARE_HASH_MURCIA\}', $RootHash
    $updated = $updated -replace 'SAARE_HASH_MURCIA\}', $RootHash
    $updated = $updated -replace 'MS3V-RECON-VALID-2026(?!-ALF-0521)', $ExpedienteCanónico
    $updated = $updated -replace 'MS3V RECON VALID 2026 ALF 0521', $ExpedienteCanónico

    if ($file.Extension -eq ".json") {
        try {
            $obj = $updated | ConvertFrom-Json
            if ($obj.PSObject.Properties.Match("updatedAt").Count -gt 0) {
                $obj.updatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
            }
            $updated = $obj | ConvertTo-Json -Depth 10
        }
        catch {
            Write-Host "[AVISO JSON] No se pudo reformatear $($file.Name): $($_.Exception.Message)" -ForegroundColor Yellow
        }
    }

    if ($updated -ne $raw) {
        Set-Content -LiteralPath $file.FullName -Value $updated -Encoding UTF8
        Write-Host "[CORREGIDO] $($file.FullName)" -ForegroundColor Green
    }
    else {
        Write-Host "[SIN CAMBIOS] $($file.FullName)" -ForegroundColor Gray
    }
}

Write-Host "=== LISTO ===" -ForegroundColor Cyan
