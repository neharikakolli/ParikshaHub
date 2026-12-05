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

It also includes two background workers, an external service simulator and a React frontend.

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
| Unit tests | 3/3 passed |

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

Public deployment and demonstration video links will be added after final verification.