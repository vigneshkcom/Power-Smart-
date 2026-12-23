# PowerSmart â€” QLD Smoke Alarms

Static site deployed on Vercel (production branch: `main`).

## Live links

| Purpose | URL | Source file |
|---|---|---|
| **Customer landing page** (public, for ads/marketing) | `https://smokealarms.powersmartco.com.au/` | `index.html` |
| **Staff quote tool** (internal â€” build & send quotes) | `https://smokealarms.powersmartco.com.au/tools` | `tools/index.html` |
| **SMS portal** (internal) | `https://smokealarms.powersmartco.com.au/sms` | `sms/index.html` |

The Vercel-provided domain (`https://power-smart-two.vercel.app/`) still works and serves
the same content â€” `smokealarms.powersmartco.com.au` is a custom domain attached to the
same project.

Old links still work via redirects in `vercel.json`:
`/sales-portal.html` â†’ `/tools`, `/qld-smoke-alarms.html` â†’ `/`.

## Structure

```
index.html            Customer landing page â€” info + lead-capture form (no self-quoting)
accept.html           Quote acceptance page (/accept) â†’ Stripe
tools/index.html      Staff sales portal â€” quote builder, SMS/email/PDF
tools/pipeline.html   Staff sales pipeline (/tools/pipeline) â€” GHL-style kanban
tools/schedule.html   Fieldworker job schedule (/tools/schedule) â€” assign jobs to electricians
tech.html             Electrician phone app (/tech) â€” jobs, alarms installed, invoice, card payment
api/_quote.js         Shared pricing + quote-email rendering (not a route)
api/_supabase.js      Server-side Supabase REST helper (not a route)
api/_senders.js       Sender identities (Customer Service/Sam/Sunny) + signature (not a route)
api/_maillog.js       Logs every outbound email to Supabase sent_emails (not a route)
api/send-quote.js     POST /api/send-quote  - emails a customer their quotation
api/send-email.js     POST /api/send-email  â€” free-form branded email (composer)
api/accept-quote.js   POST /api/accept-quote - notifies staff a quote was accepted
api/lead.js           POST /api/lead         â€” emails staff a new website lead
api/pipeline.js       GET/POST /api/pipeline â€” kanban board CRUD (needs portal key)
api/_jobs.js          Job schedule + electricians CRUD, served via /api/pipeline?resource=jobs
api/_dropbox.js       Dropbox job photo storage (folders, upload, thumbnails, links)
api/_tech.js          Electrician app API (code sign-in), served via /api/pipeline?resource=tech
api/sms.js            GET/POST /api/sms â€” two-way SMS portal API
sms/index.html        Staff SMS inbox and composer (cyan PowerSmart interface)
supabase/sms.sql      Run once â€” SMS message storage table and indexes
supabase/schema.sql   Run once in Supabase SQL Editor â€” leads + comments tables
supabase/emails.sql   Run once â€” sent_emails log table
supabase/job-payments.sql  Run once - jobs.payments list (every payment received on a job, shown in the job window's Payments box)
supabase/billing-address.sql  Run once - billing address columns on leads (invoice Bill to; empty = same as installation address)
supabase/jobs.sql     Run once â€” electricians + jobs tables for the job schedule
supabase/tech-app.sql Run once (after jobs.sql) â€” unique electrician codes, alarms installed/type, invoice + payment columns
supabase/pipeline-quote-accepted-and-numbering.sql  Run once - quote accepted stage + quote numbers from 7000
vercel.json           Clean URLs + redirects (preserves old links)
assets/logo/          PowerSmart logo files (upload via GitHub web UI)
assets/email/         Product photos used on the site and in quote emails
archive/              Retired / other-brand files, kept for reference
```

See `assets/README.md` for how to upload media and get its public URL.

## Lead & quote flow

1. **Landing page** collects name / phone / email / postcode and POSTs to
   `/api/lead`, which emails the lead to the team so they can **call and quote
   over the phone**. No self-service pricing or payment on the landing page.
