# IncidentPilot

One-team incident investigation workbench. Sentry → GitHub evidence → Gemini → human review → GitHub issue + Slack. This repository includes a bilingual UI, a local simulation, and an isolated checkout regression fixture.

[Български](docs/README.bg.md) · [Architecture](docs/architecture.md) · [Sandbox acceptance checklist](docs/acceptance.md) · [Example checkout](example/README.md)

## Local simulation (Node 24)

```sh
npm ci
npm run check
npm test
npm run build
DEMO_MODE=1 APP_ORIGIN=http://127.0.0.1:3000 npm start
```

Open [127.0.0.1:3000](http://127.0.0.1:3000), enter the demo, choose **Sync Sentry now**, select a sample incident, and review the report before approving or rejecting. The local demo uses fixtures throughout; no provider is contacted. The synthetic sources are deliberately not clickable. The demo has its own SQLite file.

## Real integrations

1. Register a **GitHub OAuth App** for sign-in; use callback `<APP_ORIGIN>/api/auth/callback`. Put numeric GitHub user IDs in `ADMIN_GITHUB_IDS` and `MEMBER_GITHUB_IDS` (comma-separated). Login tokens are not stored.
2. Create and install a separate **GitHub App** only on your sandbox repository. Set **Contents: read**, **Issues: write** (implicitly grants read), and **Metadata: read**. Provide App ID, installation ID, PEM (literal newlines or escaped newlines), and `GH_REPO=owner/repo`. No pull request, workflow, or code write access is needed.
3. Create a sandbox **Sentry** project and a server token allowed to read issues and project events. Use that project’s regional API host as `SENTRY_BASE_URL` where applicable. Set the org slug and project slug. Sentry writes are not needed.
4. Set `GEMINI_API_KEY` and optionally a compatible JSON-output `GEMINI_MODEL`. Create a **Slack incoming webhook** for a test channel and set its URL. Treat webhook URLs as secrets.
5. Sign in as an admin. Review the data disclosure in **Integrations** and explicitly enable Gemini analysis. In production, secrets are provisioned server-side, not pasted into the UI.

Do not run a live test until the recipients, test repository, and data-processing permission are verified. See [GitHub permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app), [Sentry API](https://docs.sentry.io/api/events/list-a-projects-issues/), [Slack webhooks](https://api.slack.com/messaging/webhooks), and [Gemini pricing/data use](https://ai.google.dev/gemini-api/docs/pricing).

## Docker / Node + SQLite

Copy `.env.example` to `.env` and populate it locally; never commit it. For demo set `DEMO_MODE=1` and use the loopback origin above. For real deployments use `DEMO_MODE=0`, a dedicated HTTPS reverse proxy, and the exact externally visible origin. Restrict access to the machine and named data volume. Compose maps port 3000 to loopback and persists the DB.

```sh
docker compose up --build -d
docker compose logs -f
curl -fsS http://127.0.0.1:3000/api/health
```

## Cloudflare Workers + D1

Use an authorized Cloudflare account. `npx wrangler d1 create incidentpilot`, then replace the placeholder database ID in `wrangler.jsonc`. Put non-secret variables in `vars` there and set `APP_ORIGIN` to the final HTTPS origin. Add secrets using `npx wrangler secret put NAME` and paste values only at the protected prompt. If first-time secret setup needs an existing Worker, deploy once with sign-in disabled and configure secrets afterward. Keep `DEMO_MODE` off. Run:

```sh
npm ci
npm run build
npx wrangler d1 migrations apply incidentpilot --remote
npm run worker:deploy
```

Check `/api/health` and sign in. The public URL serves a sign-in shell; all team data is private. Cron checks every five minutes. Review [Workers](https://developers.cloudflare.com/workers/platform/pricing/) and [D1](https://developers.cloudflare.com/d1/platform/pricing/) usage in the account before enabling ongoing polling. For local D1 validation use `npx wrangler d1 migrations apply incidentpilot --local` and `npm run worker:dev` with local variables.

## Limits

Initial scope: one team, one Sentry project, one explicitly selected GitHub repository. The poll examines up to 12 recently opened unresolved issues from Sentry’s first result page, accepts those opened in the past seven days, and processes at most two pending analyses per run. It stores a representative event per Sentry issue, not an exhaustive event archive. Inspect failures if usage exceeds this scope. Reports are hypotheses; do not make automated fixes from them. The interface and guides are bilingual; live provider error strings and narrative evidence may be in English. See architecture for delivery and retry behavior.
