# Release gates

Keep public traffic closed until the release owner records evidence.

- [ ] Approve hosting budget, provisioning and release revision separately. Select patched Node runtime and review audit output.
- [ ] Pass [tests](TESTING.md) from a clean checkout, including CI, isolated data and the load simulation. Review unresolved risks.
- [ ] Verify private storage access, expected indexes, backups, isolated restore timing and retention policy.
- [ ] Ensure separate storage, secrets and queues per environment. Remove bootstrap credentials and check repository history for secrets before publishing.
- [ ] Configure sibling HTTPS domains, trusted proxy, rate limiting, exact origins, CSP and Strict refresh cookie. Verify headers and mobile journeys.
- [ ] Approve provider onboarding and signed callbacks. Check sender, unsubscribe handling, pricing, subscription entitlements and failure recovery using approved sandbox accounts.
- [ ] Obtain explicit authorization before live payments, consent replies, template submission or campaigns. Recheck budgets and eligible recipients. Never use customer lists for tests.
- [ ] Stage rollback, worker replacement, reconnect and callback replay. Confirm no lost suppressions, duplicate charges or ambiguous sends.
- [ ] Assign on-call ownership, alerts, incident escalation and final release approval. Record health and reconciliation after cutover.
