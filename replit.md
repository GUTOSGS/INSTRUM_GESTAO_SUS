# SEMUS - Relatórios de Gestão

## Overview
Web application for collecting health management report results by period (Q1, Q2, Q3, RAG) organized by Directives and Objectives. Fixed to year 2025. Features authentication with role-based permissions (ADMIN/EDITOR). Includes a Goals/Metas system with goal templates extracted from a DOCX document, and users can fill in result values per period. Supports an ObjectiveStatus workflow (DRAFT → FINALIZED → REVIEWED) with conference/review page and TXT/PDF exports. Admin users can export all objectives aggregated. Fully mobile-responsive (mobile-first) with PWA support. Autosave with debounce/batch/retry/localStorage backup. Password change with forced change on first login.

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
- **Objective page**: Goals shown as cards with collapsible details on mobile (<768px), full table on desktop; autosave status indicator; "Alterações não salvas" banner
- **Conferencia page**: Card-based result display on mobile, table on desktop
- **Admin exports**: Stacked full-width buttons on mobile with download instruction text; responsive Select controls
- **Touch targets**: All interactive elements minimum 44px (h-11/h-12) on mobile
- **PWA**: manifest.json, apple-mobile-web-app meta tags, theme-color

## Data Model
- **Directives**: Top-level categories (Atenção Básica, MAC, etc.)
- **Objectives**: Belong to directives, each with a code (OBJ1, OBJ2, etc.)
- **Accounts**: Users with hashed passwords, role (ADMIN/EDITOR), mustChangePassword flag, updatedAt
- **Permissions**: Maps EDITOR accounts to objectives they can edit (ADMIN can edit all)
- **GoalTemplates**: Goal rows extracted from DOCX per objective (metaNo, metaDescription, actions, indicator, baseline, planTarget, unitOfMeasure)
- **GoalResults**: User-entered result values per goal template per period (Q1/Q2/Q3/RAG)
- **ObjectiveStatuses**: Status tracking per objective/year (DRAFT/FINALIZED/REVIEWED) with timestamps, who finalized/reviewed, and notes (observações)
- **Entries**: Legacy — results per objective/year/period (retained in DB but no longer used in UI)
- **AuditLog**: Tracks all changes

## Key Files
- `shared/schema.ts` - Drizzle schema and Zod validation (includes changePasswordSchema)
- `shared/config.ts` - REPORT_YEAR constant (2025)
- `server/routes.ts` - API routes with session auth, finalize/unfinalize/review endpoints, TXT/PDF exports, admin exports, change-password
- `server/storage.ts` - Database CRUD operations (includes updateAccountPassword)
- `server/seed.ts` - Initial data: taxonomy, accounts (incl admin, with mustChangePassword=1), permissions, goal templates
- `server/db.ts` - Database connection
- `client/src/lib/auth.tsx` - Auth context provider (includes isAdmin, mustChangePassword)
- `client/src/hooks/use-autosave.ts` - Autosave hook (debounce 900ms, maxWait 10s, retry backoff, localStorage backup)
- `client/src/content/introducao.ts` - Introduction markdown content (RG/RDQA explanation, periods, deadlines)
- `client/src/components/introducao.tsx` - Introduction section component with collapsible accordion, branding logos, markdown rendering
- `client/public/branding/` - Branding images directory (sus.png, semus-varginha.png — upload manually)
- `client/src/pages/home.tsx` - Directives/Objectives listing with Introduction section, search filter, and admin Exportações (dropdown on mobile, tabs on desktop)
- `client/src/pages/admin-exports.tsx` - Admin export panel with summary, filters, TXT/PDF buttons (responsive)
- `client/src/pages/admin-users.tsx` - Admin user management panel with password reset
- `client/src/pages/objective.tsx` - Objective detail with autosave: mobile=cards with collapsible details, desktop=table; save status indicator; restore backup banner
- `client/src/pages/conferencia.tsx` - Conference/review page: mobile=cards, desktop=table
- `client/src/components/header.tsx` - App header with hamburger menu (mobile) / inline (desktop), includes "Trocar senha" button
- `client/src/components/login-modal.tsx` - Login dialog
- `client/src/components/change-password-modal.tsx` - Change password dialog (forced mode for default password users)
- `client/public/manifest.json` - PWA manifest
- `client/index.html` - HTML with PWA meta tags, apple-mobile-web-app, OG tags
- `scripts/extract_goals.mjs` - DOCX parser that extracts goals to data/goals_2025.json
- `data/goals_2025.json` - Extracted goal templates (357 rows across 18 objectives)

## Autosave System
- **Debounce**: 900ms after last change
- **Max wait**: 10s forced flush even during continuous typing
- **Batch**: Only sends dirty deltas to `PUT /api/objectives/:id/goals`
- **Concurrency**: Never 2 simultaneous saves (isSaving/saveQueued pattern)
- **Retry**: Exponential backoff (2s, 5s, 10s, 20s max)
- **Local backup**: localStorage key `draftObjective:<id>:2025` with dirty results/notes
- **Restore**: On page load, if backup exists, shows restore banner
- **Flush on blur**: Fields flush on blur and before finalize
- **Status indicator**: "Tudo salvo" / "Alterações não salvas" / "Salvando…" / "Salvo" / "Falha ao salvar — tentando novamente"

## Password Change
- Users can change password via "Trocar senha" in header menu (optional, not forced)
- Validates: current password correct, new password ≥8 chars, new ≠ current, confirm matches
- Audit log entry on password change

## Admin User Management
- Admin has "Usuários" tab on home page listing all accounts
- Admin can reset any user's password via "Resetar" button
- Reset sets mustChangePassword=1 (informational, not blocking)
- Endpoints: GET /api/admin/accounts, POST /api/admin/reset-password

## API Endpoints
- `POST /api/auth/login` - Login (returns role, mustChangePassword)
- `POST /api/auth/logout` - Logout
- `POST /api/auth/change-password` - Change password (currentPassword, newPassword, confirmPassword)
- `GET /api/me` - Current user info (includes role, mustChangePassword)
- `GET /api/directives` - Full directive/objective tree with canEdit flags (ADMIN sees all editable)
- `GET /api/objectives/:id/goals` - Goal templates, results, objectiveStatus (incl notes)
- `PUT /api/objectives/:id/goals` - Save goal results + notes (returns ok, savedAt, updatedCount)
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
1. **DRAFT** (default): Editing allowed with autosave. User can finalize.
2. **FINALIZED**: Editing locked. User can review, export TXT/PDF, or unfinalize.
3. **REVIEWED**: Editing locked. User can export TXT/PDF or unfinalize.

## Default Credentials
There are no default passwords. Accounts are created without a known password; the first admin password comes from `ADMIN_INITIAL_PASSWORD` (see DEPLOY.md). A password equal to the username is always refused.
- **Admin**: semus_admin (role: ADMIN)
- **Editors**: semus_ab13, semus_ab2, semus_mac123, semus_mac4, semus_mac5, semus_mac6, semus_mac7, semus_mac8, semus_af1, semus_vs124, semus_vs3, semus_vs5, semus_adm1
