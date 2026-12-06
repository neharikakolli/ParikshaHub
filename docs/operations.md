# ParikshaHub - Operations Guide
## Startup
Run start.ps1 or configure .env using .env.example.
docker compose up --build -d
Database migrations and account initialization run automatically.
Frontend: http://localhost:5173
## Monitoring
docker compose ps -a
docker compose logs --tail=50
## Worker Recovery
docker compose kill cards
docker compose start cards
All 20 admit cards completed after restarting the interrupted worker in an earlier experiment.
## Worker Scaling
docker compose up -d --scale cards=2
docker compose up -d --scale scores=2
## Measured Result Lookup Load Test
Date: 6 December 2026
- Concurrent requests: 100
- Successful requests: 100
- Failed requests: 0
- HTTP 200 responses: 100
- Elapsed time: 337 ms
- P95 latency: 294 ms
- Throughput: 296.74 requests per second
The scoring worker was stopped during this test and restarted afterward. The workload used one published demo candidate.
Earlier scoring endpoint benchmark:
100 requests, 517 ms elapsed, 441 ms P95.
## Capacity Targets
- 900000 cards in 48 hours: 5.21 cards per second.
- 2 million result lookups per hour: approximately 556 per second.
- 900000 notifications in 30 minutes: 500 per second.
These are required throughput targets, not measured capacity.
At 100 SMS per second, SMS-only delivery requires at least 2.5 hours. Parallel notification channels are required.
## Recommended Alerts
- Increasing queue backlog and failed jobs.
- Payment reconciliation failures.
- Missing marks and unresolved manual reviews.
- Notification failures and increased result latency.
Production alerts are not configured.
## Security
Keep environment secrets private.
Restrict internal service access.
Use HTTPS in production.
Do not publish personal data or raw terminal transcripts.
## Cost and Deployment
Local execution requires no paid cloud infrastructure.
Production hosting and notification costs have not been validated.
Not deployed, as permitted by the updated assessment instructions.
## Latest recovery evidence
The department simulator was stopped before a synthetic publication
was created. Pending notifications and failed attempts were observed.
After restoring the simulator, all 40 department notifications
were delivered, with 40 recorded retry attempts.
This verifies recovery from a temporary department endpoint outage
in the local demonstration environment.
## Latest measured performance
- Concurrent admit card requests: 100.
- Successful requests: 100.
- Failed requests: 0.
- Elapsed time: 1029 ms.
- P95 latency: 886 ms.
- Local infrastructure hosting expenditure: zero.
- Production infrastructure cost has not been validated.

Provenance audit: docker compose -p parikshahub-new exec -T application npx tsx src/provenance-coverage.ts
