# Deploying SUMATRA (Vercel + Render)

```
 browser ──HTTPS──► Vercel: Next.js frontend
                      ├─ /api/v1/*   server-side proxy ──(+ secret header)──► Render: FastAPI backend
                      └─ /api/ws-token  signs a 1-hour WebSocket token
 browser ──WSS (token)─────────────────────────────────────────────────────► Render: /ws/vehicles/{id}/state
```

**Why two hosts?** Vercel runs Python only as short-lived serverless functions. The SUMATRA backend needs a
background simulation loop (10 Hz), WebSockets, in-memory live state and a SQLite file, so it runs as one long-lived
container on Render. Railway, Fly.io or any Docker host work too, using `backend/Dockerfile`. The frontend is a standard
Next.js app on Vercel.

**Access control (until real auth, PRD §16):** the backend only accepts REST calls carrying the shared secret, which
only Vercel's server holds. WebSocket connections need a signed token that expires after 1 hour. The secret never
reaches the browser. `GET /api/v1/health` stays open for health checks.

## Before you start

- The repository is on GitHub with these deployment files committed and pushed (`render.yaml`,
  `backend/Dockerfile`, `frontend/src/app/api/…`).
- Free accounts on [render.com](https://render.com) and [vercel.com](https://vercel.com), each connected to GitHub.

## 1. Backend on Render

1. Render dashboard → **New → Blueprint** → choose the `sumatra-engine-web` repository.
   Render reads `render.yaml` and proposes the `sumatra-api` web service (Docker, free plan).
2. When it asks for **`SUMATRA_CORS_ORIGINS`**, enter `https://placeholder.vercel.app` for now (fixed in step 3).
3. **Apply**. The first build takes a few minutes. When it is live, note the URL, e.g.
   `https://sumatra-api.onrender.com`.
4. Check it: open `https://sumatra-api.onrender.com/api/v1/health` and you should get `{"status":"ok",…}`.
   `…/api/v1/vehicles` should return **401**, which is correct: it is protected.
5. Service → **Environment** → copy the generated value of **`SUMATRA_PROXY_SECRET`**.

## 2. Frontend on Vercel

1. Vercel dashboard → **Add New… → Project** → import `sumatra-engine-web`.
2. **Root Directory: `frontend`** (Edit → select the `frontend` folder). Framework is detected as Next.js; keep the
   default build settings.
3. **Environment Variables** (all server-side; do **not** add a `NEXT_PUBLIC_` prefix):

   | Name | Value |
   |---|---|
   | `SUMATRA_API_ORIGIN` | `https://sumatra-api.onrender.com` (your Render URL, no trailing slash) |
   | `SUMATRA_PROXY_SECRET` | the secret copied from Render |

4. **Deploy**. Note your URL, e.g. `https://sumatra-xyz.vercel.app`.

## 3. Point the backend at the frontend

Render → `sumatra-api` → **Environment** → set `SUMATRA_CORS_ORIGINS` to your Vercel URL (comma-separate several,
e.g. a custom domain) → **Save**, which redeploys.

## 4. Check it works

Open the Vercel URL:

- The top bar shows **Live** (the WebSocket connected with its token).
- Sensors → **Start**: the values stream in.
- Crash Simulator → run a scenario, then Event History → **Export CSV** downloads a file.

## 5. Protect the site (recommended)

There is no user login yet. Turn on **Vercel → Project → Settings → Deployment Protection** (Vercel Authentication;
password protection on paid plans) so only your team can open the frontend. The backend already rejects anyone without
the secret.

## Free-tier behaviour

| Behaviour | Why | Fix |
|---|---|---|
| The first visit after ~15 min idle takes ~30–60 s | Render free services sleep | Paid instance, or accept it for demos |
| Live simulation resets after sleep or redeploy | live state is in memory by design | none needed (simulation) |
| Incidents disappear after restart or redeploy | free plan has no persistent disk | paid plan: uncomment `disk:` in `render.yaml` (mounted at `/data`, where `SUMATRA_DB` points) |
| Don't scale the backend beyond 1 instance | live state is per process | keep 1 instance (the Dockerfile runs 1 worker) |

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Pages show "API unavailable" / **502** | `SUMATRA_API_ORIGIN` is wrong, or the backend is still waking up; retry after a minute |
| **401** "missing or invalid proxy credentials" | `SUMATRA_PROXY_SECRET` differs between Vercel and Render. Copy it again and **redeploy Vercel** (env changes apply on the next deployment) |
| Top bar says "stream offline" | the WebSocket can't reach Render (URL, or the service is asleep), or the token was rejected (secret mismatch) |
| Vercel build fails on Node | the project needs Node ≥ 22 (`package.json` `engines`); set Vercel → Settings → Node.js Version to 22.x or 24.x |
| Render build fails | check the build log; the image installs `backend/requirements.txt` on Python 3.13 |

## Environment variable reference

Frontend (`frontend/.env.example`): `SUMATRA_API_ORIGIN`, `SUMATRA_PROXY_SECRET`, optional `SUMATRA_WS_ORIGIN`
(only if the WebSocket lives on a different origin than the API).

Backend (`backend/.env.example`): `SUMATRA_PROXY_SECRET`, `SUMATRA_CORS_ORIGINS`, `SUMATRA_DB`, `PORT`.

Local development needs none of these. With no secret set, everything stays open and the frontend talks to
`http://127.0.0.1:8000` as before.

## What was verified locally

The Docker image itself was not built here (Docker isn't installed on the development machine). The same setup was
checked by running the backend with the container's command and environment, and the frontend as a production build
(`next build` + `next start`) on separate ports:

- Direct backend REST without the secret → 401. Health → 200. Through the proxy → 200, with 422 and `X-Total-Count`
  passed through.
- The WebSocket connected with a signed token (Live, 20/20 sensors reporting).
- A crash simulation ran through the proxy, and the CSV export downloaded with the right filename.
- The secret appears in no client bundle and not in the HTML.
- The incident replay page loaded and rendered.
