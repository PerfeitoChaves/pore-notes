$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $ScriptDir
$ExePath = Join-Path $RootDir 'Pore.exe'
$IconPath = Join-Path $ScriptDir 'pore.ico'

if (-not (Test-Path $ExePath)) {
  Write-Error "Pore.exe nao encontrado em $ExePath. Execute 'npm run desktop:build' primeiro."
  exit 1
}

$WshShell = New-Object -ComObject WScript.Shell

$DesktopPath = [Environment]::GetFolderPath('Desktop')
$DesktopLink = Join-Path $DesktopPath 'pore..lnk'
$StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'pore.'
if (-not (Test-Path $StartMenuDir)) {
  New-Item -ItemType Directory -Path $StartMenuDir | Out-Null
}
$StartMenuLink = Join-Path $StartMenuDir 'pore..lnk'

foreach ($TargetLink in @($DesktopLink, $StartMenuLink)) {
  $Shortcut = $WshShell.CreateShortcut($TargetLink)
  $Shortcut.TargetPath = $ExePath
  $Shortcut.WorkingDirectory = $RootDir
  if (Test-Path $IconPath) {
    $Shortcut.IconLocation = $IconPath
  }
  $Shortcut.Description = 'pore. - Espaco minimalista para notas e treinos'
  $Shortcut.Save()
  Write-Host "Atalho criado: $TargetLink"
}
