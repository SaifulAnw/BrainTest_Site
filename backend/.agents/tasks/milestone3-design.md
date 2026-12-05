# Milestone 3 Design Specification

## Backend Modules

Each new domain follows:

```text
router -> service -> repository -> SQLAlchemy model
```

Planned modules:

- `app/schemas/category.py`
- `app/repositories/category_repo.py`
- `app/services/category_service.py`
- `app/routers/categories.py`
- `app/schemas/question.py`
- `app/repositories/question_repo.py`
- `app/services/question_service.py`
- `app/routers/questions.py`

Assessment assignment should extend the existing assessment schemas/repository/service/router instead of creating duplicate CRUD functionality.

## Suggested Endpoints

Category:

- `GET /api/v1/categories`
- `POST /api/v1/categories`
- `GET /api/v1/categories/{id}`
- `PATCH /api/v1/categories/{id}`
- `DELETE /api/v1/categories/{id}`

Question:

- `GET /api/v1/questions`
- `POST /api/v1/questions`
- `GET /api/v1/questions/{id}`
- `PATCH /api/v1/questions/{id}`
- `DELETE /api/v1/questions/{id}`

Assessment assignment:

- `GET /api/v1/assessments/{id}/questions`
- `PUT /api/v1/assessments/{id}/questions`
- `PATCH /api/v1/assessments/{id}/questions/reorder`
- `DELETE /api/v1/assessments/{id}/questions/{question_id}`

A bulk `PUT` is preferred for transactional assignment; the reorder payload should contain ordered question IDs only.

## Suggested Schemas

- `CategoryCreate`, `CategoryUpdate`, `CategoryResponse`, `CategoryListResponse`
- `QuestionOptionInput/Response`
- `QuestionCreate/Update/Response/ListResponse`
- `AssessmentQuestionResponse`
- `AssessmentQuestionAssignment`
- `AssessmentQuestionReorder`

## Transaction Design

- Category create/update/delete: service delegates repository; delete checks question references before mutation.
- Question create/update: nested option writes occur in one session transaction.
- Question delete: soft-delete in one transaction; do not erase options or historical relationships.
- Assignment replace/reorder: row lock assessment and validate question IDs in one transaction.
- Publish: re-run readiness checks under assessment row lock.

## Frontend Structure

```text
src/features/auth/
src/features/admin/
src/features/categories/
src/features/questions/
src/features/assessments/
src/components/ui/
src/components/layout/
src/lib/
src/router/
src/types/
```

## Frontend Data Flow

- API modules contain endpoint calls only.
- TanStack Query owns server state and invalidation.
- RHF/Zod own form state and validation.
- Protected routes consume auth state and `/auth/me`.
- Raw access tokens are stored in local UI state only after generation and shown once with copy capability.

## Package Planning

Implementation will need:

- `react-hook-form`
- `zod`
- `@hookform/resolvers`
- `lucide-react`
- `recharts` only for real dashboard data where a chart adds value
- shadcn/ui components added incrementally
- Playwright only after implementation and in a separate phase

## Dashboard Metrics

Prefer a dedicated read-only summary endpoint:

- Draft count
- Published count
- Archived count
- Total questions
- Total categories
- Recent assessments

If not approved, dashboard can aggregate assessment list pages, but that is less efficient and less maintainable.

## Migration Decision

No migration is required for category/question/assessment assignment because all core tables exist. A migration is required only if assessments gain an independent category foreign key.

## Phase D Implementation Design

### Backend endpoint contracts

Existing reuse:

- `GET /api/v1/assessments`
- `POST /api/v1/assessments`
- `GET /api/v1/assessments/{id}`
- `PATCH /api/v1/assessments/{id}`
- `DELETE /api/v1/assessments/{id}`
- existing publish/unpublish/archive endpoints
- `GET /api/v1/questions` and `GET /api/v1/questions/{id}`

New Phase D endpoints:

```text
GET    /api/v1/assessments/{id}/questions
POST   /api/v1/assessments/{id}/questions/{question_id}
DELETE /api/v1/assessments/{id}/questions/{question_id}
PATCH  /api/v1/assessments/{id}/questions/reorder
```

Recommended schemas:

- `AssessmentQuestionResponse`: `display_order`, `question: QuestionResponse`
- `AssessmentQuestionListResponse`: `data: AssessmentQuestionResponse[]`
- `AssessmentQuestionReorder`: `question_ids: list[UUID]`, minimum/maximum validation handled in service

The existing `GET /api/v1/questions` should gain optional `is_active: bool | None` filtering. The picker uses `is_active=true`; the normal Question Bank remains backward compatible when omitted.

### Service/repository boundaries

- `AssessmentService` loads the assessment with `get_by_id_for_update()` for assignment mutation operations.
- Draft status is mandatory for add, remove, and reorder. Published/Archived operations return `409` with a lifecycle-specific message.
- `AssessmentRepository.list_questions`, `add_question`, `remove_question`, and `reorder_questions` own SQL and relationship persistence.
- Add validates active/non-deleted question state and uses the unique database constraint for duplicate protection.
- Reorder validates exact coverage and uniqueness, writes normalized display order values, and flushes atomically.
- Existing `get_db()` commits successful operations and rolls back exceptions.

### Frontend structure

```text
src/features/assessments/AssessmentPage.tsx
src/features/assessments/AssessmentFormDialog.tsx
src/features/assessments/AssessmentDetailPage.tsx
src/features/assessments/AssessmentBuilder.tsx
src/features/assessments/AssignedQuestionList.tsx
src/features/assessments/QuestionPicker.tsx
src/features/assessments/AssessmentPreview.tsx
src/lib/assessment-api.ts
src/types/assessment.ts
```

Use a two-column builder: assigned-question list plus available-question picker on large screens. On narrow screens, use stacked sections or a modal picker. Assigned rows show move-up/down, remove, difficulty, points, category name, and preview content. Configuration summary shows status, duration, passing score, question count, total points, and difficulty distribution.

### Reordering decision

No drag-and-drop dependency is planned. Move-up/move-down controls are keyboard accessible and require only existing React/lucide dependencies. A drag-and-drop package may be reconsidered only after approval if direct spatial reorder becomes a required UX enhancement.

### Database impact

No migration. `AssessmentQuestion.display_order` supports ordering and `(assessment_id, question_id)` uniqueness prevents duplicates. A check constraint for contiguous order or an index on `(assessment_id, display_order)` is not required for correctness if reorder normalizes values transactionally. An ordered index may be evaluated later for performance, but is outside this plan.
