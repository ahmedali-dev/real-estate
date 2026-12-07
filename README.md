<div align="center">
  <img src="docs/assets/logo.png" alt="41 Real Estate logo" width="120" />

  <h1>41 Real Estate</h1>
  <p><strong>Find a place. Manage every detail.</strong></p>
  <p>A bilingual property marketplace and office management platform.</p>

  <p>
    <a href="https://www.41real-estate.site">Live Website</a> ·
    <a href="#local-setup">Getting Started</a> ·
    <a href="#api-endpoints">API Reference</a> ·
    <a href="DEPLOYMENT.md">Deployment</a>
  </p>

  <p>
    <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-3f5147?style=flat-square&amp;logo=nextdotjs&amp;logoColor=white" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-526d59?style=flat-square&amp;logo=typescript&amp;logoColor=white" />
    <img alt="MongoDB" src="https://img.shields.io/badge/MongoDB-647c69?style=flat-square&amp;logo=mongodb&amp;logoColor=white" />
    <img alt="Arabic and English" src="https://img.shields.io/badge/Language-AR%20%7C%20EN-7b8975?style=flat-square" />
  </p>
</div>

![Project and API guide banner](docs/assets/project-banner.svg)

# Project & API Guide


A bilingual Arabic–English real estate platform for browsing properties and managing office operations. Built with Next.js App Router, React, TypeScript, MongoDB, and Tailwind CSS.

