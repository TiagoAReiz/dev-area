# Ponte do controle do PC: uma requisição JSON por linha no stdin, uma resposta por linha no stdout.
# Coordenadas recebidas e devolvidas são pixels físicos da tela virtual. Nada além das respostas vai para o stdout.
$ErrorActionPreference = 'Stop'

$utf8 = New-Object System.Text.UTF8Encoding($false)
$entrada = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$saida = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$saida.AutoFlush = $true
$saida.NewLine = "`n"

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class JanelaInfo {
  public long Hwnd; public string Titulo; public uint Pid;
  public int X, Y, Largura, Altura; public bool Minimizada;
}

public static class PcNativo {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);

  public static void Iniciar() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { }
    try { SetThreadExecutionState(0x80000003); } catch (Exception) { }
  }

  public static bool Bloqueado() {
    IntPtr d = IntPtr.Zero;
    try { d = OpenInputDesktop(0, false, 0x0100); } catch (Exception) { return false; }
    if (d == IntPtr.Zero) return true;
    CloseDesktop(d);
    // No Windows 11 o OpenInputDesktop às vezes abre mesmo com a tela de bloqueio na frente: olha quem está em primeiro plano.
    try {
      uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
      if (pid != 0) {
        string n = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName;
        if (string.Equals(n, "LockApp", StringComparison.OrdinalIgnoreCase) || string.Equals(n, "LogonUI", StringComparison.OrdinalIgnoreCase)) return true;
      }
    } catch (Exception) { }
    return false;
  }

  public static IntPtr Ativa() { return GetForegroundWindow(); }
  public static bool Existe(IntPtr h) { return IsWindow(h); }

  public static List<JanelaInfo> Janelas() {
    List<JanelaInfo> lista = new List<JanelaInfo>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      int len = GetWindowTextLength(h);
      if (len <= 0) return true;
      int oculta = 0;
      try { DwmGetWindowAttribute(h, 14, out oculta, 4); } catch (Exception) { }
      if (oculta != 0) return true;
      StringBuilder sb = new StringBuilder(len + 1);
      GetWindowText(h, sb, sb.Capacity);
      RECT r; GetWindowRect(h, out r);
      uint pid; GetWindowThreadProcessId(h, out pid);
      JanelaInfo j = new JanelaInfo();
      j.Hwnd = h.ToInt64(); j.Titulo = sb.ToString(); j.Pid = pid;
      j.X = r.Left; j.Y = r.Top; j.Largura = r.Right - r.Left; j.Altura = r.Bottom - r.Top;
      j.Minimizada = IsIconic(h);
      lista.Add(j);
      return true;
    }, IntPtr.Zero);
    return lista;
  }

  public static bool Focar(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    if (SetForegroundWindow(h)) return true;
    IntPtr fg = GetForegroundWindow();
    uint pid;
    uint ft = GetWindowThreadProcessId(fg, out pid);
    uint eu = GetCurrentThreadId();
    bool ligou = ft != 0 && ft != eu && AttachThreadInput(eu, ft, true);
    SetForegroundWindow(h);
    if (ligou) AttachThreadInput(eu, ft, false);
    if (GetForegroundWindow() == h) return true;
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
    return GetForegroundWindow() == h;
  }

  static void Enviar(INPUT i) {
    INPUT[] v = new INPUT[] { i };
    SendInput(1, v, Marshal.SizeOf(typeof(INPUT)));
  }

  public static void Tecla(ushort vk, bool soltar, bool estendida) {
    INPUT i = new INPUT(); i.type = 1;
    i.u.ki.wVk = vk;
    i.u.ki.dwFlags = (soltar ? 2u : 0u) | (estendida ? 1u : 0u);
    Enviar(i);
  }

  public static void Unicode(ushort c, bool soltar) {
    INPUT i = new INPUT(); i.type = 1;
    i.u.ki.wScan = c;
    i.u.ki.dwFlags = 4u | (soltar ? 2u : 0u);
    Enviar(i);
  }

  // Digita caractere a caractere com uma pausa curta: em rajada, apps como o Bloco de Notas do Windows 11 perdem teclas.
  public static void Texto(string t) {
    foreach (char c in t) {
      if (c == '\r') continue;
      if (c == '\n') { Tecla(0x0D, false, false); Tecla(0x0D, true, false); }
      else { Unicode((ushort)c, false); Unicode((ushort)c, true); }
      System.Threading.Thread.Sleep(12);
    }
  }

  public static void Mouse(uint flags, uint dados) {
    INPUT i = new INPUT(); i.type = 0;
    i.u.mi.dwFlags = flags; i.u.mi.mouseData = dados;
    Enviar(i);
  }

  public static void Mover(int x, int y) { SetCursorPos(x, y); }

  public static void Clicar(int x, int y, string botao, bool duplo) {
    uint baixo = 2, cima = 4;
    if (botao == "direito") { baixo = 8; cima = 16; }
    else if (botao == "meio") { baixo = 0x20; cima = 0x40; }
    SetCursorPos(x, y);
    Thread.Sleep(40);
    int vezes = duplo ? 2 : 1;
    for (int n = 0; n < vezes; n++) {
      Mouse(baixo, 0); Thread.Sleep(20);
      Mouse(cima, 0); Thread.Sleep(40);
    }
  }

  public static void Rolar(int x, int y, int delta) {
    SetCursorPos(x, y);
    Thread.Sleep(40);
    Mouse(0x0800, unchecked((uint)(delta * 120)));
  }

  public static void Arrastar(int x1, int y1, int x2, int y2) {
    SetCursorPos(x1, y1);
    Thread.Sleep(60);
    Mouse(2, 0);
    Thread.Sleep(60);
    int passos = 20;
    for (int n = 1; n <= passos; n++) {
      SetCursorPos(x1 + (x2 - x1) * n / passos, y1 + (y2 - y1) * n / passos);
      Thread.Sleep(12);
    }
    Thread.Sleep(60);
    Mouse(4, 0);
  }
}
'@

