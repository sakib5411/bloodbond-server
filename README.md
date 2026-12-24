# BloodBond — REST API (Server)

Express + TypeScript + MongoDB REST API for the BloodBond blood donation platform.
It powers donor registration, JWT role-based access, donation requests, user moderation,
community funding (SSLCommerz + Stripe) and an AI donation assistant.

> ### 📦 Submission Details
>
> | Field | Value |
> | --- | --- |
> | **Admin email** | `admin@bloodbond.test` |
> | **Admin password** | `Admin@12345` |
> | **Front-end client Live Site Link** | https://bloodbond-client-neon.vercel.app |
> | **Back-end server Live Site Link** | https://bloodbond-server-m7cp.vercel.app |
> | **Client Side GitHub Repository Link** | https://github.com/sakib5411/bloodbond-client |
> | **Server Side GitHub Repository Link** | https://github.com/sakib5411/bloodbond-server |

---

## Key features

- BetterAuth with MongoDB adapter and a JWT plugin; private endpoints verify JWTs via JWKS.
- Roles: `donor`, `volunteer`, `admin` (never self-assignable at registration).
- Donation lifecycle: `pending → inprogress → done | canceled` with role-aware transitions.
- Blocked users are rejected by the auth middleware on every private route.
- Admin user management: block/unblock, promote to volunteer or admin.
- Role-aware dashboard statistics with monthly chart data.
- SSLCommerz v4 hosted checkout (sandbox/live) with server-side IPN + transaction validation (`gwprocess/v4/api.php` and `validationserverAPI.php`); Stripe Checkout + signed webhook as an alternative.
- ImgBB proxy for avatar uploads; donor search; contact form; AI chatbot (`gemini-3.8-flash`) with offline fallback.
- Deploy-ready for Vercel (`api/index.ts`, `vercel.json`) and Render (`render.yaml`).

## Getting started

```bash
npm install
cp .env.example .env     # fill in MongoDB, secrets and payment keys
npm run dev              # http://localhost:5000
npm run seed             # optional demo data (admin@bloodbond.test / Admin@12345)
npm run build            # tsc → dist/
npm run typecheck
npm test                 # 35 integration tests (in-memory MongoDB, mocked SSLCommerz)
```

## Environment variables

| Variable | Purpose |
| --- | --- |


Admin email:admin@bloodbond.test
Admin password:Admin@12345
Front-end client Live Site Link:https://bloodbond-client-neon.vercel.app
back-end server live site Link:https://bloodbond-server-m7cp.vercel.app
Client Side GitHub Repository Link:https://github.com/sakib5411/bloodbond-client
Server Side GitHub Repository Link:https://github.com/sakib5411/bloodbond-server



## API overview

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | public | Health check |
| POST | `/api/auth/*` | public | BetterAuth sign-up / sign-in / token / session |
| GET | `/api/donations/pending` | public | Pending requests only |
| POST | `/api/search`, `/api/contact`, `/api/chat` | public | Search, contact, chatbot |
| POST | `/api/uploads` | public | Image proxy for registration avatars |
| GET/POST | `/api/donations`, `/api/donations/my` | private | Create / list own requests |
| GET/PATCH/DELETE | `/api/donations/:id` | private | Details / edit / delete |
| POST | `/api/donations/:id/donate` | private | Pending → inprogress with donor info |
| PATCH | `/api/donations/:id/status` | private | Role-aware status changes |
| GET | `/api/donations/all` | admin, volunteer | Manage every request |
| GET/PATCH | `/api/users/me`, `/api/dashboard/stats` | private | Profile and dashboard data |
| GET | `/api/users` | admin | All users with filters/pagination |
| PATCH | `/api/users/:id/status`, `/api/users/:id/role` | admin | Block/unblock and role changes |
| GET | `/api/funds` | private | Community funding ledger (paginated) + total amount |
| POST | `/api/funds/checkout` | private | Start SSLCommerz (default) or Stripe checkout |
| GET | `/api/funds/confirm` | private | Confirm a Stripe checkout |
| GET | `/api/funds/ssl/confirm` | private | Confirm an SSLCommerz transaction |
| ANY | `/api/funds/ssl/success`, `/ssl/fail`, `/ssl/cancel` | public | Gateway redirects back to the client |
| POST | `/api/funds/ssl/ipn` | SSLCommerz | Server-to-server payment notification |
| POST | `/api/funds/webhook` | Stripe | Signed payment webhook |

## npm packages

`better-auth`, `mongodb`, `express`, `cors`, `dotenv`, `jose`, `multer`, `stripe`, `zod`,
(the SSLCommerz integration uses the built-in `fetch` client, no extra dependency),
`typescript`, `tsx`, `@types/express`, `@types/cors`, `@types/multer`, `@types/node`.
