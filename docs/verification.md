# Verification / Проверка
- TypeScript check and Vite production build: passed.
- Ten automated API/workflow tests on real local SQLite with fixture providers: passed. Includes competing approvals, repeat ingestion, rejection, missing commits, ambiguous delivery, revocation of AI consent, role checks, invalid upstream authentication and bounded transient retry, forged OAuth state, and demo/live database isolation.
- Wrangler dry-run and local D1 migration: passed. Compiled Worker + local D1: fixture ingestion and repeated approval passed.
- Browser simulation: Bulgarian language, local demo sign-in, two ingested incidents, selected report with citations, confirmation dialog, final approved status.
- Example app baseline passes its two unit tests. Applying the regression patch makes pickup fail with a TypeError while delivery still passes.
- **Not tested**: real Sentry, GitHub OAuth/App, Gemini, Slack, public Cloudflare deployment, and Docker image runtime. Docker and authenticated GitHub/Cloudflare access were not available in the verification environment. GitHub CI recipe is included, not executed.
- Demo video is a labeled reconstruction of the simulated flow, not a screencast of a live provider run.

Recheck the Worker locally after building:
```sh
npx wrangler deploy --dry-run --outdir /tmp/incidentpilot-worker
node scripts/check-worker.mjs /tmp/incidentpilot-worker/worker.js
bash scripts/check-fixture.sh
```
