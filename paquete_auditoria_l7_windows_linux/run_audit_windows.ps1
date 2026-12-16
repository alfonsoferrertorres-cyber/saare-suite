<#
.SYNOPSIS
    Orquestador de Auditoría L7 (500 RPS / 4096 tokens) para Windows Server / Windows 10-11.
.EXAMPLE
    $env:TARGET_URL="http://127.0.0.1:8080/v1/filter"; $env:TEST_DURATION="60s"; .\run_audit_windows.ps1
#>

$ErrorActionPreference = "Stop"

if (-not (Get-Command k6 -ErrorAction SilentlyContinue)) {
    Write-Error "ERROR: 'k6' no está instalado o no está en el PATH de Windows."
    exit 1
}

if ([string]::IsNullOrWhiteSpace($env:TARGET_URL)) {
    Write-Host "ERROR: Debes definir TARGET_URL antes de ejecutar. Ejemplo:" -ForegroundColor Red
    Write-Host '$env:TARGET_URL="http://127.0.0.1:8080/v1/filter"; $env:TEST_DURATION="60s"; .un_audit_windows.ps1'
    exit 1
}

$TestDuration = if ([string]::IsNullOrWhiteSpace($env:TEST_DURATION)) { "60s" } else { $env:TEST_DURATION }
$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$AuditDir = "auditoria_windows_$Timestamp"

New-Item -ItemType Directory -Path $AuditDir | Out-Null
Copy-Item "load_test_l7.js" -Destination $AuditDir

Write-Host "=== [1/4] Capturando estado real del hardware y Windows OS ===" -ForegroundColor Cyan
$CpuInfo = Get-CimInstance Win32_Processor
$OsInfo = Get-CimInstance Win32_OperatingSystem
$MemGB = [math]::Round($OsInfo.TotalVisibleMemorySize / 1MB, 2)

$HwReport = @"
Fecha UTC: $Timestamp
Hostname: $env:COMPUTERNAME
Sistema Operativo: $($OsInfo.Caption) (Build $($OsInfo.BuildNumber))
Arquitectura: $($OsInfo.OSArchitecture)
CPU Modelo: $($CpuInfo.Name)
Núcleos Físicos: $($CpuInfo.NumberOfCores) | Procesadores Lógicos: $($CpuInfo.NumberOfLogicalProcessors)
Frecuencia Máxima (MHz): $($CpuInfo.MaxClockSpeed)
Memoria RAM Total (GB): $MemGB
--- Nota sobre Large Pages (Equivalente a HugePages en Windows) ---
Privilegio SeLockMemoryPrivilege (Lock Pages in Memory):
$(whoami /priv | Select-String "SeLockMemoryPrivilege" | Out-String)
"@
$HwReport | Out-File -FilePath "$AuditDir\evidencia_hardware_windows.txt" -Encoding UTF8

Write-Host "=== [2/4] Iniciando telemetría de rendimiento de Windows en segundo plano ===" -ForegroundColor Cyan
$PerfJob = Start-Job -ScriptBlock {
    param($OutPath)
    Get-Counter -Counter "\Processor(_Total)\% Processor Time", "\Memory\Available MBytes" -SampleInterval 1 -Continuous |
        Export-Counter -Path $OutPath -FileFormat CSV -Force
} -ArgumentList ((Resolve-Path $AuditDir).Path + "\evidencia_telemetria_windows.csv")

try {
    Write-Host "=== [3/4] Ejecutando prueba de estrés L7 (500 RPS, $TestDuration) ===" -ForegroundColor Cyan
    Push-Location $AuditDir
    $env:TEST_DURATION = $TestDuration
    k6 run --out csv=evidencia_trazas_crudas.csv load_test_l7.js | Tee-Object -FilePath "evidencia_consola_k6.log"
}
finally {
    Write-Host "Deteniendo telemetría..." -ForegroundColor Yellow
    Stop-Job $PerfJob -ErrorAction SilentlyContinue
    Remove-Job $PerfJob -ErrorAction SilentlyContinue
    if ((Get-Location).Path -like "*$AuditDir") { Pop-Location }
}

Write-Host "=== [4/4] Generando sellado criptográfico SHA-256 ===" -ForegroundColor Cyan
$FilesToHash = @(
    "load_test_l7.js",
    "evidencia_hardware_windows.txt",
    "evidencia_telemetria_windows.csv",
    "evidencia_metricas_l7.json",
    "evidencia_trazas_crudas.csv",
    "evidencia_consola_k6.log"
)

$ManifestLines = foreach ($File in $FilesToHash) {
    $FullPath = Join-Path $AuditDir $File
    if (Test-Path $FullPath) {
        $Hash = (Get-FileHash -Path $FullPath -Algorithm SHA256).Hash.ToLower()
        "$Hash  $File"
    }
}
$ManifestLines | Out-File -FilePath "$AuditDir\MANIFIESTO_SHA256.txt" -Encoding ASCII

Write-Host "Auditoría Windows completada. Paquete sellado en: .\$AuditDir" -ForegroundColor Green
