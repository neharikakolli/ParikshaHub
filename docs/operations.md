# ParikshaHub - Operations Guide
## Startup
Configure .env using .env.example.
Run docker compose up --build -d.
Database migrations and account initialization run automatically.
## Monitoring
docker compose ps
docker compose logs --tail=50
## Worker Recovery
docker compose kill cards
docker compose start cards
Active worker interruption and recovery verified.
All 20 admit cards were generated successfully.
## Worker Scaling
docker compose up -d --scale cards=2
## Load Test Results
Concurrent requests: 100
Successful requests: 100
Failed requests: 0
Elapsed time: 517 ms
P95 latency: 441 ms
## Capacity Estimates
900000 cards in 48 hours: 5.21 cards per second.
2 million result lookups per hour: 556 per second.
900000 notifications in 30 minutes: 500 per second.
These are estimates, not measured throughput.
## Security
Keep environment secrets private.
Use HTTPS for public deployment.
Restrict access to internal services.
## Limitations
Production monitoring, deployment costs, disaster recovery
and production-scale benchmarks remain pending.
