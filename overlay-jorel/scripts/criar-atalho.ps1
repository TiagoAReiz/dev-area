# Cria o atalho "Jorel (overlay)" na área de trabalho e no menu Iniciar, apontando para o Electron desta pasta.
$pasta = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $pasta 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $exe)) { Write-Error 'Rode npm install nesta pasta antes.'; exit 1 }
$s = New-Object -ComObject WScript.Shell
foreach ($d in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'))) {
  $l = $s.CreateShortcut((Join-Path $d 'Jorel (overlay).lnk'))
  $l.TargetPath = $exe; $l.Arguments = "`"$pasta`""; $l.WorkingDirectory = $pasta
  $l.Description = 'Telinha flutuante do Jorel (dev-area)'; $l.Save()
}
Write-Output 'Atalho "Jorel (overlay)" criado na área de trabalho e no menu Iniciar.'
