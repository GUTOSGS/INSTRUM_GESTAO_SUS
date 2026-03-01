# SEMUS - Relatórios de Gestão

## Overview
Web application for collecting health management report results by period (Q1, Q2, Q3, RAG) organized by Directives and Objectives. Fixed to year 2025. Features authentication with role-based permissions (ADMIN/EDITOR). Includes a Goals/Metas system with goal templates extracted from a DOCX document, and users can fill in result values per period. Supports an ObjectiveStatus workflow (DRAFT → FINALIZED → REVIEWED) with conference/review page and TXT/PDF exports. Admin users can export all objectives aggregated. Fully mobile-responsive (mobile-first) with PWA support.

## Architecture
- **Frontend**: React + Vite + TypeScript + Tailwind CSS + shadcn/ui
- **Backend**: Express.js + TypeScript
- **Database**: PostgreSQL via Drizzle ORM
- **Authentication**: Cookie-based sessions with bcrypt password hashing
- **Routing**: wouter (frontend), Express (backend)
- **PDF Export**: pdfkit
- **PWA**: manifest.json + meta tags for Add to Home Screen

## Mobile-First Design
- **Header**: Compact topbar; hamburger menu (Sheet) on mobile when logged in, inline user info on desktop
- **Home page**: Search/filter input; objectives as single-column stacked cards on mobile, 2-3 column grid on desktop; admin tabs use Select dropdown on mobile, horizontal Tabs on desktop
- **Objective page**: Goals shown as cards with collapsible details on mobile (<768px), full table on desktop; FAB save button on mobile when unsaved changes exist; "Alterações não salvas" banner; full-width action buttons on mobile
- **Conferencia page**: Card-based result display on mobile, table on desktop
- **Admin exports**: Stacked full-width buttons on mobile with download instruction text; responsive Select controls
- **Touch targets**: All interactive elements minimum 44px (h-11/h-12) on mobile
- **PWA**: manifest.json, apple-mobile-web-app meta tags, theme-color

## Data Model
- **Directives**: Top-level categories (Atenção Básica, MAC, etc.)
- **Objectives**: Belong to directives, each with a code (OBJ1, OBJ2, etc.)
- **Accounts**: Users with hashed passwords and role (ADMIN/EDITOR)
- **Permissions**: Maps EDITOR accounts to objectives they can edit (ADMIN can edit all)
- **GoalTemplates**: Goal rows extracted from DOCX per objective (metaNo, metaDescription, actions, indicator, baseline, planTarget, unitOfMeasure)
- **GoalResults**: User-entered result values per goal template per period (Q1/Q2/Q3/RAG)
- **ObjectiveStatuses**: Status tracking per objective/year (DRAFT/FINALIZED/REVIEWED) with timestamps, who finalized/reviewed, and notes (observações)
- **Entries**: Legacy — results per objective/year/period (retained in DB but no longer used in UI)
- **AuditLog**: Tracks all changes

## Key Files
- `shared/schema.ts` - Drizzle schema and Zod validation
- `shared/config.ts` - REPORT_YEAR constant (2025)
- `server/routes.ts` - API routes with session auth, finalize/unfinalize/review endpoints, TXT/PDF exports, admin exports
- `server/storage.ts` - Database CRUD operations
- `server/seed.ts` - Initial data: taxonomy, accounts (incl admin), permissions, goal templates
- `server/db.ts` - Database connection
- `client/src/lib/auth.tsx` - Auth context provider (includes isAdmin)
- `client/src/pages/home.tsx` - Directives/Objectives listing with search filter and admin Exportações (dropdown on mobile, tabs on desktop)
- `client/src/pages/admin-exports.tsx` - Admin export panel with summary, filters, TXT/PDF buttons (responsive)
- `client/src/pages/objective.tsx` - Objective detail: mobile=cards with collapsible details, desktop=table; FAB save, unsaved indicator
- `client/src/pages/conferencia.tsx` - Conference/review page: mobile=cards, desktop=table
- `client/src/components/header.tsx` - App header with hamburger menu (mobile) / inline (desktop)
- `client/src/components/login-modal.tsx` - Login dialog
- `client/public/manifest.json` - PWA manifest
- `client/index.html` - HTML with PWA meta tags, apple-mobile-web-app, OG tags
- `scripts/extract_goals.mjs` - DOCX parser that extracts goals to data/goals_2025.json
- `data/goals_2025.json` - Extracted goal templates (357 rows across 18 objectives)

## API Endpoints
- `POST /api/auth/login` - Login (returns role)
- `POST /api/auth/logout` - Logout
- `GET /api/me` - Current user info (includes role)
- `GET /api/directives` - Full directive/objective tree with canEdit flags (ADMIN sees all editable)
- `GET /api/objectives/:id/goals` - Goal templates, results, objectiveStatus (incl notes)
- `PUT /api/objectives/:id/goals` - Save goal results + notes (locked if FINALIZED/REVIEWED)
- `PUT /api/objectives/:id/notes` - Save notes only
- `GET /api/objectives/:id/status` - Current objective status + notes
- `POST /api/objectives/:id/finalize` - Finalize objective (locks editing)
- `POST /api/objectives/:id/unfinalize` - Revert to DRAFT
- `POST /api/objectives/:id/review` - Mark as reviewed (requires FINALIZED)
- `GET /api/objectives/:id/export/txt` - Export as TXT (requires FINALIZED/REVIEWED)
- `GET /api/objectives/:id/export/pdf` - Export as PDF (requires FINALIZED/REVIEWED)
- `GET /api/admin/summary` - Admin summary (objective counts by status)
- `GET /api/admin/export/txt?includeDraft=0|1&mode=full|period&period=Q1|Q2|Q3|RAG` - Admin aggregated TXT export
- `GET /api/admin/export/pdf?includeDraft=0|1&mode=full|period&period=Q1|Q2|Q3|RAG` - Admin aggregated PDF export

## ObjectiveStatus Workflow
1. **DRAFT** (default): Editing allowed. User can finalize.
2. **FINALIZED**: Editing locked. User can review, export TXT/PDF, or unfinalize.
3. **REVIEWED**: Editing locked. User can export TXT/PDF or unfinalize.

## Default Credentials
All accounts use password: `saude123`
- **Admin**: semus_admin (role: ADMIN)
- **Editors**: semus_ab13, semus_ab2, semus_mac123, semus_mac4, semus_mac5, semus_mac6, semus_mac7, semus_mac8, semus_af1, semus_vs124, semus_vs3, semus_vs5, semus_adm1
