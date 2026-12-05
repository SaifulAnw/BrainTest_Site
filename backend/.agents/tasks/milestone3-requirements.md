# Milestone 3 Requirements Specification

## Functional Requirements

### R1 — Admin Shell
- All management routes require an authenticated active admin.
- Protected routes redirect unauthenticated users to login.
- Logout revokes M2 token state and redirects to login.
- Dashboard statistics must come from API data.

### R2 — Categories
- Create, edit, list, search, paginate, and delete categories.
- Name is required and unique.
- Deleting a category referenced by questions returns 409 unless explicitly migrated to SET NULL.

### R3 — Questions
- Single-choice questions only.
- Required question text and 1+ points.
- Optional description, image URL, category, and explanation.
- Difficulty is restricted to `easy`, `medium`, or `hard`.
- At least two options are required and exactly one option is correct.
- Options have stable display order.
- Delete is soft-delete; assigned historical records remain protected.

### R4 — Assessment Assignment
- Add/remove active questions from draft assessments.
- Unique assignment constraint is preserved.
- Reorder assignment transactionally.
- Publish requires at least one valid active assigned question.
- Existing M2 publish validation remains authoritative.
- No per-assignment point override unless an approved migration adds it.

### R5 — Lifecycle and Tokens
- Reuse existing M2 lifecycle endpoints.
- Deletion/archival actions require confirmation.
- Existing status-transition rules must remain unchanged.
- Raw access token appears only in generation response.

## API Requirements

- Pydantic validation for every write payload.
- 401/403 for authentication and authorization failures.
- 404 for missing resources.
- 409 for duplicate/conflict relationships.
- 422 for domain validation and invalid filters.
- Pagination uses `page`, `per_page`, and total plus deterministic ordering.

## Security Requirements

- Admin-only category/question/assignment mutations.
- Never expose correct-answer fields on future participant endpoints.
- Do not expose raw access tokens in list/toggle responses.
- Use parameterized SQLAlchemy queries and server-side authorization.

## UI Requirements

- Responsive sidebar and route layout.
- Accessible dialogs, forms, tables, dropdowns, and confirmations.
- Loading skeletons, empty states, and actionable API errors.
- No fake dashboard values or dead controls.

## Phase D Requirements

### D1 — Assessment Management

- `R-D1-1`: The frontend provides an assessment list with search, status filtering, pagination, loading, empty, error, success, and mutation states.
- `R-D1-2`: Administrators can create and edit assessment metadata using existing assessment API validation rules.
- `R-D1-3`: The assessment detail/editor displays persisted server state and lifecycle status.
- `R-D1-4`: Draft assessments follow existing delete behavior; Published and Archived assessments remain protected by existing backend lifecycle rules.
- `R-D1-5`: Assessment navigation and routes are integrated into the protected admin layout.

### D2 — Question Assignment

- `R-D2-1`: Available questions are browsed with existing search, category, difficulty, and pagination capabilities.
- `R-D2-2`: Only active, non-deleted questions can be assigned.
- `R-D2-3`: Add/remove operations persist immediately to `assessment_questions`.
- `R-D2-4`: Duplicate `(assessment_id, question_id)` assignments return `409 CONFLICT`.
- `R-D2-5`: Assignment mutations are permitted only for Draft assessments and are rejected at the backend service layer for Published or Archived assessments.
- `R-D2-6`: Assigned questions are displayed separately from available questions and include difficulty, points, category, and active status where available.

### D3 — Builder and Ordering

- `R-D3-1`: The builder displays assigned questions in persisted `display_order`.
- `R-D3-2`: Administrators can move assigned questions up or down and persist the final order.
- `R-D3-3`: Reorder payloads must contain exactly one of every assigned question ID and no duplicates.
- `R-D3-4`: Display order is normalized to contiguous zero-based values.
- `R-D3-5`: Total question count and total points are calculated from persisted assigned-question data.
- `R-D3-6`: The builder shows publish-readiness errors and never claims readiness before backend publish validation succeeds.
- `R-D3-7`: Refresh reloads both metadata and assignments from the backend.

### Phase D Acceptance Criteria

- A Draft assessment can be created, opened, assigned active questions, reordered, and updated through real API calls.
- Assigned questions cannot be duplicated.
- Removing an assignment does not delete the Question or its historical snapshots.
- Published and Archived assessments reject assignment mutation with `409`.
- Reorder operations remain stable across refresh and renormalize order to contiguous values.
- The frontend never exposes correct-answer controls as a participant-facing API; only existing admin Question Bank responses are used.
- No assessment category or per-assessment points override is introduced.