2. **Staff** build the quote in `/tools` and hit *Email Quote to Customer* â†’
   `/api/send-quote` sends a branded quotation (ref, GST, valid-until, product
   photos) with an **Accept this quote** button.
3. The button opens `/accept?...`; the customer reviews and clicks **Accept &
   pay**, which calls `/api/accept-quote` (emails the team that they accepted)
   and forwards them to the **Stripe** booking-fee payment.

## Smoke alarm pricing

$85 per alarm plus a $50 electrician call-out fee. Leads that came in up to midnight
23 December 2026 (Brisbane) keep $79 per alarm (`api/_callout-fee.js`), and quotes
already sent keep the price in their saved accept link.

## Sending quotes via Resend

The tools portal's **Email Quote to Customer** button POSTs quantities to
`api/send-quote.js`, which computes pricing server-side, renders a branded
HTML quote email (logo + product photos hosted in `assets/`) and sends it
through [Resend](https://resend.com) from `support@powersmartco.com.au`.

Environment variables (Vercel â†’ Settings â†’ Environment Variables):

| Name | Required | Purpose |
|---|---|---|
| `RESEND_API_KEY` | yes | Resend API key (used by all email routes) |
| `SUPABASE_URL` | for pipeline | Supabase project URL (Settings â†’ API) |
| `SUPABASE_SERVICE_ROLE_KEY` | for pipeline | Supabase **service_role** key â€” server-side only, never in HTML |
| `NOTIFY_EMAIL` | no | Where leads / acceptances / quote copies go, default `support@powersmartco.com.au` |
| `RESEND_FROM_EMAIL` | no | Override sender, default `PowerSmart <support@powersmartco.com.au>` |
| `RESEND_REPLY_TO` | no | Override reply-to, default `support@powersmartco.com.au` |
| `SMS_ENABLED` | to resume SMS | **SMS is paused unless this is `true`.** Everything goes by email while it is off. After the new SIM/gateway is set up, update the `SMSGATE_*` variables and set this to `true`. |
| `SMSGATE_USERNAME` | for SMS | SMS Gate Cloud Server username from the gateway phone |
| `SMSGATE_PASSWORD` | for SMS | SMS Gate Cloud Server password from the gateway phone |
| `SMSGATE_DEVICE_ID` | for SMS | SMS Gate device ID from the gateway phone |

## Sales pipeline (/tools/pipeline)

GHL-style kanban backed by Supabase. Stages: New Lead, Quote Accepted,
Follow-Up, Quote Sent, Won/Installed, Not Reachable, Out of Area.

- Website enquiries land in **New Lead** automatically (`/api/lead` inserts them).
- Sending a quote from /tools moves (or creates) the lead in **Quote Sent**
  with the quote ref + total, and logs a comment.
- A customer accepting their quote moves the lead directly to Quote Accepted and logs a comment.
- Before sending the next quote, run `supabase/pipeline-quote-accepted-and-numbering.sql` once to create the Quote Accepted database stage and quote numbers beginning at 7000.
- Drag cards between stages, click a card for details + comments, add leads
  manually, search by name/phone/postcode.
- Access requires the portal passcode `2026`, hardcoded in `api/pipeline.js`
  and `api/send-email.js` (asked once per device).
- Data lives in Supabase with RLS enabled and **no** anon policies â€” only the
  serverless functions (service_role key) can touch it.

Setup: run `supabase/schema.sql` in the Supabase SQL Editor, then add the
two Supabase env vars in Vercel and redeploy. The portal passcode needs no
env var â€” it lives in the code.

## Job schedule (/tools/schedule)

Dispatch board for assigning smoke alarm jobs to electricians (phase 1 of field
service management). Same portal passcode and Sam/Sunny picker as the pipeline.

- **Day view**: one row per electrician on an hourly timeline (07:00â€“24:00), job
  blocks coloured by status (scheduled, en route, on site, completed, cancelled)
  and a red line at the current time.
- **3 Days / Week**: one column per day with readable job cards.
- **Book**: click an empty slot (pre-fills electrician + time) or *New job*. Pick a
  lead from the sales pipeline to fill in the customer and address automatically.
  The pipeline's lead card has a **Schedule job** button that does the same.
- **Reschedule**: drag a job to another electrician/time/day. Jobs without an
  electrician sit in the **waiting list**; drag them onto a row to assign.
- **Job card**: customer, address, alarms, notes, status, *Navigate* (Google Maps)
  and *Call customer*. The yellow route button opens that electrician's stops
  for the visible range in Google Maps.
- **Pipeline sync**: creating, rescheduling or changing status logs a note on the
  linked lead; marking a job **Completed** moves the lead to **Won/Installed**.
- **Electricians**: add, edit and deactivate fieldworkers from the *Electricians* button.
- **Report**: completed jobs for This week / Last week / This month / Last month or any
  dates, optionally one electrician. Per-electrician totals (jobs, battery and hardwired
  alarms, controllers, inspections, invoiced, paid by card, to collect) â€” use it to pay
  electricians â€” plus every job. *Download Excel* gives a two-sheet workbook. Jobs count
  by completion date (weeks run Mondayâ€“Sunday).

Setup: run `supabase/jobs.sql` once in the Supabase SQL Editor (after `schema.sql`).

## Electrician app (/tech)

Phone web app for electricians on site â€” `portal.powersmartco.com.au/tech`.

- **Sign in**: the electrician types their code (e.g. 1011) from
  /tools/schedule â†’ *Electricians*; codes are unique. Each electrician only sees
  their own jobs. Use hard-to-guess codes â€” anyone with a code can open that
  electrician's jobs.
- **My jobs**: today's schedule, â€¹ â€º to change day, and a **Calendar** button (month
  view with job counts per day). An empty day shows the next booked job.
  *Navigate*, *Call*, *On my way* / *Arrived on site* update the board and the lead.
