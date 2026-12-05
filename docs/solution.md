# ParikshaHub - Solution Design
## Architecture
React frontend with an API proxy, three Express backend services,
PostgreSQL, Redis, BullMQ and SeaweedFS object storage.
## Design Decisions
- JWT authentication and bcrypt password hashing.
- Role-based authorization.
- Drizzle database migrations.
- Transactional outbox and persistent queues.
- Deterministic candidate allocation.
- Recoverable admit card generation.
- Resumable uploads and duplicate detection.
- Versioned scoring and published results.
## Verified Tests
- Scenario 1: Passed.
- Scenario 2: 900000 candidates allocated in memory in 2596 ms.
- Scenario 4: Worker interruption and recovery passed.
- Scenario 7: Passed.
- Scenario 10: Passed.
- Unit tests: 3 out of 3 passed.
## Limitations
Payment processing is simulated.
Allocation uses a greedy algorithm.
Complete shift and scribe management is not implemented.
Answer sheets use JSON rather than scanned images.
QR verification and card invalidation are not implemented.
Normalization is simplified.
Production-scale performance is not verified.
Other scenarios are not fully implemented.
AI assistance was used during implementation.
