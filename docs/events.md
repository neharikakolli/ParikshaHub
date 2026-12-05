# ParikshaHub - Event and Queue Catalogue
## Admit Card Queue
Queue: cards
Producer: Allocation Service
Consumer: Admit Card Worker
Payload: {id, centre}
Generated PDFs are stored in SeaweedFS.
## Scoring Queue
Queue: scores
Producer: Scoring Service
Consumer: Scoring Worker
Payload: {id, version}
## Reliability
- Transactional outbox.
- Deterministic SHA256 job identifiers.
- Outbox polling every second.
- Eight job attempts with exponential backoff.
- Persistent Redis storage.
- Idempotent database writes.
- BullMQ stalled-job recovery.
## Verification
Worker interruption and recovery successfully tested.
All 20 admit cards generated after worker restart.
## Limitations
Dedicated dead-letter queues, event schema versioning
and complete cross-service domain events are not implemented.