[PcNativo]::Iniciar()

$script:refs = @{}
$script:nomesProcesso = @{}

$tiposInterativos = @('Button', 'Edit', 'ComboBox', 'CheckBox', 'RadioButton', 'ListItem', 'MenuItem', 'TabItem', 'Hyperlink', 'TreeItem', 'Document')

$teclasNomeadas = @{
  'enter' = @(0x0D, $false); 'tab' = @(0x09, $false); 'esc' = @(0x1B, $false); 'escape' = @(0x1B, $false)
  'space' = @(0x20, $false); 'espaco' = @(0x20, $false); 'backspace' = @(0x08, $false)
  'delete' = @(0x2E, $true); 'del' = @(0x2E, $true); 'insert' = @(0x2D, $true)
  'home' = @(0x24, $true); 'end' = @(0x23, $true); 'pageup' = @(0x21, $true); 'pagedown' = @(0x22, $true)
  'up' = @(0x26, $true); 'down' = @(0x28, $true); 'left' = @(0x25, $true); 'right' = @(0x27, $true)
}
$modificadores = @{ 'ctrl' = 0x11; 'shift' = 0x10; 'alt' = 0x12; 'win' = 0x5B }

function Resolver-Tecla([string]$nome) {
  if ($teclasNomeadas.ContainsKey($nome)) { return $teclasNomeadas[$nome] }
  if ($nome -match '^f([1-9]|1[0-2])$') { return @((0x70 + [int]$Matches[1] - 1), $false) }
  if ($nome -match '^[a-z0-9]$') { return @([int][char]$nome.ToUpper(), $false) }
  return $null
}

function Pegar-Elemento($ref) {
  if (-not $ref -or -not $script:refs.ContainsKey([string]$ref)) {
    throw "ref não encontrado: $ref (rode arvore de novo)"
  }
  return $script:refs[[string]$ref]
}

function Retangulo($el) {
  $r = $el.Current.BoundingRectangle
  if ($r.IsEmpty -or [double]::IsInfinity($r.X) -or [double]::IsInfinity($r.Width)) { return $null }
  return @{ x = [int][math]::Round($r.X); y = [int][math]::Round($r.Y); largura = [int][math]::Round($r.Width); altura = [int][math]::Round($r.Height) }
}

