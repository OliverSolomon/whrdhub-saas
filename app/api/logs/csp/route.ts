import { NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { noteSecurity } from "@/lib/monitoring/security";

export const dynamic = "force-dynamic";

/**
 * Browsers post here when the Content-Security-Policy blocks something (next.config.ts,
 * report-uri). A blocked script can be a browser extension or an injection attempt; either way
 * it goes to the platform log, where many of them in a short time raise an alert.
 * Accepts the old `report-uri` shape and the newer Reporting API list.
 */
export async function POST(req: Request) {
  const text = (await req.text().catch(() => "")).slice(0, 20_000);
  let reports: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) reports = parsed.map((r) => ((r as { body?: Record<string, unknown> }).body ?? {}) as Record<string, unknown>);
    else if (parsed && typeof parsed === "object") reports = [((parsed as { "csp-report"?: Record<string, unknown> })["csp-report"] ?? parsed) as Record<string, unknown>];
  } catch {
    return new NextResponse(null, { status: 204 });
  }

  const ip = clientIp(req.headers);
  // One page with a problem can send many reports; more than this is someone posting on purpose.
  if (!(await rateLimit(`csp:${ip}`, 60, 30)).ok) return new NextResponse(null, { status: 204 });
  for (const r of reports.slice(0, 5)) {
    const directive = String(r["violated-directive"] ?? r.effectiveDirective ?? r["effective-directive"] ?? "unknown").slice(0, 60);
    const blocked = String(r["blocked-uri"] ?? r.blockedURL ?? "inline").slice(0, 200);
    const page = String(r["document-uri"] ?? r.documentURL ?? "").replace(/[?#].*$/, "").slice(0, 200);
    // Extensions inject their own scripts; they are noise, not an attack on the site.
    if (/^(chrome|moz|safari|ms-browser)-extension/i.test(blocked)) continue;
    await noteSecurity("csp", `Browser blocked ${blocked === "inline" ? "an inline script or style" : blocked}`, ip, { bucket: directive, blocked, page });
  }
  return new NextResponse(null, { status: 204 });
}
