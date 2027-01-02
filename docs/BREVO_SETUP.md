# Transactional mail

Use [Brevo transactional webhooks](https://developers.brevo.com/docs/transactional-webhooks) and [local mail examples](authentication.md). Authenticate the domain, verify sender and optional reply-to, create a transactional API key and set a daily attempt budget below the account allowance. Store the key on the backend. Configure a distinct random Bearer callback secret for delivery and bounce events. Use EMAIL_PROVIDER_MODE live only with approval.

Check mock verification, reset, expiry and replay first. For an authorized test recipient compare accepted message ID to callback state. On throttling inspect quota and retry time before retrying. Never log links or forward real mail to a fixture inbox.
