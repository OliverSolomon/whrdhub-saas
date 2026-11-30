import { hashIp, recordEvent, type Severity } from "./events";
import { detectAttacks } from "./detect";

/**
 * One security signal: a failed sign-in, a request turned away by a rate limit, a probe for a
 * path this site does not have, a script the browser blocked. Repeats from one address inside
 * 15 minutes fold into one row. Every 20th repeat re-runs attack detection straight away, so a
 * fast attack is caught before the next scheduled check.
 */
export async function noteSecurity(
  source: "sign-in" | "rate-limit" | "report-limit" | "scanner" | "csp",
  message: string,
  ip: string | null,
  detail: Record<string, unknown> = {},
  severity: Severity = "warning",
): Promise<void> {
  const who = ip && ip !== "unknown" ? hashIp(ip) : "unknown";
  const recorded = await recordEvent({
    kind: "security",
    severity,
    source,
    message,
    detail,
    ip,
    fingerprint: `${source}:${detail.bucket ?? ""}:${who}`,
    dedupeSeconds: 15 * 60,
  });
  if (recorded && recorded.hits % 20 === 0) await detectAttacks();
}

/** Paths that only exist on other kinds of sites. A request for one is a scanner looking for a way in. */
const PROBES = [
  /^\/wp-(admin|login|content|includes)/i,
  /^\/xmlrpc\.php/i,
  /\.(php|asp|aspx|jsp|cgi)(\/|$|\?)/i,
  /(^|\/)\.(env|git|svn|hg|aws|ssh|htaccess|htpasswd|DS_Store)(\/|$)/i,
  /^\/(phpmyadmin|pma|myadmin|adminer|cgi-bin|vendor\/phpunit|actuator|server-status|_profiler)/i,
  /^\/(config|backup|db|database|dump)\.(json|sql|zip|tar|gz|bak|yml|yaml)$/i,
  /\/etc\/passwd|\.\.%2f|%2e%2e\//i,
];

export function isProbe(pathname: string): boolean {
  // The old WordPress site's uploads are still linked from some pages; those are not probes.
  if (/^\/wp-content\/uploads\//i.test(pathname)) return false;
  return PROBES.some((p) => p.test(pathname));
}
