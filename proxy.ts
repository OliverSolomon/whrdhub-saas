import { updateSession } from "@/lib/supabase/proxy";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { isProbe, noteSecurity } from "@/lib/monitoring/security";
import { clientIp } from "@/lib/rate-limit";

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  // Scanners looking for WordPress, PHP or leaked config files: refuse at once, without touching
  // the session, and note it in the platform log after the answer has gone (see /hub/logs).
  const path = request.nextUrl.pathname;
  if (isProbe(path)) {
    event.waitUntil(noteSecurity("scanner", "Probe for a path this site does not have", clientIp(request.headers), { bucket: "probe", path: path.slice(0, 120) }));
    return new NextResponse("Not found", { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    // Everything except static assets and image files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
