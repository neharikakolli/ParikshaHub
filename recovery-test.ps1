param(
    [string]$Project = "parikshahub-new"
)
$ErrorActionPreference = "Stop"
function Test-Recovery {
    param(
        [string]$Worker,
        [int]$Scenario,
        [string]$Marker
    )
    $job = $null
    try {
        Write-Host "=== Testing $Worker recovery ===" -ForegroundColor Cyan
        docker compose -p $Project kill $Worker
        if ($LASTEXITCODE -ne 0) {
            throw "Unable to stop $Worker"
        }
        $job = Start-Job -ArgumentList $Project,$Scenario -ScriptBlock {
            param($p,$n)
            docker compose -p $p exec -T application npm run scenario -- $n
            if ($LASTEXITCODE -ne 0) {
                throw "Scenario $n failed"
            }
        }
        Start-Sleep -Seconds 15
        if ($job.State -ne "Running") {
            Receive-Job $job
            throw "Scenario ended before worker restart"
        }
        Write-Host "PASS: Scenario waiting during worker outage" -ForegroundColor Green
        docker compose -p $Project up -d $Worker
        if ($LASTEXITCODE -ne 0) {
            throw "Unable to restart $Worker"
        }
        Wait-Job $job -Timeout 240 | Out-Null
        if ($job.State -ne "Completed") {
            throw "Recovery scenario did not complete"
        }
        $output = Receive-Job $job -ErrorAction Stop
        $output | Write-Host
        if (($output -join "`n") -notmatch $Marker) {
            throw "Expected recovery confirmation missing"
        }
        Write-Host "PASS: $Worker recovery" -ForegroundColor Green
    } finally {
        docker compose -p $Project up -d $Worker
        if ($job) {
            Remove-Job $job -Force
        }
    }
}
Test-Recovery `
    -Worker "cards" `
    -Scenario 4 `
    -Marker "All 20 admit cards generated"
Test-Recovery `
    -Worker "scores" `
    -Scenario 10 `
    -Marker "Scenario 10 passed|PASS:.*revised|PASS:.*original"
Write-Host "WORKER RECOVERY CHECKS PASSED" -ForegroundColor Green
