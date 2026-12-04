# Architecture / Архитектура
```mermaid
flowchart LR
  UI[React BG/EN] --> API[Hono API]
  OAuth[GitHub OAuth] --> API
  API --> SQL[(SQLite or D1)]
  CRON[Node timer or Worker cron] --> CORE[Shared task code]
  CRON --> SENTRY[Sentry read API]
  API --> CORE
  CORE --> SQL
  CORE -- Read commits --> APP[GitHub App]
  CORE -- Redacted evidence + admin consent --> AI[Gemini]
  CORE -- Explicit human approval only --> APP
  CORE -- Result & dashboard link --> SLACK[Slack webhook]
```
- **Identity:** OAuth state + PKCE, SHA-256 hashed opaque sessions, HTTPS-only host cookies on HTTPS origins, eight-hour expiry, GitHub numeric ID allowlist on each privileged request. All POSTs enforce the configured Origin. Server config never returns credential values. / Сесиите са хеширани, ролите се проверяват при всяка заявка.
- **Evidence:** full release SHA is stronger than temporal proximity. Nearby commits (previous 24h) are candidates, not proof. Model-generated URLs are never trusted; validated citations are tied to stored evidence. No GitHub data → low-confidence fallback without Gemini. / Датата сама по себе си не доказва внедряване или причинност.
- **Redaction:** only curated, capped evidence is sent. Auth headers and raw request payloads are not sampled. Known token patterns and configured secrets are redacted; arbitrary personal data may remain. / Маскирането не е гаранция. Съгласието е версионирано и може да се оттегли; не изтрива вече изпратените данни.
- **Idempotency:** SQL compare-and-set claims an approval before sending exactly one attempt. On ambiguous result the service does not silently retry. Admin reconciliation searches the latest 150 issues for the stored incident marker. If it finds no match, it does not create one. Review manually before any remediation. / При несигурен резултат системата не праща повторно.
- **Retries:** one bounded retry for transient reads and Gemini, no blind retries for GitHub issue or Slack, capped provider calls. Slack failures are visible in audit; GitHub creation is not rolled back. Poll ingests only the first page; use a larger plan and add proper cursoring before relying on high-volume ingestion.
- **Known boundaries:** one repository and Sentry project, no real-time SLA, no invite/email flow, no real integration test until credentials are connected. Timeline and reports need an operator retention policy before using production data. SQLite volume backup and D1 operator access are deployment responsibilities.
- **Decision log / Дневник:** AI-assisted draft implemented shared SQL and the UI, then checks replaced an unsafe retry proposal with claim-and-reconcile; fixture URLs are never displayed as verified live sources; the demo and live SQLite databases are separate. Tests exercise repeated submissions, rejection, missing evidence, auth, invalid provider credentials and transient responses. Live deployment has separate acceptance criteria.
