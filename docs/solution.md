# ParikshaHub - Solution Design
## Objective
A reliable examination management platform for registration, payments, allocation, admit cards, scoring and result publication.
## Architecture
React Vite frontend communicates with Application, Allocation, Scoring and independent Results services through an API proxy.
Allocation Service -> Redis BullMQ -> Card Worker -> SeaweedFS
Scoring Service -> Redis BullMQ -> Score Worker -> PostgreSQL
Results Service -> Indexed PostgreSQL Read Model
Application Service -> Payment Simulator
## Technology Decisions
- React and Vite for frontend development.
- Node.js, Express and TypeScript for backend services.
- PostgreSQL and Drizzle for persistent data and migrations.
- Redis and BullMQ for persistent queues and worker recovery.
- SeaweedFS for S3-compatible object storage.
- JWT authentication and bcrypt password hashing.
- Transactional outbox and idempotent processing.
- Independent result lookup service.
## Assumptions
- Payment and notification providers are simulated.
- Answer sheets are represented as structured JSON.
- Zero-variance normalization uses the overall mean.
- Local execution is permitted by the updated assessment instructions.
## Scenario Coverage
| Scenario | Feature | Status |
|---|---|---|
| 1 | Payment callbacks | Runner passed |
| 2 | Deterministic allocation | Runner passed |
| 3 | Centre cancellation | Implemented, unverified |
| 4 | Card worker recovery | Passed |
| 5 | Photo update | Implemented, unverified |
| 6 | Concurrent card downloads | Not load tested |
| 7 | Resumable uploads | Runner passed |
| 8 | Manual review | Partial |
| 9 | Objections and refunds | Partial |
| 10 | Revised answer key | Runner passed |
| 11 | Scoring worker recovery | Not verified |
| 12 | Scheduled result publication | Partial |
| 13 | Notification fallback | Implemented, unverified |
| 14 | Department notifications | Partial |
| 15 | Attendance synchronization | Partial |
| 16 | Corrupt sheet handling | Partial |
| 17 | Event version compatibility | Partial |
| 18 | Merit list recovery | Snapshot recovery implemented |
## Verified Test Results
- Mandatory scenario runner: 5/5 passed.
- Unit and randomized test command: exit code 0.
- API health checks: 5/5 passed.
- Earlier allocation benchmark: 900000 candidates in memory in 2596 ms.
- Earlier card worker interruption: all 20 cards completed after restart.
- Result lookup: 100 successful requests and zero failures.
- Elapsed time: 337 ms.
- P95 latency: 294 ms.
- Throughput: 296.74 requests per second.
- Result lookup remained available while the scoring worker was stopped.
## Limitations
- Scaled-down local prototype.
- Shared PostgreSQL instance and some cross-schema dependencies.
- Greedy allocation is not globally optimal.
- Payment and scanning integrations are simulated.
- Objection payment atomicity requires improvement.
- Attendance conflicts block publication but do not fully prevent scoring.
- Notification retries and advanced scenarios require further verification.
- Full event replay and production-scale performance are not verified.
- Fresh-clone startup verification is pending.
## AI Assistance
AI assistance was used for implementation, debugging, test generation and documentation. Docker builds, automated tests, scenario runners and browser checks were used for verification.
## Latest verified assessment results
- Unit and invariant tests: 14/14 passed.
- Integration checks: 12/12 passed across two runs.
- Allocation benchmark: 900,000 in-memory candidates.
- Admit card downloads: 100 successful, zero failures.
- Admit card download p95: 903 ms.
- Result lookups: 100 successful, zero failures.
- Result lookup p95: 294 ms.
- Result lookup throughput: approximately 297 requests/sec.
- Scoring worker interruption and recovery verified.
- Department outage recovery: 40/40 delivered after 40 recorded retry attempts.
- Legacy and version 2 score-event compatibility verified.
- Merit snapshot and result index reconstruction verified.
These are scaled-down local measurements, not production capacity claims.
### Known limitations
- Services share a PostgreSQL instance and some cross-schema access.
- Several scenarios have partial rather than exhaustive verification.
- External payment, scanning and notification providers are simulated.
- Full production-scale throughput has not been established.
- Complete distributed tracing and service-owned database isolation remain future improvements.
- Department recovery was verified using a synthetic publication.
- Integration tests should run against isolated demo data.
### Automated verification
Run the consolidated PowerShell verification script:
    .\verify.ps1
