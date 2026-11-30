# BrainTest — Milestone 3 Planning Report

## 1. Current Architecture Summary

BrainTest uses a modular monolith: React/Vite frontend, FastAPI async backend, SQLAlchemy/PostgreSQL persistence, and Alembic migrations. The API prefix is `/api/v1`. Existing protected routes use the bearer access-token dependency. Backend code follows router → service → repository → model organization.

Milestone 2 provides authentication, assessment CRUD/lifecycle, access-token management, and publish readiness checks.

## 2. Existing Frontend State

The frontend is only a health-check screen. It has React Router, TanStack Query, Axios, Tailwind, Vite, TypeScript, and Vitest, but no reusable admin shell or feature components. The `apiClient` adds `access_token` automatically and removes it on HTTP 401.

Missing declared dependencies include shadcn/ui primitives, React Hook Form, Zod, Recharts, Lucide, and Playwright. shadcn-style components can be implemented in existing structure without a runtime dependency, but RHF/Zod and icons/chart packages require package additions during implementation.

## 3. Existing Backend API Inventory

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `GET/POST /api/v1/assessments`
- `GET/PATCH/DELETE /api/v1/assessments/{id}`
- `POST /api/v1/assessments/{id}/publish|unpublish|archive`
- `GET/POST /api/v1/assessments/{id}/tokens`
- `PATCH/DELETE /api/v1/assessments/{id}/tokens/{tid}`
- `GET /api/v1/health` and `/health/db`

No category or question endpoints currently exist.

## 4. Missing Backend API Inventory

- Category CRUD and pagination/search.
- Question CRUD and preview.
- Question option create/update/delete as part of question writes.
- Assessment question listing and assignment.
- Transactional assessment-question replacement.
- Display-order reorder endpoint.
- Relationship-safe category and question deletion.
- Dashboard aggregate endpoint is optional if the frontend can combine existing assessment queries, but a dedicated summary endpoint would be better for maintainability and avoid multiple unbounded requests.

## 5. Database Changes

Core Category, Question, QuestionOption, and AssessmentQuestion tables already exist. No schema migration is strictly required for category, question, or assignment CRUD.

Important model decisions:

- Questions are single-choice; payloads must contain at least two options and exactly one correct option.
- Question deletion should use soft delete to preserve historical attempts.
- Category deletion should be relationship-safe. A 409 is preferred if active questions reference it; a separate migration could change `questions.category_id` to `ON DELETE SET NULL`, but that is not necessary for a safe 409 policy.
- AssessmentQuestion already has a unique `(assessment_id, question_id)` constraint and `display_order`.
- Per-assessment point overrides are unsupported because no column exists. Milestone 3 should use the question's existing `points` field.
- Assessment category was not found in `assessments` or the migration. It should not be inferred from the question category. If the UI must assign a category to an assessment itself, a migration for `category_id` and model/schema changes are required and need approval.

## 6. Requirements Specification

### M3.1 Admin Shell

- Login route and protected admin routes.
- Sidebar, profile, logout, responsive layout.
- Dashboard metrics derived from actual assessment list data or a summary endpoint.
- Recent assessments, quick actions, loading, empty, and error states.

### M3.2 Categories

- Name and optional description.
- Search and pagination.
- Duplicate names return 409.
- Delete blocked with 409 when questions reference the category.

### M3.3 Questions

- Question text, optional description/image URL/explanation.
- Category, difficulty, points, active/deleted state.
- 2+ ordered options with exactly one correct answer.
- Admin-only CRUD and preview.
- Never expose correct answers through participant endpoints (none exist yet).

### M3.4 Assessment Builder

- Existing assessment fields remain authoritative.
- Question picker filters active/non-deleted questions.
- Assignment preserves unique relationships and display order.
- Reorder uses one transactional operation.
- Publish checks duration, availability, active questions, and question_count.
- No per-assignment point override unless a migration is separately approved.

### M3.5 Lifecycle and Tokens

- Reuse existing M2 endpoints.
- Confirmation dialogs for publish/archive/delete.
- Raw token only in generation response; list/toggle use masked response.
- UI handles expiration and active status.

## 7. Design Specification

Backend:

- New `categories.py` and `questions.py` schema/repository/service/router modules, following M2 conventions.
- Extend assessment repository/service/router for assignment operations.
- Use Pydantic schemas for options and nested question writes.
- Use `flush/refresh` repository operations and one service-level transaction boundary; FastAPI `get_db` commits on success and rolls back on exceptions.
- Use row locks or unique constraints for concurrent assignment/reorder operations where necessary.
- Add deterministic ordering by names, created dates, or display order.

Frontend:

- Add auth store/context and protected-route wrapper.
- Add API modules for auth/categories/questions/assessments/dashboard.
- Add TanStack Query hooks and key invalidation.
- Add layout, sidebar, topbar, form dialog, table, pagination, status badges, confirmation dialog, and empty/loading/error primitives.
- Add RHF/Zod after package setup for repeatable form validation.
- Use Axios existing client and not a duplicate HTTP client.

## 8. Implementation Task Breakdown

Phase A: Shell and auth foundation.
Phase B: Category backend and UI.
Phase C: Question backend and UI.
Phase D: Assessment assignment backend and builder UI.
Phase E: Lifecycle and token UI.
Phase F: Testing and CI polish.

## 9. Dependencies

A depends on existing auth M2.
B should precede C because questions require category assignment.
C should precede D because assignment needs question records.
D should precede final publish/lifecycle UI validation.
E can reuse M2 endpoints and should follow stable assessment detail APIs.
F follows all implementation phases.

## 10. Testing Strategy

Backend:

- Category duplicate/delete/search/pagination/authorization.
- Question option exactly-one-correct validation and category/difficulty constraints.
- Soft-delete behavior.
- Assignment uniqueness, remove, reorder, transaction rollback, and publish readiness.
- Authorization on every protected endpoint.

Frontend:

- Protected-route behavior.
- Form validation and API error mapping.
- Loading/empty/error states.
- Category and question CRUD.
- Assignment and reorder interactions.
- Lifecycle confirmation and token raw-token display rules.

Integration:

- Admin creates category → question with options → assessment → assignment → publish → token.

## 11. Risk Assessment

High: Ambiguous assessment category requirement can cause an unnecessary schema change.
High: Question payload correct-answer design must prevent exposing options/correctness outside admin endpoints.
High: Transactional reorder and assignment conflicts need explicit locking/constraint handling.
Medium: Frontend package gap for the stated stack.
Medium: Dashboard metrics may become inconsistent without a dedicated summary endpoint.
Low: Current frontend has no reusable components, so initial shell setup is necessary.

## 12. Recommended Implementation Sequence

1. Add/confirm M3 API contracts and assessment-category decision.
2. Implement Category management backend.
3. Implement Question bank backend.
4. Implement assessment-question assignment backend.
5. Build admin shell/auth foundation.
6. Build category and question UI.
7. Build assessment builder and lifecycle/token UI.
8. Add backend/frontend/integration tests and CI checks.

No implementation is authorized in this planning phase.