- **Alarms installed**: separate counts for **battery** and **hardwired** alarms (a job
  can be a mix); each is its own invoice line. The quoted count is shown as a guide.
- **Invoice**: the electrician can also add remote controllers, an inspection or an
  "other" item. Prices come
  from `api/_quote.js` on the server. Advance payments other than the booking fee
  (e.g. a prepaid inspection) are deducted.
- **Controller photos**: adding remote controllers to the invoice creates one
  photo slot per controller. Take or retake each photo, then Synchronise. Photos
  wait on the phone with the alarm photos when offline and upload into the job's
  Dropbox `Controllers` folder. Photos must be saved before invoice approval,
  card payment or completion. Their references stay on the controller invoice
  line and do not change alarm counts, prices or stock quantities.
- **Approval + payment**: the customer approves the invoice on the phone, then
  *Take card payment* opens Revolut's card-only popup for Revolut jobs, with no
  wallet buttons, card saving or promotional banners. Saved billing addresses
  (or the installation address when billing is the same) are supplied to Revolut
  so its popup hides the repeated postcode input. Records with incomplete
  addresses still use Revolut's address collection. Existing Stripe jobs keep
  their Stripe Checkout flow. The popup collects card and billing details directly
  in Revolut's iframe. The app verifies the payment on the server before showing
  it as paid; provider webhooks also reconcile it (`metadata.job_id`). Reopening
  an unpaid card form reuses its pending order. *Customer pays later* completes the job with the balance
  flagged for the office.
- **Complete**: job â†’ Completed, lead â†’ Won, and a note with the alarms installed,
  invoice and payment is added to the lead. The office sees the electrician's
  report on the job card in /tools/schedule.
- **Edit job**: a completed job can be reopened from the app to correct it and be
  completed again (logged on the lead). A card-paid invoice stays locked.

Setup: run `supabase/tech-app.sql` once, then give each electrician their code.

### Job flow (smoke alarms, payment details, sign off)

Run `supabase/tech-job-flow.sql` once (after `tech-app.sql`). In `/tech` a job is now four steps:

0. **Works offline**: nothing is sent while the electrician works. Alarms, photos, notes, approval, payment answers and signature are stored on the phone (localStorage + IndexedDB for photos) and survive closing the app. The **Synchronize** button uploads the queued photos and saves the job in one go; *Complete job* stays disabled until the job is synchronized. Opening a job or the day list with no signal shows the last saved copy.
1. **Smoke alarms**: tap *Add smoke alarm* for each one (location, battery/hardwired chosen from a blank dropdown, photo). The invoice starts empty and its alarm lines follow these records; the quote's booked counts show only as a guide. *Delete* removes an alarm.
2. **Invoice** and customer approval.
3. **Payment details**: after *Approve invoice*, choose **Credit card** or **Cash**. **Credit card**: take the Stripe card payment. **Bank transfer**: the bank details and job reference are shown; completing the job emails a pending invoice (bank details + Pay by card link) and the compliance certificate is held until the payment arrives (Stripe webhook, or the office taps *Mark paid in full*). **Cash**: *Has the customer paid in full?* **Yes**: a photo of the receipt is required (stored in the job's Dropbox `Receipts` folder). **No**: enter the amount of cash collected (0 if none); it is taken off the invoice (recorded as money paid earlier, with the receipt photo required when above 0) and the balance goes on a pending invoice. Card or full cash releases the paid tax invoice and the compliance certificate. A pending invoice is emailed with a *Pay by card* button, the bank transfer details (`BANK` in `api/_job-invoice.js`, reference = job number) and a link to the online invoice (`/invoice?token=<job id>`, `api/_invoice-page.js`). A card payment through that link is recorded by the Stripe webhook and releases the certificate. For a bank transfer, the office checks the bank, then taps *Mark paid in full* in the /tools/schedule job window, which releases it. Invoices are emailed/viewed online, not PDFs; only the certificate is a PDF.
4. **Work sign off**: electrician name and signature, then *Complete job*. The customer is emailed a paid tax invoice, or an invoice showing the amount owing (`api/_job-invoice.js`). The **compliance certificate** (2-page A4 PDF, `api/_certificate.js`, design pre-rendered to `api/_cert-assets/template.pdf` by `scripts/build-certificate-template.js`; only the customer's details are drawn on with pdf-lib) is emailed to the customer only once the job is completed **and paid in full**: at sign-off if paid on site or nothing is owing, when a card payment arrives later, or when the office taps *Mark paid in full* on a completed pay-later job in the /tools/schedule job window. *Send/Resend certificate* is there for retries. It shows the electrician's name, **licence number** (set per electrician in Schedule > Electricians) and signature (drawn white on the dark footer). Run `supabase/certificate.sql` once. No browser is needed at runtime (about half a second). To change the design, edit `scripts/certificate/page1.html` / `page2.html`, run `CHROME_PATH=... node scripts/build-certificate-template.js` and commit the regenerated files.

### Job photos (Dropbox)

Electricians add photos in `/tech` (Before / After / Alarms / Other). They are shrunk on the
phone (about 1600px, ~0.5 MB) and stored in Dropbox as
`/PowerSmart Jobs/J1013 - Customer - Address/<Category>/...jpg` (inside the app folder, so the
real path is `Apps/<app name>/PowerSmart Jobs/...`). A job's folder is found again by its
`J<number> - ` prefix, so edits to the customer name or address don't split photos.

- **Gallery**: the *Job photos* section in the /tools/schedule job window, and the *Job photos*
  button on Scheduled/Won leads in the pipeline. Photos are private: the API returns
  thumbnails and 4-hour links, only to people with the portal key (or an electrician's own job).
- **Setup**: create a Dropbox app (Scoped access, App folder, permissions `files.metadata.read`,
  `files.metadata.write`, `files.content.read`, `files.content.write`), run
  `node scripts/dropbox-refresh-token.js <APP_KEY> <APP_SECRET>`, then add
  `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET` and `DROPBOX_REFRESH_TOKEN` in Vercel and redeploy.
  Without them the photo sections say storage isn't set up and everything else works.
- **Free plan**: 2 GB (a few thousand shrunk photos). Upgrade to Plus when it fills.

## Senders, composer & email log

- **Agent**: opening `/tools` asks who's using it â€” **Sam** or **Sunny**
  (remembered per device). This tags quotes, composed emails and pipeline notes.
- **Send as**: every quote/email has a *Send as* picker â€” **Customer Service**,
  **Sam**, or **Sunny**. It sets the From display name (e.g. "Sam â€”
  PowerSmart", address stays `support@`) and the signature. Defaults to the
  logged-in agent.
- **Compose Email**: the *Compose Email* button on `/tools` opens a box (To,
  Subject, Message, Send as). The message is wrapped in the branded template
  with the sender's signature and sent via `/api/send-email`.
- **Email log**: every email sent to a customer (quotes + composed) is recorded
  in the Supabase `sent_emails` table. Run `supabase/emails.sql` once to create it.

Optional env var `RESEND_FROM_ADDRESS` overrides the bare send address
(default `support@powersmartco.com.au`); the display name comes from the
selected sender.

Sending only works once `powersmartco.com.au` is **verified** in Resend â†’
Domains (SPF/DKIM DNS records added at the DNS provider). If sending fails,
the portal falls back to opening a plain mail draft.

## Local preview

Any static file server works, e.g.:

```bash
npx serve .      # then open http://localhost:3000
```


## Automatic quote reminders

**Currently paused** by `AUTOMATIC_PAUSED` in `api/_quote-reminders.js`. Set it to `false` and deploy to resume;
overdue follow-ups then send on the next scheduled runs, one customer per run.

Apply `supabase/quote-reminders.sql` and then `supabase/quote-reminder-scheduler.sql`.
The worker starts paused. After deploying and checking `/api/pipeline?resource=reminders`,
activate it with `update public.quote_reminder_worker set active=true where id=true`.
The worker secret is generated in Supabase and never exposed to the browser.
The scheduler invokes the existing pipeline function every ten minutes during Queensland
sending hours; the worker additionally restricts sends to weekdays, 9am–5pm.

Only successfully issued, current, unpaid Quote Sent quotes qualify. Both a valid Australian
mobile and the original quote email address are required. Each quote has at most three rounds
at three-day intervals. Each round records SMS and email separately in `quote_reminder_runs`.
Provider acceptance is shown as Submitted, not delivered. A crashed or uncertain submission
pauses the customer for review, with no automatic retry. Check provider records before
resolving an uncertain channel status; do not reset counters to resend it.

Customer cards expose On/Paused, the next due date, counts and full message history.
Pauses survive new quotes; a new quote resets the three-round count. SMS replies pause both
channels. Email replies arrive at support and require staff to pause the customer.
The email stop link requires a POST confirmation, so link scanners cannot unsubscribe.
Customer unsubscribe cannot be overridden by the staff dropdown.

Rollback-only database checks: `tests/quote-reminders.sql`. Provider-mocked tests:
`node --test tests/quote-reminders.test.js`. No real messages are sent by either test.


## Day-before job reminders

At **5:00pm Brisbane time** the evening before an install, every customer with a `scheduled` job for the next day
is emailed and texted that the job is booked in (date, AM/PM arrival window, address, "someone 18+ home").
Texts go out only while `SMS_ENABLED=true`; otherwise the customer gets the email. Customers with no phone or email
saved are skipped. Each job and booked time is reminded once (`job_reminders` is unique on job + start time), so the
5:30pm retry never double-sends, and a job moved to a new day is reminded again for the new day.
Jobs booked after 5pm for the next day are not reminded (the booking confirmation covers them).

Setup: run `supabase/job-reminders.sql`, then `supabase/job-reminder-scheduler.sql`. The worker starts paused. Check
who would be messaged with `POST /api/pipeline?resource=job-reminders` (header `x-portal-key`, body `{"action":"preview"}`),
then switch it on with `update public.job_reminder_worker set active=true where id=true;`.
Code: `api/_job-reminders.js`; tests: `node --test tests/job-reminders.test.js` (no real messages are sent).

## Australian address autofill

Add `GOOGLE_MAPS_BROWSER_KEY` to Vercel Production environment variables and redeploy.
This must be a dedicated public browser key with website restrictions for
`https://portal.powersmartco.com.au/*` and `https://smokealarms.powersmartco.com.au/*`.
Enable Maps JavaScript API and Places API (New), with billing enabled in Google Cloud.
Restrict this key to those two APIs. Do not use a private server key.

The shared `/assets/address-autofill.js` picker is used in the pipeline customer card,
job schedule, PDF quote form and customer acceptance address form. Results are limited
to Australia, with a Brisbane preference. Selecting an address fills the street,
suburb, state and postcode where those fields exist. Unit numbers remain editable.
The public `GET /api/pipeline?resource=address-config` returns only this browser key;
without a key, all manual address fields continue to work. No existing addresses are
changed automatically. The landing-page enquiry asks only for a postcode.

Apply `supabase/remove-shopping-stage.sql` when upgrading an existing database.
It moves any legacy Shopping Around leads to Follow-Up before removing that stage.

### Customer replies (inbound SMS)

Replies arrive through an SMS Gate webhook (`sms:received` -> `https://portal.powersmartco.com.au/api/sms`). SMS Gate's cloud never calls the portal itself: it passes the webhook to the sending phone, and the phone posts each received text here. The portal registers the webhook itself, without a device ID, so every phone on the account forwards replies, including after the app is reinstalled. Opening `/sms` connects it once per browser session. *Sync inbox* reconnects it and asks the phone to re-send the last 7 days (`/inbox/refresh`, falling back to the older `/messages/inbox/export`). *Check connection* reports each step: the phone is registered and recently seen, replies are connected to a phone that still exists, the public webhook address accepts a test post (this catches redirects and Vercel Firewall or Bot Protection challenges), and when the last reply was stored. Every webhook hit is logged in Vercel's function logs as `[SMS webhook]`.

If the portal side is all OK but a reply shows on the sending phone and not in `/sms`, it almost certainly arrived as an RCS chat, which SMS Gate cannot read. iPhones on iOS 18+ send RCS too. Turn off RCS chats (Chat features) in the sending phone's messaging app. If the SIM was ever in an iPhone, also deregister the number from iMessage. The SMS Gate app needs the SMS permission (on Android 13+, *Allow restricted settings* first) and Battery = Unrestricted.


## Make.com Facebook Instant Forms integration

Make scenario: Facebook Lead Ads **New Lead** -> HTTP **Make a request**.

1. URL: \`https://portal.powersmartco.com.au/api/make-lead\`, HTTP \`POST\`.
2. Authentication type: **API key**, using the secure Make credentials manager.
   Header name: \`x-api-key\`.
3. Set a random secret of **at least 32 characters** as \`MAKE_LEADS_API_KEY\` in
   Vercel's **Production** environment. Use the identical secret in Make's API-key
   credential. Redeploy after configuring the variable. Do not put credentials
   in the request body, URL or code.
4. Request body content type: \`application/json\`, mapping the Make data
   structure fields: \`lead_id\`, \`name\`, \`phone\`, \`email\`, \`postcode\`,
   \`form_id\`, \`ad_id\`, \`ad_name\`, \`adset_id\`, \`adset_name\`,
   \`campaign_id\`, \`campaign_name\`, and \`source\`. Set \`source\` to
   \`Instant Form\` (the API enforces this source server-side).
5. The API accepts only signed-integration traffic with the correct key.
   Unconfigured environment returns 503; incorrect credentials return 401.
   Incoming Meta lead IDs share the existing \`meta_lead_deliveries\` table
   with the native Meta webhook; repeated deliveries return success without
   importing twice.
6. New customers enter **New Lead**, while customers with an existing phone
   or email are updated, retaining existing pipeline stages. The campaign,
   ad set, ad and form identifiers are saved in the CRM's system comments.
7. The URL rewrites to the existing \`api/lead.js\` function, so this integration
   does not add another Vercel serverless function.
8. Keep the Make scenario **Inactive** until the key is configured, redeployed
   and a fresh test lead succeeds. Verify the HTTP response and CRM customer.
   Historical missed leads require a separate backfill with the original Meta
   lead ID. Never place the Supabase service-role key in Make.com.

Run tests with \`node --test tests/make-lead.test.js\`.
