# VAJRA Phase 2 — Foundation

This branch starts roadmap Phase 2 from the VAJRA Project Specification (Foundation: repo/environments, database, authentication, MFA, admin access, API structure, and audit baseline).

## What is included in this foundation change

- An additive Supabase/PostgreSQL schema in `database/phase2-foundation.sql` for users, roles, user-role assignments, admin settings, the two service profiles, projects/assets, applications/files, conversations/messages, handoff events, notifications, chatbot knowledge, and audit logs.
- Row-level security is enabled for the new tables. Public reads are limited to published service profiles/projects and clean assets; private application/conversation data is scoped to its client or admins.
- Server-side helper functions support admin and ownership checks.
- Environment variable names are documented in `.env.example`; real secrets must be configured in the hosting environment, never committed.

## Important: not production-ready yet

This is a foundation migration, not a completed authentication implementation. The current production app still contains the legacy proposal interface and unauthenticated proposal API. Do not use it with real client information until the protected VAJRA application replaces those routes and the access tests pass.

The migration is additive and does not drop the legacy proposal tables. This avoids destroying existing data before the replacement application is built and verified. The legacy proposal features will be removed in a later migration when the new application is ready to take over.

## Setup prerequisites

1. Create the Supabase project and confirm its region.
2. Apply `database/phase2-foundation.sql` in the Supabase SQL editor.
3. Configure Supabase Auth to disable public sign-ups. Client accounts should be created through the approved application flow.
4. Confirm the two administrator email addresses. Only those two accounts should receive the `admin` role.
5. Configure MFA as required for administrators in Supabase Auth and verify that protected admin routes reject sessions without a completed second factor.
6. Add Supabase URL/keys and the database connection string as private Vercel environment variables. Never put the service-role key in browser code.

## Decisions still needed

- The two administrator email addresses (the project owner previously said these would be supplied later).
- Supabase project URL/keys and database connection details.
- Confirmed hosting/database region.

No administrator account is seeded by the migration. This is intentional: no email address is guessed and no user is granted admin access by default.

## Verification gate

Before this phase can be marked complete, test:
- Exactly two approved administrator accounts can sign in individually.
- MFA is enforced for both administrators.
- Unapproved accounts cannot access admin APIs or admin data.
- Client users cannot read another client's applications, files, or conversations.
- Public users can read only published service profiles/projects and approved public assets.
- Audit records are generated for privileged changes.
- Database backup and restore are configured and tested.
