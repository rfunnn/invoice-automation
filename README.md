# Istiadat Photobooth booking system

Chat with clients on WhatsApp as usual. Once the deposit is in your bank, enter the booking on one page and the app makes the invoice PDF, calendar event and group list.

| Page | Who | What |
|---|---|---|
| `/` | You | Dashboard: sales by month, balances to collect, what needs attention |
| `/admin/new` | You | Create an invoice, or hold a date until the deposit arrives |
| `/book` | Clients | Optional form. Clients check a date, then pay and upload the receipt themselves |

## Put it on the VPS

You need Docker and a subdomain, for example `book.yourdomain.com`, with an A record pointing to the VPS.

```sh
cp .env.example .env
openssl rand -hex 32     # SESSION_SECRET
openssl rand -hex 24     # POSTGRES_PASSWORD
nano .env                # fill in APP_URL, ADMIN_PASSWORD and the two values above
chmod 600 .env
mkdir -p secrets backups
docker compose up -d --build
docker compose logs -f app
```

The app listens on `127.0.0.1:3005`. If that port is taken, add `APP_PORT=3006` to `.env`. Point your web server at it:

**Caddy** (gets the HTTPS certificate by itself)

```
book.yourdomain.com {
    reverse_proxy 127.0.0.1:3005
}
```

**nginx** (then run `certbot --nginx -d book.yourdomain.com`)

```nginx
server {
    server_name book.yourdomain.com;
    client_max_body_size 10m;
    location / {
        proxy_pass http://127.0.0.1:3005;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

## First-time setup

1. Sign in at `/login`.
2. In **Settings**, add your bank details and check the next invoice number and the transport rate.
3. Bring in your existing bookings: open **Customers > Import from Google Sheet** and choose the Sales tab downloaded as CSV. You see a preview first. Or add them one by one, or the form will offer clients dates that are taken. Use **Create invoice**, open **This booking already has an invoice**, and enter its number and date so sales land in the right month.
4. If you want clients to fill in the form themselves, add `https://book.yourdomain.com/book` to your WhatsApp greeting.

## Telegram alerts (free, optional)

1. In Telegram, message `@BotFather`, send `/newbot` and copy the token to `TELEGRAM_BOT_TOKEN`.
2. Send any message to your new bot, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id` to `TELEGRAM_CHAT_ID`.
3. Run `docker compose up -d`.

You get an alert for each enquiry, receipt and released date, and a summary after 8am when something needs attention.

## Google Calendar and Sheets (free, optional)

Without this, each confirmed booking has an **Add to Google Calendar** button instead.

1. At console.cloud.google.com, create a project and enable **Google Calendar API** and **Google Sheets API**.
2. Create a **service account**, add a JSON key, and save it on the VPS as `secrets/google-service-account.json`. The app runs as user 1000, so run `chown 1000 secrets/google-service-account.json && chmod 600 secrets/google-service-account.json`.
3. In Google Calendar, share your calendar with the service account's email and allow **Make changes to events**. Copy the calendar ID from its settings.
4. Share your Google Sheet with the same email as **Editor**. Keep **General access** on **Restricted**, because the sheet holds client names and phone numbers. Each new invoice fills in the row with its number on the `Sales` tab. Formula cells are left alone, a row used by another booking is never overwritten, and later edits or balance payments in the app don't change the row.
5. Fill in the `GOOGLE_` lines in `.env` (the sheet ID is the long code in its link), then run `docker compose up -d`.

Once this is set up, **Customers > Import from Google Sheet** reads your past sales straight from the `Sales` tab, without a CSV file. Do this once before creating new invoices, so the next invoice number is right.

The app needs a numbered row for each invoice. When the numbering runs out (the sheet stops at INV-00200), extend the formulas down.

## Backups

The database and receipts are saved to `backups/` daily, named by day of the month, so you always have about the last 31 days. Copy that folder off the VPS regularly, because a backup on the same server is lost with it.

To restore day 14 (this replaces the current data):

```sh
docker compose stop app
docker compose exec -T db pg_restore -U istiadat -d istiadat --clean --if-exists < backups/db-day14.dump
docker compose run --rm --no-deps -T -u root app tar xzf - -C /app/data < backups/receipts-day14.tgz
docker compose start app
```

## Update

Copy the new files over, then run `docker compose up -d --build`. Database changes apply on start.

## Develop on your computer

```sh
npm install
npm run db:up      # PostgreSQL in Docker, port 5440
npm run dev        # http://localhost:3005, settings in .env.local
npm test
```

Booking rules are in `lib/domain.ts`, the booking steps in `lib/bookings.ts` and the invoice layout in `lib/invoice-pdf.tsx`.
