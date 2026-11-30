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
