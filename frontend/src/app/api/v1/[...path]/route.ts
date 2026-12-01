import type { NextRequest } from "next/server";
import { apiOrigin } from "@/lib/wsToken";

/**
 * Server-side proxy: browser -> Vercel (this route) -> FastAPI backend.
 * Adds the deployment secret (server env, never exposed to the browser) and
 * passes status, body and headers such as X-Total-Count / Content-Disposition.
 */

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "cookie", // backend has no use for the user's cookies
]);

async function proxy(req: NextRequest, ctx: RouteContext<"/api/v1/[...path]">) {
  const { path } = await ctx.params;
  const url = new URL(`/api/v1/${path.map(encodeURIComponent).join("/")}`, apiOrigin());
  url.search = req.nextUrl.search;

  const headers = new Headers();
  req.headers.forEach((v, k) => {
    if (!HOP_BY_HOP.has(k) && !k.startsWith("x-forwarded-") && !k.startsWith("x-vercel-")) headers.set(k, v);
  });
  const secret = process.env.SUMATRA_PROXY_SECRET;
  if (secret) headers.set("X-Sumatra-Proxy-Secret", secret);

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return Response.json({ detail: "API unavailable" }, { status: 502 });
  }

  const out = new Headers();
  upstream.headers.forEach((v, k) => {
    // fetch already decoded the body, so the original encoding/length no longer apply
    if (!HOP_BY_HOP.has(k) && k !== "content-encoding") out.set(k, v);
  });
  const empty = upstream.status === 204 || upstream.status === 304 || req.method === "HEAD";
  return new Response(empty ? null : upstream.body, { status: upstream.status, headers: out });
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as DELETE, proxy as HEAD };
