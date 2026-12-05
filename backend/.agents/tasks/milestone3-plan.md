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

## 13. Phase D — Assessment Builder Addendum

### D1 — Assessment Management

- Add `/admin/assessments` list, `/admin/assessments/new`, and `/admin/assessments/:id` detail/editor routes.
- Reuse `assessmentApi`, the existing paginated assessment list, title search, status filtering, create, get, patch, delete, and lifecycle endpoints.
- The list will show Draft, Published, and Archived states, pagination, loading, empty, error, success, and mutation feedback.
- Draft metadata edits remain allowed. Published metadata edits remain governed by existing M2 service behavior. Archived metadata updates remain prohibited. Published and Archived deletion remain prohibited.
- D1 does not add lifecycle or access-token UI outside the existing M2 scope.

### D2 — Question Assignment

- Add an assessment detail/assignment view that queries assigned questions and paginated active/non-deleted Question Bank questions.
- Reuse `GET /api/v1/questions` with an optional active-only filter for available questions.
- Add individual assignment and removal operations:
  - `POST /api/v1/assessments/{id}/questions/{question_id}`
  - `DELETE /api/v1/assessments/{id}/questions/{question_id}`
- Assignment endpoints enforce `assessment.status == "draft"` in the service layer. Existing Published/Archived protections are not bypassed in the UI or repository.
- The repository validates assessment and question existence, excludes deleted questions, requires `is_active=true`, and rejects duplicate assignments as `409`.
- D2 does not modify assessment lifecycle, create snapshots, or alter assessment points.

### D3 — Assessment Builder and Ordering

- Display assigned questions by `display_order` and provide accessible move-up/move-down controls.
- Add `PATCH /api/v1/assessments/{id}/questions/reorder` with an ordered list of assigned question IDs.
- The reorder operation locks the assessment and validates that every submitted ID is unique and belongs to the same assessment exactly once.
- Renormalize `display_order` to `0..n-1` in one database transaction.
- Show question count, total points from the question's current `points`, difficulty distribution, and publish-readiness feedback.
- Refresh the builder from persisted data after every mutation. No drag state should be treated as persisted until the reorder request succeeds.
- No drag-and-drop dependency is required for the first implementation. Native HTML buttons provide an accessible, testable ordering workflow.

### Database and API Impact

- No migration is required. `assessment_questions` already provides a unique `(assessment_id, question_id)` constraint and `display_order`.
- Phase D requires assignment listing and mutation endpoints because no assignment APIs currently exist.
- Reuse existing assessment detail and Question Bank list APIs rather than duplicating CRUD or adding a separate assessment snapshot model.
- Assignments keep question-owned points and content; no per-assessment points override or category field is introduced.

### Architectural Decisions

- Put Draft lifecycle checks in `AssessmentService` or a dedicated assessment-builder service; repositories verify relationships and persistence only.
- Use `with_for_update()` on the assessment and assignment rows for supported transactional operations.
- Return assigned question records with nested `QuestionResponse` data and `display_order`.
- Return clear `409 CONFLICT` responses for lifecycle conflicts, duplicate assignments, and invalid relationship operations; use `404` for missing assessment/question relationships and `422` for malformed reorder payloads.
- Use TanStack Query for server state and invalidate both assessment detail and question assignment queries after mutations.
- Use RHF/Zod for assessment metadata and use simple controlled query state for builder selection and ordering.

### Testing Checkpoints

- D1: assessment CRUD, search, status filter, pagination, lifecycle delete behavior, loading/empty/error/mutation states.
- D2: add/remove, duplicate assignment, invalid or inactive/deleted question, Draft-only restriction, and refresh persistence.
- D3: reorder payload validation, stable zero-based order, transaction rollback, refresh consistency, totals, and publish readiness feedback.

### Risks and Mitigations

- **Published/Archived mutation risk:** reject assignment mutations in backend service for status != Draft and hide mutation controls in the UI.
- **Concurrent assignment/reorder risk:** row locks plus database uniqueness; stale UI payloads receive a conflict or validation response.
- **Incorrect totals:** calculate total points only from the live question `points`; never store a second points value.
- **Stale assignment cache:** invalidate assessment detail, assigned-question, and Question Bank availability queries after successful mutations.
- **Performance:** paginate available questions and load assigned questions with a join rather than issuing one request per question.
- **Ordering gaps:** renormalize display order for every reorder operation and enforce exact ID coverage.
