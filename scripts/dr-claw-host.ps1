<#
.SYNOPSIS
  Manage the Dr. Claw always-on local/tailnet research host on Windows.

.DESCRIPTION
  Provides start, stop, status, logs, install-task, and uninstall-task actions
  for running Dr. Claw production builds (dist/ + server/index.js) on a single
  always-on host machine with optional private-network (Tailscale Serve HTTPS)
  cross-device access.

  Safe by default:
  - Binds to 127.0.0.1 (loopback) so the port is never exposed to the public internet.
  - Defaults DR_CLAW_T3_REMOTE_ACCESS to 'local'.
  - Tailscale Serve is strictly opt-in via -TailscaleServe.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\dr-claw-host.ps1 -Action status
  powershell -ExecutionPolicy Bypass -File scripts\dr-claw-host.ps1 -Action start
  powershell -ExecutionPolicy Bypass -File scripts\dr-claw-host.ps1 -Action start -RemoteAccess tailnet -TailscaleServe
  powershell -ExecutionPolicy Bypass -File scripts\dr-claw-host.ps1 -Action stop -TailscaleServe
  powershell -ExecutionPolicy Bypass -File scripts\dr-claw-host.ps1 -Action install-task -RemoteAccess tailnet -TailscaleServe
#>
[CmdletBinding()]
param(
    [ValidateSet('start', 'stop', 'status', 'logs', 'install-task', 'uninstall-task')]
    [string]$Action = 'status',

    [ValidateRange(1, 65535)]
    [int]$Port = 3001,

    [string]$BindHost = '127.0.0.1',

    [ValidateSet('local', 'tailnet')]
    [string]$RemoteAccess = 'local',

    [string]$AllowedOrigins = '',

    [switch]$TailscaleServe,

    [switch]$DisableT3
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ScriptPath = $MyInvocation.MyCommand.Path
$PortWasExplicit = $PSBoundParameters.ContainsKey('Port')
$BindHostWasExplicit = $PSBoundParameters.ContainsKey('BindHost')
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$RuntimeRoot = Join-Path $RepoRoot '.runtime'
$RuntimeDir = Join-Path $RuntimeRoot 'host'
$PidFile = Join-Path $RuntimeDir 'dr-claw-host.pid'
$MetaFile = Join-Path $RuntimeDir 'dr-claw-host.json'
$StdoutLog = Join-Path $RuntimeDir 'stdout.log'
$StderrLog = Join-Path $RuntimeDir 'stderr.log'
$DistIndex = Join-Path (Join-Path $RepoRoot 'dist') 'index.html'
$ServerEntry = Join-Path (Join-Path $RepoRoot 'server') 'index.js'
$TaskName = 'DrClawResearchHost'

function Get-ProbeHost {
    param([string]$TargetBindHost)

    if ([string]::IsNullOrWhiteSpace($TargetBindHost)) {
        return '127.0.0.1'
    }
    $trimmed = $TargetBindHost.Trim()
    if ($trimmed -eq '0.0.0.0' -or $trimmed -eq '::' -or $trimmed -eq '[::]' -or $trimmed -eq 'localhost') {
        return '127.0.0.1'
    }
    return $trimmed
}

function Get-RecordedPid {
    if (-not (Test-Path -LiteralPath $PidFile)) {
        return $null
    }
    try {
        $raw = (Get-Content -LiteralPath $PidFile -ErrorAction Stop | Select-Object -First 1)
        if ($null -eq $raw) {
            return $null
        }
        $parsed = 0
        if ([int]::TryParse($raw.Trim(), [ref]$parsed) -and $parsed -gt 0) {
            return $parsed
        }
    } catch {
        return $null
    }
    return $null
}

function Get-ObjProp {
    param(
        [object]$Obj,
        [string]$Name,
        [object]$Default = $null
    )

    if ($null -eq $Obj) {
        return $Default
    }
    $prop = $Obj.PSObject.Properties[$Name]
    if ($null -eq $prop) {
        return $Default
    }
    return $prop.Value
}

function Get-RecordedMeta {
    if (-not (Test-Path -LiteralPath $MetaFile)) {
        return $null
    }
    try {
        $raw = Get-Content -LiteralPath $MetaFile -Raw -ErrorAction Stop
        if ([string]::IsNullOrWhiteSpace($raw)) {
            return $null
        }
        return ($raw | ConvertFrom-Json)
    } catch {
        return $null
    }
}

function Get-RunningNodeProcess {
    param([int]$ProcessId)

    if ($ProcessId -le 0) {
        return $null
    }
    $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($null -eq $proc) {
        return $null
    }
    if ($proc.ProcessName -ine 'node') {
        return $null
    }
    return $proc
}

function Test-AuthStatusEndpoint {
    param(
        [string]$CheckHost,
        [int]$CheckPort,
        [int]$TimeoutSec = 3
    )

    $probeHost = Get-ProbeHost -TargetBindHost $CheckHost
    $url = "http://${probeHost}:${CheckPort}/api/auth/status"
    try {
        $resp = Invoke-RestMethod -Uri $url -Method Get -TimeoutSec $TimeoutSec -UseBasicParsing -ErrorAction Stop
        return New-Object PSObject -Property @{
            Reachable = $true
            Url       = $url
            Data      = $resp
            Error     = $null
        }
    } catch {
        return New-Object PSObject -Property @{
            Reachable = $false
            Url       = $url
            Data      = $null
            Error     = $_.Exception.Message
        }
    }
}

function Remove-RuntimeStateFiles {
    if (Test-Path -LiteralPath $PidFile) {
        Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $MetaFile) {
        Remove-Item -LiteralPath $MetaFile -Force -ErrorAction SilentlyContinue
    }
}

function Get-T3CliInfo {
    $cmd = Get-Command 't3' -ErrorAction SilentlyContinue
    if ($null -eq $cmd) {
        return New-Object PSObject -Property @{
            Available = $false
            Path      = $null
            Version   = $null
            Error     = 't3 CLI not found in PATH'
        }
    }

    try {
        $output = & $cmd.Source --version 2>&1
        $exitCode = $LASTEXITCODE
        $text = (($output | ForEach-Object { $_.ToString() }) -join ' ').Trim()
        if ($exitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($text)) {
            return New-Object PSObject -Property @{
                Available = $true
                Path      = $cmd.Source
                Version   = $text
                Error     = $null
            }
        }
        return New-Object PSObject -Property @{
            Available = $false
            Path      = $cmd.Source
            Version   = $text
            Error     = "t3 --version exited with code $exitCode"
        }
    } catch {
        return New-Object PSObject -Property @{
            Available = $false
            Path      = $cmd.Source
            Version   = $null
            Error     = $_.Exception.Message
        }
    }
}

function Get-TailscaleServeInfo {
    $cmd = Get-Command 'tailscale' -ErrorAction SilentlyContinue
    if ($null -eq $cmd) {
        return New-Object PSObject -Property @{
            Installed = $false
            Path      = $null
            Output    = 'tailscale CLI not found in PATH'
            ExitCode  = -1
        }
    }

    try {
        $output = & $cmd.Source serve status 2>&1
        $exitCode = $LASTEXITCODE
        $text = (($output | ForEach-Object { $_.ToString() }) -join [Environment]::NewLine).Trim()
        if ([string]::IsNullOrWhiteSpace($text)) {
            $text = '(empty output)'
        }
        return New-Object PSObject -Property @{
            Installed = $true
            Path      = $cmd.Source
            Output    = $text
            ExitCode  = $exitCode
        }
    } catch {
        return New-Object PSObject -Property @{
            Installed = $true
            Path      = $cmd.Source
            Output    = $_.Exception.Message
            ExitCode  = 1
        }
    }
}

function Invoke-HostStart {
    $nodeCmd = Get-Command 'node' -ErrorAction SilentlyContinue
    if ($null -eq $nodeCmd) {
        Write-Error 'node executable not found in PATH. Install Node.js (20/22/24) and try again.'
        exit 1
    }

    if (-not (Test-Path -LiteralPath $ServerEntry)) {
        Write-Error "Server entry file not found: $ServerEntry"
        exit 1
    }

    if (-not (Test-Path -LiteralPath $DistIndex)) {
        Write-Host '[ERROR] Production frontend build not found (dist/index.html is missing).' -ForegroundColor Red
        Write-Host '        Run "npm run build" in the repository root before starting the always-on host.'
        exit 1
    }

    if ([string]::IsNullOrWhiteSpace($BindHost)) {
        $BindHost = '127.0.0.1'
    } else {
        $BindHost = $BindHost.Trim()
    }

    if ($BindHost -eq '0.0.0.0' -or $BindHost -eq '::' -or $BindHost -eq '[::]') {
        Write-Warning "BindHost is set to '$BindHost'. For security, prefer the default '127.0.0.1' and expose cross-device access via Tailscale Serve HTTPS."
    }

    if ($TailscaleServe -and $RemoteAccess -eq 'local') {
        Write-Warning 'TailscaleServe was requested while RemoteAccess is "local". Browser access over https://<machine>.<tailnet>.ts.net requires -RemoteAccess tailnet for /api/t3 and CORS.'
    }

    $existingPid = Get-RecordedPid
    if ($null -ne $existingPid) {
        $existingProc = Get-RunningNodeProcess -ProcessId $existingPid
        if ($null -ne $existingProc) {
            $meta = Get-RecordedMeta
            $activePort = $Port
            $activeHost = $BindHost
            if ($null -ne $meta) {
                $savedPort = Get-ObjProp -Obj $meta -Name 'port'
                $savedHost = Get-ObjProp -Obj $meta -Name 'bindHost'
                if ($null -ne $savedPort) { $activePort = [int]$savedPort }
                if (-not [string]::IsNullOrWhiteSpace([string]$savedHost)) { $activeHost = [string]$savedHost }
            }
            $health = Test-AuthStatusEndpoint -CheckHost $activeHost -CheckPort $activePort
            Write-Host "[OK] Dr. Claw host is already running (PID: $existingPid)." -ForegroundColor Green
            Write-Host "     Local URL : http://$(Get-ProbeHost -TargetBindHost $activeHost):${activePort}"
            if ($health.Reachable) {
                Write-Host "     Health    : Reachable ($($health.Url))"
            } else {
                Write-Host "     Health    : Not responding on $($health.Url) - inspect logs with -Action logs" -ForegroundColor Yellow
            }
            return
        } else {
            Write-Host "[INFO] Removing stale PID file (PID $existingPid is no longer a running node process)." -ForegroundColor Yellow
            Remove-RuntimeStateFiles
        }
    }

    $preCheck = Test-AuthStatusEndpoint -CheckHost $BindHost -CheckPort $Port -TimeoutSec 2
    if ($preCheck.Reachable) {
        Write-Host "[ERROR] Another service is already responding at $($preCheck.Url)." -ForegroundColor Red
        Write-Host '        Stop the existing process or pass a different -Port to avoid silent port fallback.'
        exit 1
    }

    if (-not (Test-Path -LiteralPath $RuntimeDir)) {
        New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
    }

    $savedEnv = @{
        HOST                       = $env:HOST
        PORT                       = $env:PORT
        NODE_ENV                   = $env:NODE_ENV
        DR_CLAW_T3_ENABLED         = $env:DR_CLAW_T3_ENABLED
        DR_CLAW_T3_REMOTE_ACCESS   = $env:DR_CLAW_T3_REMOTE_ACCESS
        DR_CLAW_T3_ALLOWED_ORIGINS = $env:DR_CLAW_T3_ALLOWED_ORIGINS
    }

    $t3EnabledValue = '1'
    if ($DisableT3) {
        $t3EnabledValue = '0'
    }

    $proc = $null
    try {
        $env:HOST = $BindHost
        $env:PORT = [string]$Port
        $env:NODE_ENV = 'production'
        $env:DR_CLAW_T3_ENABLED = $t3EnabledValue
        $env:DR_CLAW_T3_REMOTE_ACCESS = $RemoteAccess
        if (-not [string]::IsNullOrWhiteSpace($AllowedOrigins)) {
            $env:DR_CLAW_T3_ALLOWED_ORIGINS = $AllowedOrigins.Trim()
        } else {
            Remove-Item -Path 'Env:DR_CLAW_T3_ALLOWED_ORIGINS' -ErrorAction SilentlyContinue
        }

        $proc = Start-Process -FilePath $nodeCmd.Source `
            -ArgumentList @('server/index.js') `
            -WorkingDirectory $RepoRoot `
            -WindowStyle Hidden `
            -RedirectStandardOutput $StdoutLog `
            -RedirectStandardError $StderrLog `
            -PassThru
    } finally {
        foreach ($key in $savedEnv.Keys) {
            $origVal = $savedEnv[$key]
            if ($null -eq $origVal) {
                Remove-Item -Path "Env:$key" -ErrorAction SilentlyContinue
            } else {
                Set-Item -Path "Env:$key" -Value $origVal
            }
        }
    }

    if ($null -eq $proc -or $proc.Id -le 0) {
        Write-Error 'Failed to launch node server/index.js process.'
        exit 1
    }

    Set-Content -LiteralPath $PidFile -Value ([string]$proc.Id) -Encoding ASCII
    $metaObj = New-Object PSObject -Property @{
        pid            = $proc.Id
        bindHost       = $BindHost
        port           = $Port
        remoteAccess   = $RemoteAccess
        allowedOrigins = $AllowedOrigins.Trim()
        t3Enabled      = ($t3EnabledValue -eq '1')
        tailscaleServe = [bool]$TailscaleServe
        startedAt      = (Get-Date).ToString('o')
    }
    $metaObj | ConvertTo-Json | Set-Content -LiteralPath $MetaFile -Encoding UTF8

    $probeHost = Get-ProbeHost -TargetBindHost $BindHost
    $ready = $false
    $lastHealth = $null
    $maxAttempts = 40
    for ($i = 0; $i -lt $maxAttempts; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $proc.Refresh()
            if ($proc.HasExited) {
                break
            }
        } catch {
            # Ignore refresh errors and rely on endpoint check
        }

        $lastHealth = Test-AuthStatusEndpoint -CheckHost $BindHost -CheckPort $Port -TimeoutSec 2
        if ($lastHealth.Reachable) {
            $ready = $true
            break
        }
    }

    if (-not $ready) {
        Write-Host "[ERROR] Dr. Claw host failed to become reachable on http://${probeHost}:${Port}/api/auth/status." -ForegroundColor Red
        try {
            $proc.Refresh()
            if ($proc.HasExited) {
                Write-Host "        Process exited early with exit code $($proc.ExitCode)." -ForegroundColor Red
                Remove-RuntimeStateFiles
            } else {
                Write-Host "        Process (PID $($proc.Id)) is still running but did not answer in time." -ForegroundColor Yellow
            }
        } catch {
            # Ignore
        }
        if (Test-Path -LiteralPath $StderrLog) {
            Write-Host '--- Recent stderr.log ---' -ForegroundColor Yellow
            Get-Content -LiteralPath $StderrLog -Tail 30 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_ }
        }
        exit 1
    }

    Write-Host "[OK] Dr. Claw host started (PID: $($proc.Id))." -ForegroundColor Green
    Write-Host "     Local URL     : http://${probeHost}:${Port}"
    Write-Host "     Health Check  : http://${probeHost}:${Port}/api/auth/status (OK)"
    Write-Host "     Bind Host     : $BindHost"
    Write-Host "     Remote Access : $RemoteAccess"
    if ($DisableT3) {
        Write-Host '     T3 Integration: DISABLED (DR_CLAW_T3_ENABLED=0)' -ForegroundColor Yellow
    } else {
        Write-Host '     T3 Integration: ENABLED (DR_CLAW_T3_ENABLED=1)'
    }
    if (-not [string]::IsNullOrWhiteSpace($AllowedOrigins)) {
        Write-Host "     Extra Origins : $($AllowedOrigins.Trim())"
    }
    Write-Host "     Stdout Log    : $StdoutLog"
    Write-Host "     Stderr Log    : $StderrLog"

    if ($TailscaleServe) {
        $tsCmd = Get-Command 'tailscale' -ErrorAction SilentlyContinue
        if ($null -eq $tsCmd) {
            Write-Warning ("TailscaleServe was requested, but 'tailscale' CLI was not found in PATH. Install/login Tailscale and run: tailscale serve --bg http://127.0.0.1:{0}" -f $Port)
        } else {
            $targetUrl = "http://127.0.0.1:${Port}"
            Write-Host "[INFO] Enabling Tailscale Serve HTTPS proxy -> $targetUrl ..."
            $serveOut = & $tsCmd.Source serve --bg $targetUrl 2>&1
            $serveExit = $LASTEXITCODE
            if ($serveExit -eq 0) {
                Write-Host '[OK] Tailscale Serve configured.' -ForegroundColor Green
                $serveOut | ForEach-Object { Write-Host "     $_" }
                $tsInfo = Get-TailscaleServeInfo
                Write-Host '     Current Tailscale Serve status:'
                $tsInfo.Output -split "`r?`n" | ForEach-Object { Write-Host "       $_" }
            } else {
                Write-Warning "tailscale serve exited with code $serveExit."
                $serveOut | ForEach-Object { Write-Host "     $_" -ForegroundColor Yellow }
            }
        }
    }
}

