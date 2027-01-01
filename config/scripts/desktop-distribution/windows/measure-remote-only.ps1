#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $ExecutablePath,

    [ValidateSet('All', 'Installed', 'Idle', 'Connected', 'Chats', 'Chat', 'Workspaces', 'Terminal', 'Switched', 'Disconnected')]
    [string] $Stage = 'All',

    [ValidateRange(1, 60)]
    [int] $Samples = 3,

    [ValidateRange(1, 60)]
    [int] $IntervalSeconds = 1,

    [ValidateRange(0, 300)]
    [int] $SettleSeconds = 5
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$windows = $env:OS -eq 'Windows_NT'
if ($windows -and -not [Environment]::Is64BitProcess) {
    throw 'Use 64-bit PowerShell to read the x64 client processes.'
}

$exe = Get-Item -LiteralPath $ExecutablePath
if ($exe.PSIsContainer -or -not (Test-Path -LiteralPath (Join-Path $exe.DirectoryName 'resources/app.asar') -PathType Leaf)) {
    throw 'Select the installed application executable next to resources/app.asar.'
}
$installed = (Get-ChildItem -LiteralPath $exe.DirectoryName -File -Recurse -Force |
    Measure-Object -Property Length -Sum).Sum

$steps = [ordered]@{
    Installed = 'Install Orca Remote and leave it closed'
    Idle = 'Launch Orca Remote and leave the host picker idle'
    Connected = 'Connect to host A and wait for the bot list'
    Chats = 'Open the same bot and wait for the chat list'
    Chat = 'Open the same chat and wait for its messages'
    Workspaces = 'Open Workspaces and wait for the list'
    Terminal = 'Open the same terminal and refresh its output'
    Switched = 'Switch to host B and wait for the bot list'
    Disconnected = 'Disconnect and return to the host picker'
}

function Measure-ClientProcesses {
    $processes = if ($windows) {
        [Diagnostics.Process]::GetProcessesByName($exe.BaseName)
    } else {
        # Linux zygotes can have a different process name or main module.
        [Diagnostics.Process]::GetProcesses()
    }
    foreach ($process in $processes) {
        try {
            # The ordinary desktop and other installations must not enter the sample.
            if ($windows) {
                if ($process.MainModule.FileName -ne $exe.FullName) { continue }
                $workingSet = $process.WorkingSet64
                $private = $process.PrivateMemorySize64
                $pss = $null
            } else {
                $link = [IO.FileInfo]::new("/proc/$($process.Id)/exe")
                if ($link.LinkTarget -cne $exe.FullName) { continue }
                $rollup = Get-Content -LiteralPath "/proc/$($process.Id)/smaps_rollup" -Raw
                if ($rollup -notmatch '(?m)^Rss:\s+(\d+) kB') { throw 'Missing Linux RSS' }
                $workingSet = [long]$Matches[1] * 1KB
                if ($rollup -notmatch '(?m)^Pss:\s+(\d+) kB') { throw 'Missing Linux PSS' }
                $pss = [long]$Matches[1] * 1KB
                $private = $null
            }
            [pscustomobject]@{
                Id = $process.Id
                WorkingSet = $workingSet
                PrivateBytes = $private
                Pss = $pss
            }
        } catch {
            if (-not $process.HasExited) { throw }
        } finally {
            $process.Dispose()
        }
    }
}

foreach ($name in $steps.Keys) {
    if ($Stage -eq 'All') {
        $null = Read-Host "$($steps[$name]). Press Enter when ready"
    } elseif ($Stage -ne $name) {
        continue
    }
    $diskOnly = $name -eq 'Installed'
    $count = if ($diskOnly) { 1 } else { $Samples }
    if (-not $diskOnly) { Start-Sleep -Seconds $SettleSeconds }
    for ($i = 1; $i -le $count; $i++) {
        if ($i -gt 1) { Start-Sleep -Seconds $IntervalSeconds }
        $clients = @(Measure-ClientProcesses)
        if ($diskOnly -and $clients.Count) { throw 'Quit Orca Remote before the Installed sample.' }
        if (-not $diskOnly -and -not $clients.Count) { throw "No running client for $name." }
        [pscustomobject]@{
            TimestampUtc = [DateTime]::UtcNow.ToString('o')
            Stage = $name
            Sample = $i
            InstalledBytes = [long]$installed
            ProcessCount = $clients.Count
            ProcessIds = ($clients | Sort-Object Id | ForEach-Object { $_.Id }) -join ','
            WorkingSetBytes = if ($clients.Count) { ($clients | Measure-Object WorkingSet -Sum).Sum }
            PrivateBytes = if ($windows -and $clients.Count) { ($clients | Measure-Object PrivateBytes -Sum).Sum }
            PssBytes = if (-not $windows -and $clients.Count) { ($clients | Measure-Object Pss -Sum).Sum }
        }
    }
}
