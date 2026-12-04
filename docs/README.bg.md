# IncidentPilot
Инструмент за един екип: Sentry грешки, GitHub доказателства, Gemini анализ, човешко решение за GitHub issue и Slack известие.

## Локално демо
Необходими са Node 24 и npm. Изпълни `npm ci`, `npm run check`, `npm test` и `npm run build`. След това `DEMO_MODE=1 APP_ORIGIN=http://127.0.0.1:3000 npm start`. В Windows PowerShell задай `$env:DEMO_MODE="1"` и `$env:APP_ORIGIN="http://127.0.0.1:3000"` на отделни редове преди `npm start`. Отвори адреса, избери **BG**, влез в демото и натисни **Синхронизирай Sentry**. Няма външни заявки.

## Docker
Копирай `.env.example` в `.env` и попълни настройките локално. За демото използвай горния адрес. За истинска инсталация изключи демо режима, настрой HTTPS reverse proxy и задай точния публичен `APP_ORIGIN`. Стартирай с `docker compose up --build -d`; SQLite остава в отделен volume. Провери `/api/health`.

## Cloudflare
Създай D1 чрез `npx wrangler d1 create incidentpilot`. Запиши върнатото ID в `wrangler.jsonc`. В `vars` задавай само неповерителни стойности; пази тайните чрез `npx wrangler secret put NAME`. Изпълни `npm run build`, `npx wrangler d1 migrations apply incidentpilot --remote` и `npm run worker:deploy`. Не включвай демо режим. Публичният адрес показва вход; инцидентите изискват разрешен GitHub акаунт.

## Настройки
- GitHub OAuth App: callback `<APP_ORIGIN>/api/auth/callback`. Добави числовите GitHub IDs на администраторите и членовете.
- Отделно GitHub App само за тестовото хранилище: Contents read, Issues write, Metadata read. Не давай права за промяна на код.
- Добави тестов Sentry проект с токен за четене, Gemini ключ и Slack webhook за тестов канал.
- От **Интеграции** администраторът потвърждава изпращането на контекст към Gemini. Заличаването на тайни е допълнителна защита, не гаранция. Безплатният Gemini може да използва входа за подобрение на продуктите. Не използвай реални клиентски логове за теста.
- Нови тестови грешки: виж [примерното приложение](../example/README.md) и [приемателната проверка](acceptance.md).

Обхватът е един екип, един Sentry проект и едно GitHub хранилище. Съхранява се представително събитие за всеки установен инцидент, а не всички логове. Текстът, върнат директно от Gemini или доставчиците, може да е на английски.
