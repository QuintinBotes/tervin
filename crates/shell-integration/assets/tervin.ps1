# Tervin shell integration — PowerShell
#
# PowerShell has no preexec hook, so the command line is read from history when
# the next prompt is drawn. That means the command and its result are reported
# together at completion rather than at submission, so a Block appears when the
# command finishes.
#
# Its status is not exact. It is `$LASTEXITCODE` as this hook finds it, which a
# script can assign anything, so it is not checked to be a number; and PowerShell
# leaves it at the last native command's code, so it can be stale: a native command
# that exits 7 followed by a `Write-Output ok` reports `133;D;7` for the second.
#
# The directory in OSC 7 is percent-encoded: its UTF-8 bytes, taken once over the
# whole string so a surrogate pair stays one character, are written %XX wherever they
# fall outside A-Za-z0-9/._~-, so no directory name can end the sequence and write a
# prompt mark of its own. The host is checked rather than encoded: it is written only
# when every byte is in A-Za-z0-9._-, and as `localhost` otherwise, so a remote host
# named outside that set reads as this machine. A path byte that is not part of valid
# UTF-8 is recorded by Tervin's percent-decoder as U+FFFD. All of this is checked by
# reading only: no `pwsh` has run this file's encoding.
#
# Disable with: $env:TERVIN_SHELL_INTEGRATION = '0'

# Take the secret this shell signs its marks with, before anything else can (#161). Tervin
# leaves it in a private file and names the file here. It goes into variables no child is
# given, and the file goes at once.
if ($env:TERVIN_MARK_KEY) {
    try {
        $global:__TervinK0, $global:__TervinK1 =
            [long[]]([IO.File]::ReadAllText($env:TERVIN_MARK_KEY).Trim() -split ' ')
        [IO.File]::Delete($env:TERVIN_MARK_KEY)
    } catch {}
    Remove-Item Env:TERVIN_MARK_KEY
}

if ($env:TERM_PROGRAM -ne 'Tervin') { return }
if ($env:TERVIN_SHELL_INTEGRATION -eq '0') { return }
# Asked for by name, because your strict mode makes reading one that is not set an error.
if (Test-Path Variable:global:__TervinLoaded) { return }
$global:__TervinLoaded = $true
$global:__TervinLastHistoryId = -1
[long]$global:__TervinCount = 0
if (-not (Test-Path Variable:global:__TervinK0)) { $global:__TervinK0 = $null }

function global:__Tervin-Osc([string]$Payload) {
    $esc = [char]27
    $bel = [char]7
    [Console]::Write("$esc]$Payload$bel")
}

# Write one mark, signed: `;sig=<count>.<a>.<b>`, HalfSipHash-2-4 over the count and the kind
# of mark: 65 to 68 for A to D, 77 for 7373, 55 for the directory. A shell that was given no
# secret writes the mark bare, and Tervin then says the pane's marks are not signed.
function global:__Tervin-Mark([string]$Payload, [int]$Kind) {
    if (-not $global:__TervinK0) { __Tervin-Osc $Payload; return }
    [long]$f = 0xffffffffL
    $global:__TervinCount++
    [long]$m = $global:__TervinCount * 256 + $Kind
    [long]$v0 = $global:__TervinK0
    [long]$v1 = $global:__TervinK1 -bxor 0xee
    [long]$v2 = $global:__TervinK0 -bxor 0x6c796765
    [long]$v3 = $global:__TervinK1 -bxor 0x74656462 -bxor $m
    [long]$a = 0
    foreach ($r in 1..12) {
        $v0 = ($v0 + $v1) -band $f; $v1 = ((($v1 -shl 5) -bor ($v1 -shr 27)) -band $f) -bxor $v0
        $v0 = (($v0 -shl 16) -bor ($v0 -shr 16)) -band $f
        $v2 = ($v2 + $v3) -band $f; $v3 = ((($v3 -shl 8) -bor ($v3 -shr 24)) -band $f) -bxor $v2
        $v0 = ($v0 + $v3) -band $f; $v3 = ((($v3 -shl 7) -bor ($v3 -shr 25)) -band $f) -bxor $v0
        $v2 = ($v2 + $v1) -band $f; $v1 = ((($v1 -shl 13) -bor ($v1 -shr 19)) -band $f) -bxor $v2
        $v2 = (($v2 -shl 16) -bor ($v2 -shr 16)) -band $f
        if ($r -eq 2) { $v0 = $v0 -bxor $m; $m = 0x04000000; $v3 = $v3 -bxor $m }
        elseif ($r -eq 4) { $v0 = $v0 -bxor $m; $v2 = $v2 -bxor 0xee }
        elseif ($r -eq 8) { $a = $v1 -bxor $v3; $v1 = $v1 -bxor 0xdd }
    }
    __Tervin-Osc "$Payload;sig=$($global:__TervinCount).$a.$($v1 -bxor $v3)"
}

