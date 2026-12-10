<#
.SYNOPSIS
  Registra en el Programador de Tareas de Windows la ejecución diaria del servicio de supervisión SIGED.
.DESCRIPTION
  Permite que SIGED revise vencimientos, documentos obligatorios faltantes, calibraciones, verificaciones,
  mantenciones, revisiones y firmas pendientes usando el runtime embebido del paquete portable.
#>
param(
  [string]$HoraDiaria = "07:30",
  [string]$SigedDataDir = "",
  [string]$SigedDbDir = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = (Resolve-Path (Join-Path $ScriptDir "..\..")).Path
$PortableWorker = Join-Path $RootDir "app\supervisionWorker.mjs"
$PortableNode = Join-Path $RootDir "runtime\node.exe"

if ([string]::IsNullOrWhiteSpace($SigedDataDir)) {
  $SigedDataDir = Join-Path $RootDir "siged-data"
}

if (Test-Path $PortableWorker) {
  $AppDir = Join-Path $RootDir "app"
  $NodeCmd = if (Test-Path $PortableNode) { "`"$PortableNode`"" } else { "node" }
  $DbEnv = if (-not [string]::IsNullOrWhiteSpace($SigedDbDir)) { "&& set `"SIGED_DB_DIR=$SigedDbDir`" " } else { "" }
  $CommandArgs = "/c set `"SIGED_DATA_DIR=$SigedDataDir`" $DbEnv&& cd /d `"$AppDir`" && $NodeCmd supervisionWorker.mjs"
} else {
  $DbEnv = if (-not [string]::IsNullOrWhiteSpace($SigedDbDir)) { "&& set `"SIGED_DB_DIR=$SigedDbDir`" " } else { "" }
  $CommandArgs = "/c set `"SIGED_DATA_DIR=$SigedDataDir`" $DbEnv&& cd /d `"$RootDir`" && npx tsx server/supervisionWorker.ts"
}

$TaskName = "SIGED-Supervision-Diaria"
$Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument $CommandArgs
$Trigger = New-ScheduledTaskTrigger -Daily -At $HoraDiaria
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Revisión diaria automática de pendientes SIGED ANAM." -Force

Write-Host "[SIGED] Tarea programada '$TaskName' registrada correctamente a las $HoraDiaria." -ForegroundColor Green
Write-Host "[SIGED] Carpeta de documentos: $SigedDataDir"
if (-not [string]::IsNullOrWhiteSpace($SigedDbDir)) {
  Write-Host "[SIGED] Base SQLite local: $SigedDbDir"
}
