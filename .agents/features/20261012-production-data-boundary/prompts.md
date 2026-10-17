# Prompts: Production data boundary and fictional pilot

## Migration roadmap from the current state (2026-10-12)

The completed Supabase **staging** rehearsal is the starting point, not work to
repeat. Staging has the reviewed schema, system roles, a private medical-document
bucket, and fictional Patient, personnel, appointment, queue, SMS, and document
trial evidence. No local operational rows or medical files were copied. The
recorded Doctor sign-in error and different-Doctor Secretary denial are still
open checks; staging evidence does not certify a new pilot database or public
deployment.

1. **Close the two relevant staging gaps.** Finish the existing access-reliability
   and medical-document follow-ups: diagnose the intermittent Doctor sign-in
   failure, and prove that the Secretary cannot read or change another Doctor's
   request. Use focused checks against disposable accounts; do not replay all
   five role walkthroughs. Stop a public pilot if the sign-in failure remains
   unexplained or the access boundary fails.
2. **Restrict entry to the fictional pilot.** Approve and implement
   [Plan 1](plan-1-pilot-access.md), including its independently checked design.
   Deny unlisted Clerk identities at the server before account creation or
   protected access, and hide direct patient sign-up in pilot mode. Prove an
   allowed account works and an unlisted account is refused.
3. **Disable real delivery and charges.** Approve and implement
   [Plan 2](plan-2-disable-live-integrations.md). Prove pilot mode sends no
   PhilSMS text or Clerk invitation, creates no PayMongo checkout, and refuses
   startup with live delivery or payment credentials.
4. **Prepare a fresh pilot database.** With separate authorization for the exact
   hosted target, implement [Plan 3](plan-3-isolated-pilot-data.md): verify its
   identity, TLS certificate, migration history, and empty operational state;
   apply the reviewed schema and system-only seed; create private Storage; and
   add one clearly fictional Patient profile. Copy no local or staging rows,
   documents, identity links, or delivery records. Prove an independent backup
   restore and keep this project separate from any future real-clinic database.
5. **Review the pilot as a new environment.** Recheck only the new risks:
   allowlisted versus unlisted access, blocked direct sign-up, disabled outbound
   services, private bucket settings, fresh-target migration and backup recovery,
   and zero unexpected operational rows. Reuse earlier staging role-flow evidence
   where the code and behavior are unchanged. Record a go/no-go result with any
   unresolved defects.
6. **Plan and approve public hosting separately.** The three plans stop before
   deployment. A later hosting plan must choose the frontend and backend hosts,
   configure HTTPS and domains, a distinct Clerk application and allowed origins,
   server-only secrets, logging, recovery, and public privacy information. Expose
   a restricted fictional pilot URL only after those checks and deployment
   approval; do not treat a working local `5175` app as a deployed service.
7. **Keep real-clinic migration as a separate decision.** An authorized hospital
   representative must approve the authoritative source and the disposition of
   active appointments, bills, records, and files. Only then write and review a
   separate real-data mapping, backup, cutover, and rollback plan. Never promote
   fictional pilot data to real-clinic production.

Steps 2-4 have detailed plans but still await plan approval. Steps 6-7 are
future planning gates, not authorization to deploy or transfer hospital data.

Run in order. Each implementation begins only after its plan is approved. Use a separate independent review before proceeding to the next plan. These prompts do not authorize hosted writes, deployment, commit, or push by themselves.

## Plan 1: Restrict pilot access

```text
Run scripts/sdd-doctor.ps1 -Feature 20261012-production-data-boundary -AllowProjectTemplate, record its result, then use /sdd-implement .agents/features/20261012-production-data-boundary/plan-1-pilot-access.md. Write and review the required design.md before code. Use a verified disposable local database and test Clerk identities; do not expose a public URL.
```

Then request independent review:

```text
/sdd-review .agents/features/20261012-production-data-boundary/plan-1-pilot-access.md
```

## Plan 2: Keep pilot delivery and payments off

```text
After Plan 1 passes independent review, use /sdd-implement .agents/features/20261012-production-data-boundary/plan-2-disable-live-integrations.md. Verify no real provider call and preserve normal-mode behavior.
```

Then request independent review:

```text
/sdd-review .agents/features/20261012-production-data-boundary/plan-2-disable-live-integrations.md
```

## Plan 3: Prepare isolated fictional pilot data

```text
After Plans 1 and 2 pass independent review, request explicit authorization for the exact new pilot Supabase project and any hosted write. Then use /sdd-implement .agents/features/20261012-production-data-boundary/plan-3-isolated-pilot-data.md. Stop if Supabase requires payment, the target is not empty, or TLS identity fails. Do not deploy a public URL.
```

Then request independent review:

```text
/sdd-review .agents/features/20261012-production-data-boundary/plan-3-isolated-pilot-data.md
```

After a plan passes review, use `/sdd-ship` only if the user asks to commit. Public deployment and real-clinic cutover need separate decisions.
