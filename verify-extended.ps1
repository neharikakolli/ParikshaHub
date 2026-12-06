param(
    [string]$Project = "parikshahub-new"
)
$ErrorActionPreference = "Stop"
function Run-Test {
    param([string]$File)
    Write-Host "`n=== $File ===" -ForegroundColor Cyan
    docker compose -p $Project exec -T application `
        npx tsx "src/$File"
    if($LASTEXITCODE -ne 0){
        throw "$File failed"
    }
    Write-Host "PASS: $File" -ForegroundColor Green
}
try {
    & "$PSScriptRoot\verify.ps1" -Project $Project
    $tests = @(
        "random-allocation-test.ts",
        "publication-event-test.ts",
        "image-provenance-test.ts",
        "image-integration-test.ts",
        "cancellation-verification.ts",
        "targeted-5-8-9.ts",
        "targeted-6.ts",
        "final-scenario-checks.ts",
        "mixed-version-test.ts",
        "notification-concurrency-test.ts",
        "final-invariants.ts",
        "remaining-invariants.ts",
        "batch8-test.ts",
        "batch9-10-test.ts"
    )
    foreach($file in $tests){
        Run-Test $file
    }
    docker compose -p $Project up -d `
        --scale cards=2 `
        --scale scores=2 `
        cards scores
    if($LASTEXITCODE -ne 0){
        throw "Worker scaling failed"
    }
    Start-Sleep -Seconds 10
    Run-Test "replica-test.ts"
    Write-Host "EXTENDED VERIFICATION PASSED" `
        -ForegroundColor Green
} finally {
    docker compose -p $Project up -d `
        --scale cards=1 `
        --scale scores=1 `
        cards scores scoring simulator `
        allocation-worker scanning-worker `
        notifications domain-events
}