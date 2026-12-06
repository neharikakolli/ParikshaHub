param(
    [string]$Project = "parikshahub-new"
)
$ErrorActionPreference = "Stop"
function Run-Step {
    param(
        [string]$Name,
        [scriptblock]$Command
    )
    Write-Host "`n=== $Name ===" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Name failed"
    }
    Write-Host "$Name PASSED" -ForegroundColor Green
}
try {
    Run-Step "Unit and invariant tests" {
        docker compose -p $Project exec -T application npm test
    }
    foreach ($n in @(2,7)) {
        Run-Step "Scenario $n" {
            docker compose -p $Project exec -T application npm run scenario -- $n
        }
    }
    & "$PSScriptRoot\recovery-test.ps1" -Project $Project
    Run-Step "Advanced integration scenarios" {
        docker compose -p $Project exec -T application npx tsx src/integration-all.ts
    }
    Run-Step "Multi-shift normalization" {
        docker compose -p $Project exec -T application npx tsx src/normalization-test.ts
    }
    Run-Step "Multi-shift republication" {
        docker compose -p $Project exec -T application npx tsx src/multishift-test.ts
    }
    $json = docker compose -p $Project exec -T application npx tsx src/load-fixture.ts
    if ($LASTEXITCODE -ne 0) {
        throw "Fixture creation failed"
    }
    $demo = ($json -join "`n") | ConvertFrom-Json
    Run-Step "Result lookup during scoring outage" {
        docker compose -p $Project stop scoring scores
        if ($LASTEXITCODE -ne 0) {
            throw "Unable to stop scoring services"
        }
        docker compose -p $Project exec -T `
            -e "CANDIDATE_EMAIL=$($demo.email)" `
            -e "CANDIDATE_PASSWORD=$($demo.password)" `
            -e "RESULT_VERSION=$($demo.version)" `
            application npx tsx src/result-load.ts
    }
    Write-Host "VERIFICATION CHECKS PASSED" -ForegroundColor Green
} finally {
    docker compose -p $Project up -d cards scores scoring simulator
}
