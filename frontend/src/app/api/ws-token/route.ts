import type { NextRequest } from "next/server";
import { makeWsToken, wsOrigin } from "@/lib/wsToken";

/**
 * Tells the browser where the live WebSocket is and, when the backend is
 * protected (SUMATRA_PROXY_SECRET), hands out a short-lived signed token for it.
 */
export async function GET(req: NextRequest) {
  const vehicleId = req.nextUrl.searchParams.get("vehicle_id");
  if (!vehicleId || !/^[\w.-]{1,64}$/.test(vehicleId)) {
    return Response.json({ detail: "vehicle_id required" }, { status: 422 });
  }
  const secret = process.env.SUMATRA_PROXY_SECRET;
  return Response.json(
    { ws_origin: wsOrigin(), token: secret ? makeWsToken(secret, vehicleId) : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
