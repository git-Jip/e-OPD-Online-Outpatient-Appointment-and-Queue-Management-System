# Supabase staging rehearsal handoff

The user approved the staging scope and asked to continue step 4. Read `spec.md`, `design.md`, `plan-1-schema-and-private-storage.md`, and `docs/SUPABASE_MIGRATION_SCOPE.md` before further work.

The Supabase project is `e-opd-staging` (`cvztirltawmexeaymcht`) in Singapore. Its initial read-only query returned zero public tables and no Prisma history. The `e-opd-medical-requests` bucket was created private and empty. The local IPv4 session pooler at `aws-0-ap-southeast-1.pooler.supabase.com:5432` is reachable; direct IPv6 is not. The password must be entered by the user through a hidden prompt, never in chat or a tracked file.

After implementation, request an independent reviewer to inspect the real results against the spec. Do not commit, push, deploy, or copy local data unless separately asked.
