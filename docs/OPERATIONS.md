# Operations

Probe GET /api/v1/health/live for HTTP liveness and /health/ready under the same prefix for writable replica primary and Redis PONG. Readiness does not prove a worker is processing jobs. Monitor worker startup, last successful job, due-work age, failed queue counts, Redis memory, Mongo primary elections, 429s, webhook lag, email budget and payment reconciliation errors. Alert if due work stops advancing for two poll periods or if any campaign becomes UNKNOWN.

## Recovery

- On Redis loss stop new campaigns, restore connectivity, check noeviction and reconnect. Let Mongo scanners repopulate due work. Never flush shared queues. Compare per-shop reservations and deliveries before resuming. Inspect accepted message IDs, missed callbacks and retries.
- On worker failure restart the same revision and configuration. Check delayed jobs, stale claims and terminal states. Authentication email has priority over routine notices. Reconcile provider outcomes before resending mail or charging. Manual duplicate processing is unsafe.
- For maintenance stop new writes, drain active tasks and send SIGTERM. API closes HTTP before storage. Worker closes queues before storage. The shared shutdown deadline is 30 seconds. Inspect interrupted claims after forced termination.

## Backup and restore

Proposed baseline pending operator approval. Enable encrypted daily Atlas snapshots and point-in-time recovery where supported. Keep keys in separate protected storage and test access quarterly. Enable Redis persistence. Record backup time, app revision, key version and expected counts. Define approved recovery point and time targets before launch.

1. Follow [Atlas restore instructions](https://www.mongodb.com/docs/atlas/backup/cloud-backup/restore-overview/) to a compatible isolated target. Block egress to providers, webhooks and production queues. Never restore over the only good copy.
2. Compare users, memberships, consent withdrawals, event keys, plan versions, payment totals, recipient states and indexes against recorded counts. Check encrypted fixture readability with the correct key. Exercise transaction rollback. Record actual loss window and elapsed time.
3. Reapply deletions and reconcile later callbacks, payments and ambiguous sends. Use isolated Redis. Confirm readiness and queue recovery. Switch traffic only after approval and retain a rollback point. No managed restore drill has been performed.

## Retention and deletion

Proposed policy pending business approval. Minimize customer data, keep operational logs for 30 days and encrypted snapshots for 35 days unless retention requirements dictate otherwise. Restrict audit, consent and financial records to approved purposes and periods. TTL indexes cover transient records such as signup state. General retention is an operator procedure, not an automatic purge.

Authenticate a deletion requester and verify ownership. Stop pending sends, preserve suppression evidence, use the authorized customer removal path and check history, exports, queues and downstream processors. Handle legal holds and required accounting records separately. Track completion without copying personal data. Reapply deletions after restores and expire old backups under the approved policy.
