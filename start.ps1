if (-not (Test-Path .env)) {
    function New-Secret {
        $bytes = New-Object byte[] 32
        $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($bytes)
        $rng.Dispose()
        return ([BitConverter]::ToString($bytes)).Replace("-", "").ToLower()
    }
    @(
        "DEMO_TOKEN=$(New-Secret)"
        "JWT_SECRET=$(New-Secret)"
        "ADMIN_PASSWORD=$(New-Secret)"
        "EVALUATOR_PASSWORD=$(New-Secret)"
        "ALLOW_DEMO_TOKEN=false"
    ) | Set-Content .env -Encoding ASCII
}
docker compose up --build -d