function global:__Tervin-B64([string]$Value) {
    if ([string]::IsNullOrEmpty($Value)) { return '' }
    [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Value))
}

function global:__Tervin-UrlEncode([string]$Value) {
    $safe = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/._~-'
    $out = [Text.StringBuilder]::new()
    foreach ($b in [Text.Encoding]::UTF8.GetBytes($Value)) {
        if ($safe.IndexOf([char]$b) -ge 0) { [void]$out.Append([char]$b) }
        else { [void]$out.Append('%' + $b.ToString('X2')) }
    }
    $out.ToString()
}

function global:__Tervin-ReportCwd() {
    # Only filesystem locations are meaningful as a cwd; registry and other
    # providers are skipped rather than reported as paths.
    if ($ExecutionContext.SessionState.Path.CurrentLocation.Provider.Name -ne 'FileSystem') { return }
    $p = $ExecutionContext.SessionState.Path.CurrentLocation.ProviderPath -replace '\\', '/'
    if ($p -notmatch '^/') { $p = "/$p" }
    # Checked, not encoded: an encoder keeps `/`, which moves where the path begins.
    $h = [System.Net.Dns]::GetHostName()
    if ($h -cnotmatch '^[A-Za-z0-9._-]+\z') { $h = 'localhost' }
    $p = __Tervin-UrlEncode $p
    __Tervin-Mark "7;file://$h$p" 55
}

# Say what this shell's programs run in (#1010): the Python environment, the `node` a line would
# start, and the files `kubectl` would read. Only names and paths, for a label: Tervin looks at the
# files, off the prompt. It starts no process.
function global:__Tervin-ReportEnv() {
    # Whatever goes wrong here under your strict mode, the prompt is drawn.
    try {
        # Nothing behind a function or an alias of yours, which comes before any file. Asked for a
        # program only, because a wider question loads modules to look for the name in.
        $node = ''
        if (-not (Test-Path Function:node) -and -not (Test-Path Alias:node)) {
            $found = Get-Command node -CommandType Application -TotalCount 1 -ErrorAction SilentlyContinue
            if ($found) { $node = $found.Source }
        }
        $kube = if ($env:KUBECONFIG) { $env:KUBECONFIG } else { "$HOME/.kube/config" }
        # `late`: this shell names a command only once it has ended.
        $all = '7373;late=1'
        foreach ($pair in @(@('venv', $env:VIRTUAL_ENV), @('conda', $env:CONDA_DEFAULT_ENV), @('node', $node), @('kube', $kube))) {
            # Left out rather than cut: half a path is another path.
            $value = if ("$($pair[1])".Length -le 1024) { __Tervin-UrlEncode "$($pair[1])" } else { '' }
            $all += ";$($pair[0])=$value"
        }
        __Tervin-Mark $all 77
    } catch {}
}

if (-not (Get-Command __Tervin-OriginalPrompt -ErrorAction SilentlyContinue)) {
    # Preserve whatever prompt the user already had.
    $existing = (Get-Command prompt -ErrorAction SilentlyContinue).ScriptBlock
    if ($existing) {
        Set-Item -Path function:global:__Tervin-OriginalPrompt -Value $existing
    } else {
        function global:__Tervin-OriginalPrompt { "PS $($ExecutionContext.SessionState.Path.CurrentLocation)> " }
    }

    function global:prompt {
        # First, because asking for anything else sets it.
        $ok = $?
        # Not set until a program has run, and your strict mode makes reading it then an error.
        $exitCode = if ((Test-Path Variable:global:LASTEXITCODE) -and $global:LASTEXITCODE -ne $null) { $global:LASTEXITCODE } elseif ($ok) { 0 } else { 1 }

        $last = Get-History -Count 1 -ErrorAction SilentlyContinue
        if ($last -and $last.Id -ne $global:__TervinLastHistoryId) {
            $global:__TervinLastHistoryId = $last.Id
            $cmd = __Tervin-B64 $last.CommandLine
            __Tervin-Mark "7373;cmd=$cmd;shell=powershell" 77
            __Tervin-Mark "133;C" 67
            __Tervin-Mark "133;D;$exitCode" 68
        }

        __Tervin-ReportCwd
        __Tervin-Mark "133;A" 65
        $rendered = __Tervin-OriginalPrompt
        # After yours, because direnv and others like it set the environment there.
        __Tervin-ReportEnv
        __Tervin-Mark "133;B" 66
        return $rendered
    }
}

__Tervin-ReportCwd
__Tervin-Mark "133;A" 65
