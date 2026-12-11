@echo off
rem Inicia a overlay do Jorel sem janela de console presa (a app vive na bandeja).
cd /d "%~dp0"
if not exist node_modules\electron\dist\electron.exe (
  echo Primeira vez: instalando o Electron...
  call npm install --no-audit --no-fund || exit /b 1
)
start "" node_modules\electron\dist\electron.exe .