function Invoke-HostStop {
    $recordedPid = Get-RecordedPid
    if ($null -eq $recordedPid) {
        Write-Host '[INFO] No managed Dr. Claw host PID file found.' -ForegroundColor Yellow
    } else {
        $proc = Get-RunningNodeProcess -ProcessId $recordedPid
        if ($null -eq $proc) {
            $anyProc = Get-Process -Id $recordedPid -ErrorAction SilentlyContinue
            if ($null -ne $anyProc) {
                Write-Warning "Recorded PID $recordedPid now belongs to '$($anyProc.ProcessName)' (not 'node'). Refusing to stop unrelated process; cleaning stale PID file."
            } else {
                Write-Host "[INFO] Recorded PID $recordedPid is not running. Cleaning stale PID file." -ForegroundColor Yellow
            }
            Remove-RuntimeStateFiles
        } else {
            Write-Host "[INFO] Stopping Dr. Claw host node process (PID: $recordedPid)..."
            Stop-Process -Id $recordedPid -ErrorAction Stop
            $exited = $false
            try {
                $exited = $proc.WaitForExit(5000)
            } catch {
                $exited = ($null -eq (Get-Process -Id $recordedPid -ErrorAction SilentlyContinue))
            }
            if (-not $exited) {
                Write-Host "[WARN] Process $recordedPid did not exit within 5s; forcing termination..." -ForegroundColor Yellow
                Stop-Process -Id $recordedPid -Force -ErrorAction SilentlyContinue
                Start-Sleep -Milliseconds 500
            }
            Remove-RuntimeStateFiles
            Write-Host "[OK] Dr. Claw host stopped (PID: $recordedPid)." -ForegroundColor Green
        }
    }

    if ($TailscaleServe) {
        $tsCmd = Get-Command 'tailscale' -ErrorAction SilentlyContinue
        if ($null -eq $tsCmd) {
            Write-Warning 'TailscaleServe flag passed, but "tailscale" CLI was not found in PATH.'
        } else {
            Write-Host '[INFO] Disabling Tailscale Serve on HTTPS port 443...'
            $offOut = & $tsCmd.Source serve --https=443 off 2>&1
            $offExit = $LASTEXITCODE
            if ($offExit -eq 0) {
                Write-Host '[OK] Tailscale Serve HTTPS proxy turned off.' -ForegroundColor Green
                $offOut | ForEach-Object { Write-Host "     $_" }
            } else {
                Write-Warning "tailscale serve --https=443 off exited with code $offExit."
                $offOut | ForEach-Object { Write-Host "     $_" -ForegroundColor Yellow }
            }
        }
    } else {
        Write-Host '[TIP] If Tailscale Serve HTTPS proxy was enabled, turn it off with:'
        Write-Host '      .\scripts\dr-claw-host.ps1 -Action stop -TailscaleServe'
        Write-Host '      (or run: tailscale serve --https=443 off)'
    }
}