[Live website](https://www.41real-estate.site) · [Main README](README.md) · [Deployment guide](DEPLOYMENT.md)

---

## 🧭 Contents

- [Features](#features)
- [Architecture](#architecture)
- [Local setup](#local-setup)
- [Pages](#pages)
- [Authentication and permissions](#authentication-and-permissions)
- [API endpoints](#api-endpoints)
- [Request examples](#request-examples)
- [Validation and errors](#validation-and-errors)
- [Deployment](#deployment)

## Features

> **One workspace for property discovery and office operations.**

- Three listing categories: apartments, buildings (`build`), and land.
- Apartment subtypes: villa, apartment, duplex, floor/story, shop, and other.
- Sale/rent listings, optional prices, availability, and public/private visibility.
- Search, category filters, price ranges, location filters, sorting, and pagination.
- Property galleries, image previews, quick view, and copy actions.
- Google Maps location links and a map of available properties with resolvable coordinates.
- TikTok links and video rendering on the full property page; Quick View uses a link and copy button.
- Building units with room details, rental status, and optional tenant records.
- Offer attribution to a system user.
- Customer request management, staff accounts, and role-based access.
- Cloudinary image uploads and TikTok cover re-hosting.
- Office WhatsApp text sharing through the video server, group selection for orders, and incoming TikTok-link lookup.
- Arabic/English interfaces with RTL/LTR support, responsive navigation, and sidebar layouts.
- Server-generated metadata, public-listing sitemap, robots rules, and structured data.
- Manual electrical readings for building-unit meters. Cost calculations use a placeholder tariff, not a verified utility rate.

## Architecture

```text
app/                       Next.js pages and API route handlers
  api/                     HTTP endpoints
  dashboard/               Staff workflows
  properties/[id]/         Property detail page and metadata
components/                Forms, listing cards, maps, dialogs, and UI
lib/
  auth/                    NextAuth configuration and permission guards
  validations/             Zod request schemas
  mongodb/                 Database connection and DTO serialization
  i18n/                    Arabic/English translations and language context
  seo/                     Search metadata helpers
models/                    Mongoose models
scripts/                   Admin bootstrap, sample data, and service startup
tests/                     Regression tests
public/                    Static assets and HTML design prototypes
```

The website handles validation, sessions, database operations, and user interfaces. Cloudinary hosts uploaded images. WhatsApp sending goes through the separate video server (WAHA), which also forwards incoming WhatsApp messages to the website webhook.

## Local setup

Install dependencies:

```bash
npm install
```

Create `.env.local` with your own values:

```dotenv
MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@CLUSTER/realestate
NEXTAUTH_SECRET=REPLACE_WITH_A_RANDOM_SECRET
NEXTAUTH_URL=http://localhost:3000
SITE_URL=https://your-public-domain.example
# Optional: image uploads and TikTok covers
CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME
```

`SITE_URL` must be a public origin for shared property URLs. Use your deployed domain; localhost links cannot be opened by external recipients. Never commit credentials, `.env.local`, or WhatsApp session files.

Generate an authentication secret:

```bash
openssl rand -base64 32
```

Bootstrap the first admin with your own account details:

```bash
npm run create-admin -- --name "Admin" --email "admin@example.com" --password "REPLACE_WITH_A_STRONG_PASSWORD"
```

Run the website:

```bash
npm run dev
```

WhatsApp sending goes through the video server: sign in as admin, open `/dashboard/video-upload`, and save the video server URL and API key there. Pair the office WhatsApp account on the video server's own WhatsApp setup page (`/v1/front-end/whatsapp` on the video server). There is no local WhatsApp service to run — delete the old `services/openwa/` folder if it is still on your machine, and remove `OPENWA_API_URL` / `OPENWA_API_KEY` from `.env.local`.

Incoming WhatsApp messages (TikTok-link lookup replies) arrive at `/api/webhooks/whatsapp` from the WAHA container. Set the same secret on both sides:

```dotenv
# Next.js .env.local — the webhook rejects everything when this is unset.
WHATSAPP_WEBHOOK_SECRET=REPLACE_WITH_A_RANDOM_SECRET
WHATSAPP_REPLY_LOCALE=ar
```

```dotenv
# WAHA container env
WHATSAPP_HOOK_URL=https://your-public-domain.example/api/webhooks/whatsapp?key=REPLACE_WITH_A_RANDOM_SECRET
WHATSAPP_HOOK_EVENTS=message
WHATSAPP_HOOK_HMAC_KEY=REPLACE_WITH_A_RANDOM_SECRET
```

Use `en` for English automatic replies. Saved titles and descriptions are not automatically translated.

Production and code checks:

```bash
npm run lint
npx tsc --noEmit
npm run build
npm run start
```

`npm run seed` adds samples only when the properties collection is empty. See the existing README before using any seed override options.

## Pages

Public pages:

- `/` — all property listings.
- `/apartments`, `/builds`, `/lands` — category browsing.
- `/properties/:id` — property details.
- `/login` — staff sign-in.
- `/sitemap.xml` — public property URLs, regenerated hourly.
- `/robots.txt` — crawler rules and sitemap location.

Staff pages:

- `/dashboard` — listing management.
- `/dashboard/new` — category picker.
- `/dashboard/new/apartment`, `/dashboard/new/build`, `/dashboard/new/land` — create listings.
- `/dashboard/:id/edit` — edit a listing.
- `/dashboard/orders`, `/dashboard/orders/new`, `/dashboard/orders/:id/edit` — customer requests.
- `/dashboard/users` — account management.
- `/dashboard/electrical` — manual meter readings.

## Authentication and permissions

The application uses NextAuth credentials authentication and JWT sessions. Staff sign in with email or an assigned phone number and password. There is no public registration endpoint.

Endpoint access labels used below:

- **Public:** no session required; signed-out property reads are restricted to public listings.
- **Listings:** `admin`, `real_estate_officer`, or `project_manager`. Project managers are restricted to buildings on property create/update/share operations.
- **Orders:** `admin` or `sales_officer`.
- **Admin:** `admin` only.
- **Webhook:** HMAC-SHA512 of the raw body in the `X-Webhook-Hmac` header, or `?key=` equal to `WHATSAPP_WEBHOOK_SECRET`. Requests without a secret configured are rejected with 401.

Protected browser requests use the NextAuth session cookie, not a custom bearer token. Authorization is enforced by API handlers. Public API responses and server-rendered property payloads omit owner/tenant information, meter numbers, suitability, and offer attribution. Staff serialization explicitly includes these fields. Session reads revalidate account activation and current roles against MongoDB; sign-in is limited to 10 attempts per normalized identifier per 10-minute window.

## API endpoints

All paths below are relative to the website origin. JSON writes use `Content-Type: application/json` unless noted otherwise. `:id` is a MongoDB document ID.

### Properties

- **`GET /api/properties` — Public.** Returns `{ data, total, stats }`. Supports:
  - `category`: `apartment`, `build`, or `land`.
  - `listingType`: `sale` or `rent`.
  - `status`: `available`, `sold`, or `rented`.
  - `search`: title or address search.
  - `location`: city, district, or address text.
  - `propertyType`: `villa`, `apartment`, `duplex`, `floor`, `shop`, or `other`.
  - `rooms`: minimum top-level room count.
  - `minPrice`, `maxPrice`: numeric price bounds.
  - `residencyType`: `family`, `singles`, or `women_only`; applied only for signed-in requests.
  - `visibility`: `public` or `private`; signed-out requests always use public visibility.
  - `sortBy`: `createdAt` (default), `updatedAt`, `price`, or `title`.
  - `sortDir`: `asc` or `desc` (default).
  - `page`: starts at 1; `limit`: default 24, maximum 100.
  Property-type, room, and residency filters are skipped when category is explicitly `land`. Summary stats are calculated across accessible listings, independently of search filters.
- **`POST /api/properties` — Listings.** Create a validated property.
- **`GET /api/properties/:id` — Public.** Read a property; private listings require a session.
- **`PUT /api/properties/:id` — Listings.** Save a complete validated listing payload; this is not a general partial PATCH endpoint.
- **`DELETE /api/properties/:id` — Admin.** Delete a property.
- **`POST /api/properties/:id/whatsapp` — Listings.** Send a public property as a text message through the video server. Body: `{ "phone": "+966500000000", "locale": "en" }`. Requires a same-origin `Origin` header and a configured video server/public site URL. Private listings cannot be shared through this endpoint.

Property input supports `title`, `category`, `listingType`, `description`, optional `price`, `rentalPeriod`, `status`, `visibility`, `propertyType`, `broughtByUserId`, `owner`, `location`, `details`, `tenant`, `units`, `images`, and `tiktokUrl`. See [the property schema](lib/validations/property.ts) for nested fields and limits.

### Customer requests / orders

- **`GET /api/orders` — Orders.** List requests with `search`, `status`, `category`, `page`, and `limit` (default 50, maximum 100), plus summary stats.
- **`POST /api/orders` — Orders.** Create a customer request.
- **`GET /api/orders/:id` — Orders.** Read a request.
- **`PUT /api/orders/:id` — Orders.** Update a request, including its status.
- **`DELETE /api/orders/:id` — Admin.** Delete a request.
- **`POST /api/orders/:id/whatsapp` — Orders.** Send the saved request to a selected office WhatsApp group. Body: `{ "groupId": "123456789-123456789@g.us", "locale": "ar" }`. Requires a same-origin `Origin` header; the group must appear in the office account's group list.

Order fields: `customerName`, `customerPhone`, `requestedCategory`, optional `requestedListingType`, optional `notes`, and `status` (`pending`, `contacted`, `fulfilled`, or `cancelled`).

### Staff accounts and authentication

- **`GET /api/users` — Admin.** List staff accounts.
- **`POST /api/users` — Admin.** Create an account.
- **`PUT /api/users/:id` — Admin.** Update account details, role, active status, or password.
- **`DELETE /api/users/:id` — Admin.** Delete an account; safeguards protect self-deletion and the last active admin.
- **`GET /api/users/options` — Listings.** Retrieve active user choices for offer attribution.
- **`GET/POST /api/auth/[...nextauth]` — NextAuth-managed.** Authentication routes, including session and CSRF handling. Use NextAuth client helpers for sign-in/sign-out rather than manually constructing credential requests.

### Images, TikTok, and location

- **`POST /api/uploads` — Listings.** Multipart form with a `file` field. Accepts JPEG, PNG, WEBP, or GIF up to 8 MB. Requires Cloudinary; returns `{ "data": { "url": "https://..." } }` on success.
- **`GET /api/tiktok/oembed?url=...` — Listings.** Fetch TikTok cover metadata and re-host the cover on Cloudinary. Requires Cloudinary.
- **`GET /api/maps/resolve?url=...` — Public.** Resolve a supported Google Maps URL into `{ "embedUrl": "..." }`. Invalid URLs return 400; unresolved locations return 422.

### Property videos (video server)

- Videos are stored on the video server, not in this app: the listing form uploads in chunks and saves only a signed reference (`localVideo`) on the listing.
- The listing form offers two ways to attach a video: upload a new file, or pick one already on the video server ("Choose from library"). The library lists finished uploads from the video server's catalogue (searchable), falling back to its on-disk scan when the catalogue is unavailable, and shows a thumbnail, filename, size, duration and date for each video, with a visible Select button on every row; the list scrolls instead of growing the page. Picking one saves the same signed reference as an upload.
- Detaching a video, replacing it, or deleting its listing also deletes the file from the video server — but only when no other listing still uses the same video. A video attached to several listings stays on the server until the last listing lets go of it; if the check itself fails, the file is kept rather than risk breaking the other listings.
- **`POST /api/properties/:id/whatsapp` with `includeVideo: true` — Listings.** Sends the listing's video through the video server's WhatsApp queue as a file, with a caption built from the title, price, description and listing link (cut to WhatsApp's 1024-character caption limit). Oversized videos are resized by the video server; only videos over the server's own limit are refused. The response includes `whatsapp`: when it is not `connected`, the video is queued and sends once WhatsApp reconnects.
- Text-only sends from the same endpoint also go through the video server (`POST /whatsapp/send-text`), sent at once from its connected WhatsApp account.
- **Video in the quick view.** The quick-view dialog shows the listing's video (same stream as the property page) with Change and Delete buttons, or an Add video button when there is none. All three open the quick-edit dialog for the video, which reuses the listing form's upload-or-pick-from-library control; saving goes through the targeted `PATCH /api/properties/:id` quick edit, with the same shared-video rule as a full save.
- **Send to WhatsApp from the quick view.** The quick view's footer has a "Send from office WhatsApp" button (staff roles, project managers only for builds, public listings only — the same rule as the property page) that opens the same send form as the property page: recipient number, message language, attach-video toggle, and caption preview. The listing card's actions are icon-only: view details (eye), quick view (magnifier), and, for staff, a green WhatsApp button that opens the quick view with the send form already open. The send form's phone field starts with the +966 country code; typing a local number (05… or 5…) is rewritten to the international form before sending. The form is container-aware: on the property page it shows the fields and the caption preview side by side, while in the narrow quick-view drawer it is always a single column and the preview starts collapsed behind a toggle, so the phone field and send button are visible without scrolling.
- **Bulk WhatsApp send.** The listings table's selection bar has a "Send selected via WhatsApp" panel: enter the recipient number and language, choose whether to attach videos where available, and each selected listing is sent one after another through the existing per-listing send, in the order it was ticked. If a listing's video cannot be sent, that listing is retried once as text-only and reported as "Sent without video"; any other failure is reported per listing and never stops the rest. The selection survives page and category-filter changes, so apartments, lands and builds can go in one send; "Select all" and "Invert" still apply to the current page only, and "Clear selection" empties everything.
- **WhatsApp queue page.** The dashboard sidebar (listings staff) has a "WhatsApp queue" page that shows the video server's queue, read-only: WhatsApp connection state, paused banners, counts per status, and the jobs newest first — masked recipient, video file name, status, queue position, live progress while sending, per-stage timings when finished, and the error when one fails. A status filter and a 5-second auto-refresh keep it live; the send form's "queued" notice links straight to it. It shows no caption text (the server's queue API does not expose it) and offers no retry/cancel/pause actions — those stay on the video server dashboard.

### WhatsApp groups and webhook

- **`GET /api/whatsapp/groups` — Orders.** Proxies the video server's group list and returns it in `{ data }`; service failures return 502, missing video-server setup returns 503 (`videoServerSetup`).
- **`POST /api/webhooks/whatsapp` — Webhook (HMAC or `?key=`).** Receives WAHA events `{ event, session, payload: { id, from, to, fromMe, body, participant } }`. Processes `message` events from private chats containing TikTok links, looks up public properties, and replies with property details through the video server. Own messages, group messages, invalid senders, non-message events, and messages without TikTok links are ignored. Message IDs prevent duplicate sends. Unknown links receive no reply.

WhatsApp sharing uses free-mode text messages with links, without images or paid interactive buttons. An unconfirmed send must be checked in the office account before retrying to avoid duplicate messages.

### Electrical readings

- **`GET /api/electrical-readings/meters` — Listings.** List building units with electricity numbers.
- **`GET /api/electrical-readings?electricityNumber=...` — Listings.** Return readings, stats, and alerts. Optional `limit`: default 50, maximum 200.
- **`POST /api/electrical-readings` — Listings.** Body: `electricityNumber`, non-negative `watts`, non-negative `kwh`, and optional ISO datetime `recordedAt`.

This feature records manual readings; it does not connect to smart meters.

## Request examples

Public property search:

```bash
curl 'http://localhost:3000/api/properties?category=apartment&status=available&minPrice=1000&sortBy=price&sortDir=asc&page=1&limit=12'
```

Example listing body for `POST /api/properties` (requires an authorized session):

```json
{
  "title": "Apartment for rent in Riyadh",
  "category": "apartment",
  "propertyType": "apartment",
  "listingType": "rent",
  "rentalPeriod": "monthly",
  "description": "A spacious apartment with a fitted kitchen and installed air conditioning.",
  "price": 3500,
  "status": "available",
  "visibility": "public",
  "location": { "city": "Riyadh", "district": "Example district" },
  "details": { "rooms": 3, "bathrooms": 2, "hasKitchen": true, "acInstalled": true },
  "images": [],
  "units": []
}
```

Example order body for `POST /api/orders`:

```json
{
  "customerName": "Example Customer",
  "customerPhone": "+966500000000",
  "requestedCategory": "apartment",
  "requestedListingType": "rent",
  "notes": "Looking for a three-room apartment.",
  "status": "pending"
}
```

Example incoming webhook payload (WAHA event, authenticated with HMAC-SHA512 or `?key=`):

```json
{
  "event": "message",
  "session": "default",
  "payload": {
    "id": "unique-provider-message-id",
    "from": "966500000000@c.us",
    "to": "966501111111@c.us",
    "fromMe": false,
    "body": "https://www.tiktok.com/@example/video/1234567890123456789"
  }
}
```

The examples use fictional data. Sending the webhook can produce an actual WhatsApp reply if a matching public listing exists.

## Validation and errors

- Land listings are sale-only and cannot have a rental period.
- Rentals require `monthly` or `yearly`; sale listings cannot have a rental period.
- `sold` applies to sale listings; `rented` applies to rentals.
- Only buildings can contain `units` (maximum 200).
- Price is optional, but must be positive when provided.
- Owner is optional; when included, name and phone are required.
- Common error statuses: 400 invalid input, 401 unauthenticated, 403 forbidden, 404 missing resource, 422 unresolved map, 500 server error, 502 upstream/send failure, and 503 missing integration setup.
- Validation failures commonly return `{ error, fieldErrors }`. Integration handlers may return `{ code }`; response formats are endpoint-specific.

The implementation is the source of truth: [API handlers](app/api), [validation schemas](lib/validations), and [authorization guards](lib/auth/requireSession.ts).

## Deployment

Deploy the Next.js website to Vercel or another compatible Node.js host. Configure MongoDB, authentication, Cloudinary, and the public `SITE_URL` in the deployment environment.

Run the video server (with its WAHA container) on a separate persistent host. Configure its URL and API key in the website's video upload settings (`/dashboard/video-upload`), and point `WHATSAPP_HOOK_URL` on the WAHA container to the deployed website webhook. Protect remote service endpoints with authenticated HTTPS; pairing data and WhatsApp sessions must remain private.

See [deployment instructions](DEPLOYMENT.md) for operational details.


---

<div align="center">
  <img src="docs/assets/logo.png" alt="41 Real Estate" width="64" />
  <p><strong>41 Real Estate</strong> · Arabic &amp; English</p>
  <a href="#41-real-estate">Back to top ↑</a>
</div>

### Runtime and framework

The app uses Next.js 16.4.3 and React 19 and requires Node.js 22 LTS or newer. Install/select that version with your Node version manager, then run `npm install` and `npm run dev` without `sudo`. Run `npm run lint` for ESLint and `npm run build` for the production build. Dashboard authentication is handled by `proxy.ts`.

### Install on a phone or computer

The website includes a web app manifest, 192/512 px icons, an Apple touch icon, and an **Install app** button. Deploy over HTTPS (localhost is supported for development); accessing a development server through a plain HTTP LAN address does not enable installation. Use Chrome/Edge's installation prompt on Android or desktop. On iPhone/iPad, use Safari → Share → Add to Home Screen. On supported macOS Safari versions, use File → Add to Dock. The button displays platform instructions when a native prompt is unavailable and disappears in standalone mode.

A production-only service worker serves a generic offline page when navigation fails. It never stores API responses, property details, or authenticated pages. Current property data and staff actions still require an internet connection. Validate native installation on real devices after deployment; development mode intentionally does not register the worker.

### Property management

Open **Property Management / إدارة الأملاك** from the staff sidebar, then select an existing property or create one. Each property has a private workspace for management agreements, leases and calendar-based rent schedules, income, expenses, documents, and an audit history.

Agreements explicitly select collected-rent, scheduled-rent, or fixed-fee terms. Financial records distinguish expected/unpaid amounts from actual receipts/payments and identify who bears each cost. Version checks and idempotency keys protect edits and financial entry retries. Documents are private; archived records retain their history.

Stage 2 adds maintenance requests with budget approval, one-time lease installment generation, partial payments, overdue balances, payment reversals, and owner payout records with fee/cost deductions and saved balance snapshots. Payouts record transfers made outside the app; they do not initiate bank transfers.

Stage 3 adds portfolio/property cash-flow reports, rent collection and debt ageing, maintenance budget comparisons, owner statements, expense breakdowns, and in-app follow-up reminders. Filter reports by period, property, category, agreement/owner and employee; export all matching rows as Excel-compatible Arabic/English CSV or a printable report for Save as PDF.

See [the Stage 1–3 workflow, report definitions, API, and verification guide](docs/PROPERTY_MANAGEMENT.md). MongoDB Atlas or another replica-set database is required for transactions and consistent reporting snapshots. Automated bank collections, outbound notifications and immutable accounting period closes are not included.

### Reuse saved owners

In apartment, building and land forms, enable **I have owner information**, then choose a saved owner from the searchable dropdown or use **Add new owner**. Saved choices come from existing listings, deduplicated by name and formatted phone number; saving a new listing makes its owner available for reuse. Selecting an owner copies their contact details into the listing and does not update other listings. The lookup is staff-only; project managers can reuse owners from buildings only.

### Windows Server

Run `./init-windows.ps1` in PowerShell to install/configure the **Real Estate** website, then run `./start-windows.ps1` to start it (or pass `-WebPort 3001`). WhatsApp is handled by the video server, not by this launcher. See [Windows Server setup, configuration and startup](docs/WINDOWS_SERVER.md).
