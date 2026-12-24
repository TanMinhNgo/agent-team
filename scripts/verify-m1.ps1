param([switch]$SkipSpike)

$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $results = [ordered]@{ started = [DateTime]::UtcNow.ToString('o'); steps = [ordered]@{} }
    New-Item -ItemType Directory -Path 'logs' -Force | Out-Null
    function Save-MilestoneResults {
        $results | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 'logs/verify-m1.json'
    }

    function Invoke-MilestoneCheck([string]$Executable, [string[]]$Arguments) {
        Write-Host "Running $Executable $Arguments"
        & $Executable @Arguments
        $exitCode = $LASTEXITCODE
        $results.steps["$Executable $Arguments"] = $exitCode
        Save-MilestoneResults
        if ($exitCode -ne 0) { throw "$Executable $Arguments failed ($exitCode)" }
    }

    Invoke-MilestoneCheck npm.cmd @('install')
    Invoke-MilestoneCheck npm.cmd @('run', 'infra:up')
    Invoke-MilestoneCheck npm.cmd @('run', 'db:migrate')
    Invoke-MilestoneCheck node.exe @('--env-file=.env', 'scripts/verify-m1-db.mjs')
    Invoke-MilestoneCheck npm.cmd @('test')
    Invoke-MilestoneCheck npm.cmd @('run', 'typecheck')
    Invoke-MilestoneCheck npm.cmd @('run', 'build')
    if (!$SkipSpike) {
        & npm.cmd run spike
        $spikeExit = $LASTEXITCODE
        $results.steps['npm.cmd run spike'] = $spikeExit
        Save-MilestoneResults
        # Verify the checked-in sanitized captures independently of the latest spike.
        Invoke-MilestoneCheck npm.cmd @('test', '--', 'packages/adapters')
        if ($spikeExit -ne 0) {
            $captureDir = if ($env:SPIKE_FIXTURES_DIR) { $env:SPIKE_FIXTURES_DIR } else { 'logs/spike-fixtures' }
            throw "CLI spike failed ($spikeExit). Inspect captures in $captureDir."
        }
    } else {
        Write-Warning 'Skipped the CLI spike. Verification is incomplete.'
    }
} finally {
    Pop-Location
}