The script combines existing unit, scenario, integration and load checks.
Some worker outage tests require separate fault-injection procedures.
### Deployment
The employer's updated instructions waive live deployment.
The application is demonstrated using the local Docker Compose environment.
## Final verification evidence - 6 December 2026
The following results were observed on the local Docker environment.
| Verification | Observed result |
|---|---|
| Unit and invariant tests | 14/14 passed |
| Advanced integration scenarios | 12/12 across initial run and corrected retest |
| Allocation algorithm | 900,000 synthetic candidates in 2,596 ms, in memory |
| Admit card downloads | 100/100 successful, p95 903 ms |
| Card worker recovery | 20/20 cards generated after restart |
| Scoring worker recovery | Original and revised marks preserved |
| Candidate notification | 23/23 delivered |
| Automatic WhatsApp fallback | Deterministic SMS failure recovered |
| Department recovery | 40/40 delivered after simulator recovery |
| Multi-shift republication | 29 candidates, two shifts |
| Publication revisions | Numbered audit chain verified |
| Candidate revision explanation | Previous and revised marks verified |
| Result lookup during scoring outage | 100/100 successful |
| Latest independent result load | 569 ms elapsed, p95 477 ms |
| Latest result throughput | 175.75 requests per second |
| Unauthenticated result access | Blocked |
| Candidate access to admin event history | Blocked |
### Remaining limitations
- Worker recovery tests exercise queued work during outages,
  not interruption halfway through an individual operation.
- PostgreSQL is shared with logical schema separation;
  complete independent database ownership is not implemented.
- Scanning uses synthetic answer data rather than physical
  image recognition.
- Load tests are scaled-down local measurements and do not
  establish production-scale capacity.
- The allocation benchmark measures the in-memory algorithm,
  not full database and network processing.
- The result availability fixture directly populates the
  read model. Publication is tested separately.
- Notification fallback was verified with a deterministic
  synthetic failure, not a full-scale notification campaign.
- Publication revisions use a global demo examination chain.
- Full event replay, distributed tracing, backpressure,
  exhaustive fault injection and all privacy invariants
  are not fully implemented or verified.
- The combined verification runner requires fresh-clone
  validation.
### AI assistance
AI assistance was used for implementation suggestions,
debugging, test scripts and documentation. Verification was
performed by executing the application and tests locally.
Reported measurements are observed outputs, not estimates.
## Final assessment status
| Scenario | Latest verification |
|---|---|
| 1 - Delayed payment | PASS |
| 2 - Allocation | Previously passed |
| 3 - Centre cancellation | PASS |
| 4 - Card worker recovery | Previously passed |
| 5 - Photo update | PASS |
| 6 - Concurrent downloads | PASS |
| 7 - Resumable uploads | Previously passed |
| 8 - Manual review | PASS |
| 9 - Objections and refunds | PASS |
| 10 - Revised answer key | Previously passed |
| 11 - Scoring worker recovery | Previously passed |
| 12 - Scheduled results | PASS |
| 13 - Notification fallback | FAIL in latest integration |
| 14 - Normalization correction | Previously passed |
| 15 - Attendance ordering | PASS |
| 16 - Corrupt sheet isolation | PASS |
| 17 - Event compatibility | PASS |
| 18 - Merit reconstruction | PASS |
## Known limitations
- Verification was performed at reduced scale.
- Scenario 13 requires further debugging.
- Database isolation is partial.
- Full end-to-end distributed tracing is incomplete.
- Synthetic answer images are not production OCR.
- Fresh-clone verification remains pending.
- Historical passing tests were conducted across multiple runs.
- Complete production-scale guarantees are not claimed.
## AI assistance
AI was used for implementation assistance, debugging,
test generation and documentation. Outputs were checked
using local execution, database queries, Docker logs,
unit tests and integration tests. Remaining failures
are disclosed rather than marked as passing.

Final runtime verification: All five API health checks passed. Provenance audit measured 908 traces, with zero missing key or normalization versions. Only one trace has original image provenance; 907 legacy traces lack images. Full database isolation and event orchestration remain incomplete.
