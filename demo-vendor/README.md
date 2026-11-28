# DemoVendor (fictional)

A tiny, made-up "lost and found software" product, used only to show that a place
already running commercial software can join the network without switching systems.
It is **not** a real company or product, and it is not based on one.

- `GET /api/v1/items` (needs `Authorization: Bearer <DEMO_VENDOR_API_KEY>`) lists the
  place's found items in DemoVendor's own format, **including** their hidden attributes.
  It is meant for the place's own server only: it sends no CORS headers, so no web page
  can read it.
- It has no write endpoints. The Desk Kit's `mock-vendor` adapter only reads it.

Run it locally:

```bash
node demo-vendor/server.mjs --port 8090
```