function Nome-Processo([uint32]$id) {
  if (-not $script:nomesProcesso.ContainsKey($id)) {
    $n = ''
    try { $n = (Get-Process -Id $id -ErrorAction Stop).ProcessName } catch { }
    $script:nomesProcesso[$id] = $n
  }
  return $script:nomesProcesso[$id]
}

function Esta-Bloqueado {
  # O LogonUI pode ficar residente com a sessão desbloqueada; quem decide é o desktop de entrada.
  return [PcNativo]::Bloqueado()
}

function Cmd-Janelas {
  $ativa = [PcNativo]::Ativa().ToInt64()
  $lista = @()
  foreach ($j in [PcNativo]::Janelas()) {
    $lista += @{
      hwnd = $j.Hwnd; titulo = $j.Titulo; processo = (Nome-Processo $j.Pid)
      x = $j.X; y = $j.Y; largura = $j.Largura; altura = $j.Altura
      minimizada = $j.Minimizada; ativa = ($j.Hwnd -eq $ativa)
    }
  }
  return ,$lista
}

function Cmd-Focar($req) {
  $h = [IntPtr][int64]$req.hwnd
  if (-not [PcNativo]::Existe($h)) { throw 'janela não encontrada' }
  if (-not [PcNativo]::Focar($h)) { throw 'não consegui trazer a janela para frente' }
  return @{}
}

function Cmd-Abrir($req) {
  if (-not $req.alvo) { throw 'faltou o alvo' }
  # -WindowStyle Normal: a ponte roda escondida (windowsHide) e, sem isso, o app herdaria o "abrir escondido"
  Start-Process -FilePath ([string]$req.alvo) -WindowStyle Normal | Out-Null
  return @{}
}

function Cmd-Arvore($req) {
  $h = [IntPtr]::Zero
  if ($req.hwnd) { $h = [IntPtr][int64]$req.hwnd } else { $h = [PcNativo]::Ativa() }
  if ($h -eq [IntPtr]::Zero -or -not [PcNativo]::Existe($h)) { throw 'nenhuma janela ativa' }
  $max = 300
  if ($req.max) { $max = [int]$req.max }

  $raiz = [System.Windows.Automation.AutomationElement]::FromHandle($h)
  $andador = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $script:refs = @{}
  $elementos = New-Object System.Collections.ArrayList
  $estado = @{ n = 0; truncado = $false }

  $visitar = $null
  $visitar = {
    param($pai, $nivel)
    $filho = $andador.GetFirstChild($pai)
    while ($filho -ne $null) {
      if ($estado.truncado) { return }
      $info = $null
      try { $info = $filho.Current } catch { $info = $null }
      if ($info -ne $null -and -not $info.IsOffscreen) {
        $tipo = $info.ControlType.ProgrammaticName -replace '^ControlType\.', ''
        $nome = [string]$info.Name
        if ($nome.Trim() -ne '' -or $tiposInterativos -contains $tipo) {
          $ret = Retangulo $filho
          if ($ret -ne $null) {
            if ($estado.n -ge $max) { $estado.truncado = $true; return }
            $estado.n++
            $ref = 'e' + $estado.n
            $script:refs[$ref] = $filho
            $item = [ordered]@{ ref = $ref; tipo = $tipo; nome = $nome }
            $padrao = $null
            try {
              if ($filho.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$padrao)) {
                $valor = [string]$padrao.Current.Value
                if ($valor -ne '') { $item['valor'] = $valor }
              }
            } catch { }
            $item['x'] = $ret.x; $item['y'] = $ret.y; $item['largura'] = $ret.largura; $item['altura'] = $ret.altura
            $item['habilitado'] = [bool]$info.IsEnabled
            $item['nivel'] = $nivel
            [void]$elementos.Add($item)
          }
        }
        if ($nivel -lt 40) { & $visitar $filho ($nivel + 1) }
      }
      try { $filho = $andador.GetNextSibling($filho) } catch { $filho = $null }
    }
  }
  & $visitar $raiz 0

  return @{
    janela = @{ hwnd = $h.ToInt64(); titulo = [string]$raiz.Current.Name }
    elementos = @($elementos)
    truncado = $estado.truncado
  }
}

