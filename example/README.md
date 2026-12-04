# Checkout regression fixture / Примерна регресия при поръчка
Use an empty GitHub sandbox repository, Sentry sandbox project and test Slack channel. Never use a real checkout or customer data. / Използвай празно тестово хранилище, тестов Sentry проект и Slack канал. Без клиентски данни.

```sh
npm ci
npm test
git init -b main
git add .
git commit -m "Baseline pickup and delivery checkout"
git apply introduce-regression.patch
git add format.mjs
git commit -m "Regression: assume every order has a delivery date"
npm test # expected: pickup fails; delivery passes
```

Push these two commits to your new, empty sandbox repository before sending an exception. Install the GitHub App on that repository only. / Качи двата commit-а в новото хранилище и инсталирай GitHub App само там.
Put `SENTRY_DSN` in an ignored file, e.g. `.env.fixture`. / Запиши `SENTRY_DSN` в игнориран файл.

```sh
DEMO_RELEASE="$(git rev-parse HEAD)" node --env-file=.env.fixture server.mjs
# Another terminal / В друг терминал:
curl -i -X POST http://127.0.0.1:3171/checkout -H 'x-fixture-delivery: 1' # 200
curl -i -X POST http://127.0.0.1:3171/checkout # expected 500; inspect eventId
```

Without a Sentry destination: `FIXTURE_LOCAL=1 npm start`. This still generates the 500 but does not contact Sentry. / Без Sentry: същата грешка 500 без заявка навън.
