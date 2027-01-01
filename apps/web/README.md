# ReqBug dashboard

React dashboard for creating a webhook inbox and inspecting its requests live. See the [root README](../../README.md) for setup.

| Path | Purpose |
|---|---|
| `src/inbox-client.ts` | Validated calls to the API |
| `src/live-connection.ts` | WebSocket lifecycle: tickets, heartbeats, reconnecting |
| `src/inbox-state.ts` | Merges fetched captures with live events |
| `src/signature-check.ts` | Provider detection and verification |
| `src/replay.ts` | Local `curl` and `.http` replays |
| `src/components/` | Views |
