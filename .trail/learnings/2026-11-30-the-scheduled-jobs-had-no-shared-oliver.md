---
title: "The scheduled jobs had no shared secret on Vercel, so the urgent-report escalation never ran in production"
author: Oliver
date: 2026-11-30
branch: feat/word-editor-stories
cost: { minutes: 4, tokens: 34511 }
id: l-9efe9bc6
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/uptime.yml"
  - app/(member)/dashboard/network/join/page.tsx
  - app/(member)/layout.tsx
  - app/actions/auth.ts
  - app/actions/logs.ts
  - app/actions/onboarding.ts
  - app/api/cron/monitor/route.ts
  - app/api/health/route.ts
  - app/api/logs/csp/route.ts
  - app/hub/(community)/logs/page.tsx
---

## Decided
On 30 November 2026 CRON_SECRET (and LOG_HASH_KEY) were added to the Vercel project's Production environment as sensitive values. Before that, every /api/cron/* route answered 401, because the routes refuse to run without the secret: the daily escalation of unanswered urgent reports had never run in production. The same value must be the CRON_SECRET Actions secret on WHRD-Hub/whrdhub-saas for the 10-minute uptime watch.

In the code: app/api/cron/*/route.ts (authorised()), .github/workflows/uptime.yml, vercel.json.

## Tried and ruled out
- Setting the GitHub secret with the local git credential: it is Oliver's personal account, which has read access only on WHRD-Hub/whrdhub-saas (admin on the fork, sautisalama/Sauti, kaara-realty-group and pavani). Repository secrets and Actions settings there need the WHRD-Hub account.
- The agent's preview browser does not share cookies with the T3 standalone browser; signing in there does not sign the agent in.

## Watch out
- Check a cron route on production after changing env vars: `curl -I https://www.whrdhub.org/api/cron/escalate-reports` answering 401 is expected without the header, but the Vercel cron log must show 200.
