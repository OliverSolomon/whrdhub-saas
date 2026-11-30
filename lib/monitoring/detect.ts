import { createAdminClient } from "@/lib/supabase/admin";
import { recordEvent } from "./events";
import { alertAdmins } from "./alert";

/**
 * Attack detection. Individual security events (a failed sign-in, a rate limit hit, a probe for
 * /wp-admin, a blocked script) are normal in small numbers. These rules look at the last
 * WINDOW minutes and raise one "attack" event, and one alert, when a pattern crosses a line.
 * The thresholds are deliberately conservative for a site of this size; adjust them here.
 */

const WINDOW_MINUTES = 15;

interface Rule {
  id: string;
  title: string;
  /** Which security events count, by source. */
  sources: string[];
  /** Total hits in the window that make it an attack. */
  hits: number;
  /** Or: this many different addresses in the window (a spread-out attack). */
  addresses?: number;
  advice: string;
}

export const RULES: Rule[] = [
  {
    id: "password-guessing",
    title: "Possible password-guessing attack",
    sources: ["sign-in"],
    hits: 40,
    addresses: 10,
    advice: "Many failed sign-ins. Check whether one account is targeted; sign-in limits are already slowing them down.",
  },
  {
    id: "flood",
    title: "Possible flood of requests",
    sources: ["rate-limit"],
    hits: 60,
    addresses: 15,
    advice: "Many requests turned away by the rate limits. If it continues, turn on the Vercel Firewall's attack mode.",
  },
  {
    id: "scanning",
    title: "Someone is scanning the site for weaknesses",
    sources: ["scanner"],
    hits: 80,
    advice: "Requests for paths this site does not have (/wp-admin, .env, .php). They are refused; block the addresses in the Vercel Firewall if it continues.",
  },
  {
    id: "script-injection",
    title: "Blocked attempts to run outside scripts",
    sources: ["csp"],
    hits: 25,
    advice: "Browsers refused scripts the site did not send. It can be a browser extension, or someone trying to inject code; look at the blocked addresses.",
  },
  {
    id: "report-flood",
    title: "Unusual burst of report submissions",
    sources: ["report-limit"],
    hits: 15,
    advice: "Report submissions are being turned away by the limit. Check the latest reports for spam.",
  },
];

interface Row { source: string; hits: number; ip_hash: string | null }

/** Look for attacks in the recent security events. Returns the rules that fired. */
export async function detectAttacks(): Promise<{ id: string; title: string; hits: number; addresses: number }[]> {
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
  let rows: Row[] = [];
  try {
    const { data, error } = await createAdminClient()
      .from("platform_events")
      .select("source, hits, ip_hash")
      .eq("kind", "security")
      .gte("last_seen_at", since)
      .limit(5000);
    if (error) throw error;
    rows = (data ?? []) as Row[];
  } catch (e) {
    console.error("[logs] attack detection could not read events:", (e as Error).message);
    return [];
  }

  const fired: { id: string; title: string; hits: number; addresses: number }[] = [];
  for (const rule of RULES) {
    const matching = rows.filter((r) => rule.sources.includes(r.source));
    const hits = matching.reduce((n, r) => n + (r.hits ?? 1), 0);
    const addresses = new Set(matching.map((r) => r.ip_hash).filter(Boolean)).size;
    if (hits < rule.hits && !(rule.addresses && addresses >= rule.addresses)) continue;
    fired.push({ id: rule.id, title: rule.title, hits, addresses });
    const recorded = await recordEvent({
      kind: "security",
      severity: "critical",
      source: "attack",
      message: `${rule.title}: ${hits} events from ${addresses} address${addresses === 1 ? "" : "es"} in ${WINDOW_MINUTES} minutes.`,
      detail: { rule: rule.id, hits, addresses, advice: rule.advice },
      fingerprint: `attack:${rule.id}`,
      dedupeSeconds: 60 * 60,
    });
    // One alert per attack: repeats within the hour fold into the same event.
    if (recorded?.isNew) {
      await alertAdmins({ title: rule.title, body: `${hits} events from ${addresses} address${addresses === 1 ? "" : "es"} in ${WINDOW_MINUTES} minutes. ${rule.advice}`, tag: `attack-${rule.id}`, urgent: true });
    }
  }
  return fired;
}
