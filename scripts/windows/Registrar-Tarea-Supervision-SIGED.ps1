<#
.SYNOPSIS
  Registra en el Programador de Tareas de Windows la ejecución diaria del servicio de supervisión SIGED.
.DESCRIPTION
  Permite que SIGED revise vencimientos, documentos obligatorios faltantes, calibraciones, verificaciones,
  mantenciones, revisiones y firmas pendientes sin requerir que la aplicación de escritorio esté abierta.
#>
param(
  [string]$HoraDiaria = "07:30",
  [string]$SigedDataDir = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Resolve-Path (Join-Path $ScriptDir "..\..")
$AppDir = if (Test-Path (Join-Path $RootDir "app\server\supervisionWorker.ts")) {
  Join-Path $RootDir "app"
} else {
  $RootDir.Path
}

if ([string]::IsNullOrWhiteSpace($SigedDataDir)) {
  $SigedDataDir = Join-Path $RootDir "siged-data"
}

$TaskName = "SIGED-Supervision-Diaria"
$CommandArgs = "/c set ""SIGED_DATA_DIR=$SigedDataDir"" && cd /d ""$AppDir"" && npx tsx server/supervisionWorker.ts"

$Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument $CommandArgs
$Trigger = New-ScheduledTaskTrigger -Daily -At $HoraDiaria
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Revisión diaria automática de pendientes y envío de correo resumen consolidado SIGED." -Force

Write-Host "[SIGED] Tarea programada '$TaskName' registrada correctamente a las $HoraDiaria." -ForegroundColor Green
Write-Host "[SIGED] Carpeta de datos operativa: $SigedDataDir"