function Invoke-HostStatus {
    $recordedPid = Get-RecordedPid
    $meta = Get-RecordedMeta

    $effectivePort = $Port
    $effectiveHost = $BindHost
    $savedPort = Get-ObjProp -Obj $meta -Name 'port'
    $savedHost = Get-ObjProp -Obj $meta -Name 'bindHost'
    if (-not $PortWasExplicit -and $null -ne $savedPort) {
        $effectivePort = [int]$savedPort
    }
    if (-not $BindHostWasExplicit -and -not [string]::IsNullOrWhiteSpace([string]$savedHost)) {
        $effectiveHost = [string]$savedHost
    }

    Write-Host '=== Dr. Claw Host Status ===' -ForegroundColor Cyan
    Write-Host "Repo Root     : $RepoRoot"
    Write-Host "Runtime Dir   : $RuntimeDir"

    if (Test-Path -LiteralPath $DistIndex) {
        Write-Host 'Frontend Build: READY (dist/index.html present)' -ForegroundColor Green
    } else {
        Write-Host 'Frontend Build: MISSING (run "npm run build")' -ForegroundColor Yellow
    }

    if ($null -eq $recordedPid) {
        Write-Host 'Host Process  : STOPPED (no PID file)' -ForegroundColor Yellow
    } else {
        $proc = Get-RunningNodeProcess -ProcessId $recordedPid
        if ($null -ne $proc) {
            Write-Host "Host Process  : RUNNING (PID: $recordedPid, Name: $($proc.ProcessName))" -ForegroundColor Green
        } else {
            Write-Host "Host Process  : NOT RUNNING (stale PID file: $recordedPid)" -ForegroundColor Yellow
        }
    }

    if ($null -ne $meta) {
        $mHost = Get-ObjProp -Obj $meta -Name 'bindHost' -Default 'unknown'
        $mPort = Get-ObjProp -Obj $meta -Name 'port' -Default 'unknown'
        $mRemote = Get-ObjProp -Obj $meta -Name 'remoteAccess' -Default 'unknown'
        $mT3 = Get-ObjProp -Obj $meta -Name 't3Enabled' -Default 'unknown'
        $mStart = Get-ObjProp -Obj $meta -Name 'startedAt' -Default 'unknown'
        $mOrigins = [string](Get-ObjProp -Obj $meta -Name 'allowedOrigins' -Default '')
        Write-Host "Saved Config  : BindHost=$mHost, Port=$mPort, RemoteAccess=$mRemote, T3Enabled=$mT3, StartedAt=$mStart"
        if (-not [string]::IsNullOrWhiteSpace($mOrigins)) {
            Write-Host "AllowedOrigins: $mOrigins"
        }
    }

    $health = Test-AuthStatusEndpoint -CheckHost $effectiveHost -CheckPort $effectivePort -TimeoutSec 3
    if ($health.Reachable) {
        $needsSetupText = 'unknown'
        if ($null -ne $health.Data -and $null -ne $health.Data.PSObject.Properties['needsSetup']) {
            $needsSetupText = [string]$health.Data.needsSetup
        }
        Write-Host "Port Health   : REACHABLE ($($health.Url), needsSetup=$needsSetupText)" -ForegroundColor Green
    } else {
        Write-Host "Port Health   : UNREACHABLE ($($health.Url))" -ForegroundColor Yellow
    }

    $t3Info = Get-T3CliInfo
    if ($t3Info.Available) {
        Write-Host "T3 CLI        : AVAILABLE ($($t3Info.Version)) [$($t3Info.Path)]" -ForegroundColor Green
    } else {
        Write-Host "T3 CLI        : UNAVAILABLE ($($t3Info.Error))" -ForegroundColor Yellow
    }

    $tsInfo = Get-TailscaleServeInfo
    if ($tsInfo.Installed) {
        Write-Host "Tailscale CLI : INSTALLED [$($tsInfo.Path)]" -ForegroundColor Green
        Write-Host 'Tailscale Serve Status:'
        $tsInfo.Output -split "`r?`n" | ForEach-Object { Write-Host "  $_" }
    } else {
        Write-Host "Tailscale CLI : NOT INSTALLED ($($tsInfo.Output))" -ForegroundColor Yellow
    }

    try {
        $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        if ($null -ne $task) {
            Write-Host "Scheduled Task: REGISTERED ($TaskName, State=$($task.State))" -ForegroundColor Green
        } else {
            Write-Host "Scheduled Task: NOT REGISTERED ($TaskName)"
        }
    } catch {
        Write-Host "Scheduled Task: UNKNOWN ($($_.Exception.Message))" -ForegroundColor Yellow
    }

    $stdoutExists = Test-Path -LiteralPath $StdoutLog
    $stderrExists = Test-Path -LiteralPath $StderrLog
    Write-Host "Stdout Log    : $StdoutLog (Exists=$stdoutExists)"
    Write-Host "Stderr Log    : $StderrLog (Exists=$stderrExists)"
}