function Cmd-Print($req) {
  if (-not $req.arquivo) { throw 'faltou o arquivo' }
  $telas = [System.Windows.Forms.Screen]::AllScreens
  $largMax = 1280
  if ($req.largura) { $largMax = [int]$req.largura }
  $indice = -1
  if ($req.monitor -ne $null) { $indice = [int]$req.monitor }
  else { for ($i = 0; $i -lt $telas.Count; $i++) { if ($telas[$i].Primary) { $indice = $i } } }
  if ($indice -lt 0 -or $indice -ge $telas.Count) { throw "monitor inexistente: $indice" }
  $b = $telas[$indice].Bounds

  $dir = Split-Path -Parent ([string]$req.arquivo)
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }

  $orig = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
  try {
    $g = [System.Drawing.Graphics]::FromImage($orig)
    try { $g.CopyFromScreen($b.X, $b.Y, 0, 0, $orig.Size) } finally { $g.Dispose() }
    $larg = $b.Width; $alt = $b.Height
    $final = $orig
    if ($largMax -gt 0 -and $b.Width -gt $largMax) {
      $larg = $largMax
      $alt = [int][math]::Max(1, [math]::Round($b.Height * $largMax / $b.Width))
      $final = New-Object System.Drawing.Bitmap($larg, $alt)
      $g2 = [System.Drawing.Graphics]::FromImage($final)
      try {
        $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g2.DrawImage($orig, 0, 0, $larg, $alt)
      } finally { $g2.Dispose() }
    }
    try { $final.Save([string]$req.arquivo, [System.Drawing.Imaging.ImageFormat]::Png) }
    finally { if ($final -ne $orig) { $final.Dispose() } }
  } finally { $orig.Dispose() }

  $monitores = @()
  for ($i = 0; $i -lt $telas.Count; $i++) {
    $t = $telas[$i].Bounds
    $monitores += @{ indice = $i; x = $t.X; y = $t.Y; largura = $t.Width; altura = $t.Height; principal = [bool]$telas[$i].Primary }
  }
  return @{
    arquivo = [string]$req.arquivo; largura = $larg; altura = $alt
    escala = ([double]$b.Width / $larg); x0 = $b.X; y0 = $b.Y; monitor = $indice
    monitores = $monitores
  }
}

function Cmd-Clicar($req) {
  $botao = 'esquerdo'
  if ($req.botao) { $botao = [string]$req.botao }
  if (@('esquerdo', 'direito', 'meio') -notcontains $botao) { throw "botão inválido: $botao" }
  $duplo = [bool]$req.duplo
  if ($req.ref) {
    $el = Pegar-Elemento $req.ref
    if ($botao -eq 'esquerdo' -and -not $duplo) {
      $padrao = $null
      $tem = $false
      try { $tem = $el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$padrao) } catch { }
      if ($tem) { $padrao.Invoke(); return @{} }
    }
    $ret = Retangulo $el
    if ($ret -eq $null) { throw 'o elemento não tem posição na tela' }
    $x = [int]($ret.x + $ret.largura / 2); $y = [int]($ret.y + $ret.altura / 2)
  } elseif ($req.x -ne $null -and $req.y -ne $null) {
    $x = [int]$req.x; $y = [int]$req.y
  } else {
    throw 'informe ref ou x e y'
  }
  [PcNativo]::Clicar($x, $y, $botao, $duplo)
  return @{}
}

function Cmd-Digitar($req) {
  if ($req.texto -eq $null) { throw 'faltou o texto' }
  $texto = [string]$req.texto
  $el = $null
  if ($req.ref) {
    $el = Pegar-Elemento $req.ref
    $padrao = $null
    $tem = $false
    try { $tem = $el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$padrao) } catch { }
    if ($tem -and -not $padrao.Current.IsReadOnly) { $padrao.SetValue($texto); return @{} }
    $el.SetFocus()
    Start-Sleep -Milliseconds 80
  }
  [PcNativo]::Texto($texto)
  return @{}
}

