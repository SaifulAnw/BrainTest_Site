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
