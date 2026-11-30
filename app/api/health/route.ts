import { NextResponse } from "next/server";
import { overall, runChecks, type CheckResult } from "@/lib/monitoring/health";

export const dynamic = "force-dynamic";

/**
 * Public health check, for outside uptime monitors (.github/workflows/uptime.yml, or any
 * service such as UptimeRobot or Better Stack pointed at it). 200 while people can sign in and
 * report, 503 when they cannot. It names services and states only: no messages, no versions,
 * nothing an attacker could use. Results are kept for 60 seconds so the endpoint cannot be used
 * to hammer the services behind it. Recording and alerting happen in /api/cron/monitor.
 */
let cached: { at: number; results: CheckResult[] } | null = null;

export async function GET() {
  if (!cached || Date.now() - cached.at > 60_000) cached = { at: Date.now(), results: await runChecks() };
  const status = overall(cached.results);
  return NextResponse.json(
    {
      status,
      checkedAt: new Date(cached.at).toISOString(),
      services: Object.fromEntries(cached.results.map((r) => [r.service, r.status])),
    },
    { status: status === "down" ? 503 : 200, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } },
  );
}