function Cmd-Tecla($req) {
  if (-not $req.combo) { throw 'faltou o combo' }
  $partes = @(([string]$req.combo).ToLower().Split('+') | ForEach-Object { $_.Trim() })
  if ($partes.Count -lt 1 -or @($partes | Where-Object { $_ -eq '' }).Count -gt 0) { throw "combo inválido: $($req.combo)" }
  $mods = @()
  for ($i = 0; $i -lt $partes.Count - 1; $i++) {
    if (-not $modificadores.ContainsKey($partes[$i])) { throw "modificador desconhecido: $($partes[$i])" }
    $mods += $modificadores[$partes[$i]]
  }
  $ultima = $partes[$partes.Count - 1]
  if ($modificadores.ContainsKey($ultima) -and $partes.Count -eq 1) {
    $principal = @($modificadores[$ultima], $false)
  } else {
    $principal = Resolver-Tecla $ultima
    if ($principal -eq $null) { throw "tecla desconhecida: $ultima" }
  }
  try {
    foreach ($m in $mods) { [PcNativo]::Tecla([uint16]$m, $false, $false) }
    [PcNativo]::Tecla([uint16]$principal[0], $false, [bool]$principal[1])
    [PcNativo]::Tecla([uint16]$principal[0], $true, [bool]$principal[1])
  } finally {
    [array]::Reverse($mods)
    foreach ($m in $mods) { [PcNativo]::Tecla([uint16]$m, $true, $false) }
  }
  return @{}
}

function Cmd-Rolar($req) {
  if ($req.x -eq $null -or $req.y -eq $null -or $req.delta -eq $null) { throw 'informe x, y e delta' }
  [PcNativo]::Rolar([int]$req.x, [int]$req.y, [int]$req.delta)
  return @{}
}

function Cmd-Arrastar($req) {
  foreach ($k in 'x1', 'y1', 'x2', 'y2') { if ($req.$k -eq $null) { throw 'informe x1, y1, x2 e y2' } }
  [PcNativo]::Arrastar([int]$req.x1, [int]$req.y1, [int]$req.x2, [int]$req.y2)
  return @{}
}

function Responder($obj) {
  $saida.WriteLine((ConvertTo-Json -InputObject $obj -Compress -Depth 6))
}

$saida.WriteLine('{"pronto":true}')

while ($true) {
  $linha = $entrada.ReadLine()
  if ($linha -eq $null) { break }
  if ($linha.Trim() -eq '') { continue }

  $req = $null
  try { $req = $linha | ConvertFrom-Json } catch { $req = $null }
  if ($req -eq $null -or $req -isnot [System.Management.Automation.PSCustomObject]) {
    Responder @{ id = $null; ok = $false; erro = 'JSON inválido' }
    continue
  }

  $id = $req.id
  try {
    $cmd = [string]$req.cmd
    if ($cmd -ne 'ping' -and $cmd -ne 'bloqueado' -and (Esta-Bloqueado)) { throw 'PC bloqueado' }
    switch ($cmd) {
      'ping' { $r = 'pong' }
      'bloqueado' { $r = @{ bloqueado = (Esta-Bloqueado) } }
      'janelas' { $r = Cmd-Janelas }
      'focar' { $r = Cmd-Focar $req }
      'abrir' { $r = Cmd-Abrir $req }
      'arvore' { $r = Cmd-Arvore $req }
      'print' { $r = Cmd-Print $req }
      'clicar' { $r = Cmd-Clicar $req }
      'digitar' { $r = Cmd-Digitar $req }
      'tecla' { $r = Cmd-Tecla $req }
      'rolar' { $r = Cmd-Rolar $req }
      'arrastar' { $r = Cmd-Arrastar $req }
      default { throw "comando desconhecido: $cmd" }
    }
    Responder @{ id = $id; ok = $true; r = $r }
  } catch {
    Responder @{ id = $id; ok = $false; erro = [string]$_.Exception.Message }
  }
}
