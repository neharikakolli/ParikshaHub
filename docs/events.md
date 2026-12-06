# ParikshaHub - Event and Queue Catalogue
## Admit Card Queue
Queue: cards
Producer: Allocation Service
Consumer: Card Worker
Payload: {id, centre, shift, revision, priority}
Older payloads may omit additional fields.
Workers check the current seat revision.
Generated PDFs are stored in SeaweedFS.
## Scoring Queue
Queue: scores
Producer: Scoring Service
Consumer: Score Worker
Legacy payload: {id, version}
A newer event decoder is implemented.
Mixed-version delivery requires further verification.
## Result Publication
ResultsPublished snapshots are stored in event history.
An indexed read model supports independent result lookup.
Snapshot recovery is supported.
## Department Notifications
Department notifications use signed payloads.
Delivery is simulated and manually triggered.
## Reliability
- Transactional outbox.
- Deterministic job identifiers.
- Outbox polling every second.
- Eight attempts with exponential backoff.
- Persistent Redis storage.
- Idempotent database writes.
- BullMQ stalled-job recovery.
- Failed-job inspection and retry endpoints.
- Priority support for photo updates.
## Verification
Mandatory scenario runner: 5/5 passed.
Earlier worker interruption experiment: 20/20 cards completed.
## Limitations
Dedicated dead-letter queues, complete domain event isolation, durable department retries and full event replay remain incomplete.
## Current event implementation limitations
Legacy and version 2 event compatibility has been tested.
Domain outbox dispatch and consumer deduplication are
implemented. Complete cross-service event orchestration,
distributed tracing and production delivery guarantees
remain incomplete.
