# VAJRA — Digital Services Website & Client Workspace

The VAJRA product scope is defined by the project specification PDF. The target product has two service profiles (Web Development and Cybersecurity), a curated project portfolio, secure two-admin workspace, client applications, private conversations, and a FAQ chatbot with human handoff.

## Current development status

- Production currently still serves the legacy proposal portal. It is not the completed VAJRA application and must not be used with real client data.
- Roadmap Phase 2 (Foundation) is being developed on branch `phase2-foundation`.
- The additive database foundation is in `database/phase2-foundation.sql`.
- Setup notes and remaining prerequisites are in `docs/phase-2-foundation.md`.
- The migration does not delete legacy tables or data. Legacy proposal screens/API will be removed only as the replacement VAJRA workflows are implemented and verified.

## Technology

- Node.js 20+
- Express API
- Supabase Auth and PostgreSQL (planned foundation)
- Vanilla HTML, CSS, and JavaScript frontend

## Environment

Copy `.env.example` to `.env` for local development. Configure real values only in local environment files or Vercel environment settings. Never commit secrets. The service-role key must remain server-only and must never be sent to browser code.

## Roadmap

Implementation follows the PDF's numbered phases: 0 Discovery, 1 UX & visual design, 2 Foundation, 3 Public website, 4 Project CMS, 5 Applications & portal, 6 Chat & handoff, 7 Notifications, 8 QA & hardening, and 9 Launch & support.

## Security warning

The currently deployed legacy application has unauthenticated proposal API routes. Do not enter real customer or confidential information until the new authenticated application replaces those routes and its security acceptance tests pass.
