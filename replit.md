# SEMUS - Relatórios de Gestão

## Overview
Web application for collecting health management report results by period (Q1, Q2, Q3, RAG) organized by Directives and Objectives. Fixed to year 2025. Features authentication with role-based permissions for editing specific objectives. Includes a Goals/Metas system where each objective has goal templates extracted from a DOCX document, and users can fill in result values per period.

## Architecture
- **Frontend**: React + Vite + TypeScript + Tailwind CSS + shadcn/ui
- **Backend**: Express.js + TypeScript
- **Database**: PostgreSQL via Drizzle ORM
- **Authentication**: Cookie-based sessions with bcrypt password hashing
- **Routing**: wouter (frontend), Express (backend)

## Data Model
- **Directives**: Top-level categories (Atenção Básica, MAC, etc.)
- **Objectives**: Belong to directives, each with a code (OBJ1, OBJ2, etc.)
- **Accounts**: Users with hashed passwords
- **Permissions**: Maps accounts to objectives they can edit
- **Entries**: Results per objective/year/period with status, resultado, evidencias, observacoes
- **GoalTemplates**: Goal rows extracted from DOCX per objective (metaNo, metaDescription, actions, indicator, baseline, planTarget, unitOfMeasure)
- **GoalResults**: User-entered result values per goal template per period (Q1/Q2/Q3/RAG)
- **AuditLog**: Tracks all changes

## Key Files
- `shared/schema.ts` - Drizzle schema and Zod validation
- `shared/config.ts` - REPORT_YEAR constant (2025)
- `server/routes.ts` - API routes with session auth
- `server/storage.ts` - Database CRUD operations
- `server/seed.ts` - Initial data: taxonomy, accounts, permissions, goal templates
- `server/db.ts` - Database connection
- `client/src/lib/auth.tsx` - Auth context provider
- `client/src/pages/home.tsx` - Directives/Objectives listing
- `client/src/pages/objective.tsx` - Objective detail with goals table and period tabs
- `client/src/components/header.tsx` - App header with login/logout
- `client/src/components/login-modal.tsx` - Login dialog
- `scripts/extract_goals.mjs` - DOCX parser that extracts goals to data/goals_2025.json
- `data/goals_2025.json` - Extracted goal templates (357 rows across 18 objectives)

## API Endpoints
- `POST /api/auth/login` - Login with username/password
- `POST /api/auth/logout` - Logout
- `GET /api/me` - Current user info
- `GET /api/directives` - Full directive/objective tree with canEdit flags
- `GET /api/objectives/:id/entries?year=YYYY` - Entries for objective
- `PUT /api/objectives/:id/entries/:period?year=YYYY` - Upsert entry
- `GET /api/objectives/:id/goals` - Goal templates and results for objective
- `PUT /api/objectives/:id/goals` - Save goal result values (batch update)

## Default Credentials
All accounts use password: `saude123`
Accounts: semus_ab13, semus_ab2, semus_mac123, semus_mac4, semus_mac5, semus_mac6, semus_mac7, semus_mac8, semus_af1, semus_vs124, semus_vs3, semus_vs5, semus_adm1