function Invoke-HostLogs {
    Write-Host "=== Stdout Log (last 80 lines): $StdoutLog ===" -ForegroundColor Cyan
    if (Test-Path -LiteralPath $StdoutLog) {
        Get-Content -LiteralPath $StdoutLog -Tail 80 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_ }
    } else {
        Write-Host '(stdout.log does not exist yet)' -ForegroundColor Yellow
    }

    Write-Host ''
    Write-Host "=== Stderr Log (last 80 lines): $StderrLog ===" -ForegroundColor Cyan
    if (Test-Path -LiteralPath $StderrLog) {
        Get-Content -LiteralPath $StderrLog -Tail 80 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_ }
    } else {
        Write-Host '(stderr.log does not exist yet)' -ForegroundColor Yellow
    }
}

function Invoke-InstallTask {
    if ($BindHost -match '[\s"`]') {
        Write-Error 'BindHost contains unsupported characters for scheduled task registration.'
        exit 1
    }
    if ($AllowedOrigins -match '["`]') {
        Write-Error 'AllowedOrigins must not contain double quotes or backticks.'
        exit 1
    }

    $argParts = New-Object System.Collections.Generic.List[string]
    $argParts.Add('-NoProfile')
    $argParts.Add('-NonInteractive')
    $argParts.Add('-WindowStyle')
    $argParts.Add('Hidden')
    $argParts.Add('-ExecutionPolicy')
    $argParts.Add('Bypass')
    $argParts.Add('-File')
    $argParts.Add("`"$ScriptPath`"")
    $argParts.Add('-Action')
    $argParts.Add('start')
    $argParts.Add('-Port')
    $argParts.Add([string]$Port)
    $argParts.Add('-BindHost')
    $argParts.Add($BindHost)
    $argParts.Add('-RemoteAccess')
    $argParts.Add($RemoteAccess)
    if (-not [string]::IsNullOrWhiteSpace($AllowedOrigins)) {
        $argParts.Add('-AllowedOrigins')
        $argParts.Add("`"$($AllowedOrigins.Trim())`"")
    }
    if ($TailscaleServe) {
        $argParts.Add('-TailscaleServe')
    }
    if ($DisableT3) {
        $argParts.Add('-DisableT3')
    }
    $taskArguments = ($argParts.ToArray() -join ' ')

    $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $taskAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArguments -WorkingDirectory $RepoRoot
    $taskTrigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
    $taskPrincipal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel Limited
    $taskSettings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -ExecutionTimeLimit ([TimeSpan]::FromMinutes(5))

    Register-ScheduledTask `
        -TaskName $TaskName `
        -Action $taskAction `
        -Trigger $taskTrigger `
        -Principal $taskPrincipal `
        -Settings $taskSettings `
        -Description 'Start Dr. Claw always-on research host at user logon' `
        -Force | Out-Null

    Write-Host "[OK] Registered current-user scheduled task '$TaskName' (AtLogOn, RunLevel=Limited)." -ForegroundColor Green
    Write-Host "     User    : $currentUser"
    Write-Host "     Command : powershell.exe $taskArguments"
    Write-Host "     Remove  : .\scripts\dr-claw-host.ps1 -Action uninstall-task"
}

function Invoke-UninstallTask {
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($null -eq $existing) {
        Write-Host "[INFO] Scheduled task '$TaskName' is not registered." -ForegroundColor Yellow
        return
    }

    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "[OK] Unregistered scheduled task '$TaskName'." -ForegroundColor Green
}

switch ($Action) {
    'start'          { Invoke-HostStart }
    'stop'           { Invoke-HostStop }
    'status'         { Invoke-HostStatus }
    'logs'           { Invoke-HostLogs }
    'install-task'   { Invoke-InstallTask }
    'uninstall-task' { Invoke-UninstallTask }
}
