import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "@/lib/email/send";
import { pushTo } from "@/lib/alerts";

/**
 * Tell the Hub super administrators (profiles.is_hub_admin) about an outage or an attack:
 * an in-app notification, a push to their devices and, when urgent, an email. Extra addresses
 * for urgent alerts can be listed in MONITORING_ALERT_EMAILS (comma separated).
 * Best effort throughout: an alert that fails must not stop the check that raised it.
 */
export async function alertAdmins(alert: { title: string; body: string; tag: string; urgent?: boolean }) {
  const link = "/hub/logs";
  try {
    const db = createAdminClient();
    const { data } = await db.from("profiles").select("id, email").eq("is_hub_admin", true);
    const admins = (data ?? []) as { id: string; email: string | null }[];
    const ids = admins.map((a) => a.id);
    if (ids.length) {
      await db.from("notifications").insert(ids.map((user_id) => ({
        user_id, type: "platform_alert", title: alert.title, body: alert.body.slice(0, 280), link,
      })));
    }
    await pushTo(ids, { title: alert.title, body: alert.body.slice(0, 180), url: link, tag: alert.tag }).catch(() => 0);

    if (alert.urgent) {
      const extra = (process.env.MONITORING_ALERT_EMAILS ?? "").split(",").map((e) => e.trim()).filter(Boolean);
      const to = [...new Set([...admins.map((a) => a.email).filter((e): e is string => !!e && !e.endsWith(".local")), ...extra])];
      const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
      await Promise.all(to.map((email) => sendMail({
        to: email,
        subject: `[WHRD Hub] ${alert.title}`,
        text: `${alert.body}\n\nSee the platform logs: ${site}${link}`,
        html: `<p>${escape(alert.body)}</p><p><a href="${site}${link}">Open the platform logs</a></p>`,
      })));
    }
  } catch (e) {
    console.error(`[logs] alert "${alert.title}" not delivered:`, (e as Error).message);
  }
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
