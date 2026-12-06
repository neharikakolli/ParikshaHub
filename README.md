# ParikshaHub

A distributed examination management platform designed to support candidate registration, payment simulation, examination centre allocation, admit card generation, answer sheet processing, scoring and result publication.

## Technology Stack

- Frontend: React.js and Vite
- Backend: Node.js, Express.js and TypeScript
- Database: PostgreSQL
- Migrations: Drizzle ORM
- Authentication: JWT and bcrypt
- Queue and background processing: Redis and BullMQ
- Object storage: SeaweedFS (S3-compatible)
- Containerization: Docker and Docker Compose

## Architecture

The platform consists of three core backend services:

- Application Service
- Allocation Service
- Scoring Service

It also includes an independent results service, allocation, scanning, card, scoring and notification workers, a domain event dispatcher, an external service simulator and a React frontend.

## Getting Started

### Prerequisites

- Docker Desktop
- Git

Copy `.env.example` to `.env` and replace the placeholder values with secure random secrets and passwords.

Start the platform:

```bash
docker compose up --build -d
```

Database migrations and administrator/evaluator account initialization run automatically.

Open http://localhost:5173.

## User Roles

- Candidate: Registration, application, payment, admit card download and published results.
- Administrator: Centre allocation, scoring management and result publication.
- Evaluator: Answer sheet uploading and scoring operations.

Administrator and evaluator passwords are configured through environment variables.

## Testing

Run unit tests:

```bash
docker compose exec application npm test
```

Run scenario tests:

```bash
docker compose exec application npm run scenario -- 1
docker compose exec application npm run scenario -- 2
docker compose exec application npm run scenario -- 4
docker compose exec application npm run scenario -- 7
docker compose exec application npm run scenario -- 10
```

## Verified Test Results

| Scenario | Result |
|---|---|
| Duplicate payment callbacks | Passed |
| Deterministic allocation of 900,000 candidates in memory | Passed |
| Admit card worker interruption and recovery | Passed |
| Resumable and deduplicated uploads | Passed |
| Revised answer key and rescoring | Passed |
| Unit tests | Latest test command passed (exit code 0) |

Scenario 4 was verified by detecting an active job, terminating the cards worker, restarting it and confirming completion of all 20 admit cards.

## Load Testing

```bash
docker compose exec application npm run load
```

Local authenticated scoring endpoint test results:

- Concurrent requests: 100
- Successful requests: 100
- Failed requests: 0
- Total elapsed time: 517 ms
- P95 latency: 441 ms

## Documentation

- [Solution Design](docs/solution.md)
- [Event Contracts](docs/events.md)
- [Operations Guide](docs/operations.md)
- [API Specification](docs/openapi.yaml)

## Security

Passwords are hashed using bcrypt. Protected endpoints use JWT authentication and role-based authorization. Environment secrets are excluded from version control.

## Limitations

This project is a functional prototype. Payment processing is simulated, allocation benchmarking is performed in memory, and load testing covers a limited scoring workload. Further validation and infrastructure hardening are required for production-scale examination operations.

## Deployment

Not deployed. Local execution is permitted by the updated assessment instructions. [Watch the walkthrough video (2:32)](https://drive.google.com/file/d/15De4MI7XoPSoBdtlh-7QhUR6WGzqv8aV/view?usp=sharing)

## Latest Verification - 6 December 2026
- Mandatory scenarios: 5/5 passed.
- Unit and randomized test command: exit code 0.
- API health checks: 5/5 passed.
- Independent result lookup: 100/100 successful.
- Failed requests: 0.
- Elapsed time: 337 ms.
- P95 latency: 294 ms.
- Throughput: 296.74 requests per second.
- Result lookup succeeded while the scoring worker was stopped.
See docs/solution.md for scenario coverage and limitations.
## Verification
    .\verify.ps1
See docs/solution.md for measured results and known limitations.
The application runs locally at:
    http://localhost:5173
Live deployment is not required under the updated assessment instructions.
## Verification commands
Run from the repository root using Windows PowerShell.
Start the platform:
    .\start.ps1
Run the combined verification suite:
    .\verify.ps1 -Project parikshahub-new
Run worker outage recovery independently:
    .\recovery-test.ps1 -Project parikshahub-new
Use the actual Compose project name if it differs.
The verification suite creates synthetic records and may
replace demo seat allocations. Run it only against an
isolated local demo environment.
The result load fixture creates its own temporary test
candidate and read-model record.
See docs/solution.md for measured results and limitations,
docs/operations.md for operational guidance,
docs/events.md for event contracts, and docs/openapi.yaml
for the API catalogue.
Deployment is not required under the updated assessment
instructions. The application runs locally at:
http://localhost:5173
## Final verification — 6 December 2026
- Unit tests: 14/14 passed.
- Advanced integration scenarios: 11/12 passed.
- All 15 runtime containers running.
- PostgreSQL and Redis healthy.
- Admit card load test: 100/100 successful requests.
- Total elapsed time: 1029 ms.
- P95 latency: 886 ms.
- Scenario 13 passed in the latest targeted verification. A complete combined regression rerun remains pending.
- Deployment: local Docker Compose, as permitted by the updated assessment instructions.
See docs/solution.md for limitations.


## Latest targeted verification

- Scenario 13: Passed.
- OMR image upload and card reconstruction: Passed.
- QR verification: Passed.
- Database invariant checks: 8/8 passed.
- API health checks: 5/5 passed.
- Frontend build: Passed.
