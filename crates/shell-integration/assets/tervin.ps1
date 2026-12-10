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
# that exits 7 followed by a `Write-Output ok` reports `133;D;7` for the second. No
# machine that has run Tervin's tests has seen this hook report a status for a typed
# command at all (`tests/real_shells.rs`).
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

if ($env:TERM_PROGRAM -ne 'Tervin') { return }
if ($env:TERVIN_SHELL_INTEGRATION -eq '0') { return }
if ($global:__TervinLoaded) { return }
$global:__TervinLoaded = $true
$global:__TervinLastHistoryId = -1

function global:__Tervin-Osc([string]$Payload) {
    $esc = [char]27
    $bel = [char]7
    [Console]::Write("$esc]$Payload$bel")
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
    __Tervin-Osc "7;file://$h$p"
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
        $exitCode = if ($global:LASTEXITCODE -ne $null) { $global:LASTEXITCODE } elseif ($?) { 0 } else { 1 }

        $last = Get-History -Count 1 -ErrorAction SilentlyContinue
        if ($last -and $last.Id -ne $global:__TervinLastHistoryId) {
            $global:__TervinLastHistoryId = $last.Id
            $cmd = __Tervin-B64 $last.CommandLine
            __Tervin-Osc "7373;cmd=$cmd;shell=powershell"
            __Tervin-Osc "133;C"
            __Tervin-Osc "133;D;$exitCode"
        }

        __Tervin-ReportCwd
        __Tervin-Osc "133;A"
        $rendered = __Tervin-OriginalPrompt
        __Tervin-Osc "133;B"
        return $rendered
    }
}

__Tervin-ReportCwd
__Tervin-Osc "133;A"
