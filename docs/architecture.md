# Foundation

The Vite client reads public configuration only. It checks Express under /api/v1. Liveness reports HTTP availability. Readiness requires a writable MongoDB replica set and a responsive Redis connection. The API and independent BullMQ worker share validated server settings and connection factories. MongoDB owns durable state. Redis holds queue state. A diagnostic job exercises the worker without touching provider APIs. Keep business modules and adapters out of the foundation until their checkpoints.
