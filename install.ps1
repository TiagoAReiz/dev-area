# Instala (ou atualiza) o dev-area no Claude Code - Windows.
# Uso:  irm https://raw.githubusercontent.com/TiagoAReiz/dev-area/main/install.ps1 | iex
# ASCII puro de proposito: roda via "irm | iex" sem problema de encoding.
function Install-DevArea {
    param([string]$Fonte = 'TiagoAReiz/dev-area')

    if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
        Write-Host 'Claude Code nao encontrado. Instale antes: https://claude.com/claude-code' -ForegroundColor Yellow
        return
    }
    $lista = (& claude plugin marketplace list 2>$null) -join "`n"
    if ($lista -match 'dev-area') {
        Write-Host 'Atualizando o marketplace dev-area...'
        & claude plugin marketplace update dev-area
    } else {
        Write-Host "Adicionando o marketplace $Fonte..."
        & claude plugin marketplace add $Fonte
    }
    & claude plugin install dev-area@dev-area
    if ($LASTEXITCODE -ne 0) { & claude plugin update dev-area@dev-area }

    Write-Host ''
    Write-Host 'Pronto. Abra o Claude Code e rode /dev-area:setup (so na primeira vez).' -ForegroundColor Green
    Write-Host 'Depois: /dev-area:inicio para ver o que da pra fazer, /dev-area:painel para o painel.'
}
Install-DevArea @args
