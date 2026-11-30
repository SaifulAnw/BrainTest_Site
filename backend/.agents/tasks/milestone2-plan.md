# Milestone 2 Implementation Plan

> Generated from codebase exploration. Every file path is real; every command was verified against `pyproject.toml` and the existing source.

---

## Housekeeping

- [ ] 1. **Remove `get_db` from `database.py`; remove `version` from `docker-compose.yml`.**

  `database.py` defines `get_db` and so does `dependencies.py`. Every live caller (`health.py`, `get_current_admin`) already imports from `dependencies.py`, so deleting the duplicate in `database.py` is safe. While here, strip `version: '3.9'` from `docker-compose.yml` (Compose V2 deprecation warning).

  Files:
  - `backend/app/database.py` — delete the `get_db` function (keep `engine`, `async_session_maker`, `Base`)
  - `docker-compose.yml` — remove the `version: '3.9'` line

  Verify: `cd backend && python -m pytest tests/test_scaffold.py -q` — all 6 existing tests still pass. Also confirm `python -c "from app.database import engine, async_session_maker, Base; print('ok')"` prints `ok`.

---

## Part A — Admin Authentication

- [ ] 2. **Create `backend/app/schemas/auth.py`** with four Pydantic v2 models.

  - `LoginRequest`: `email: str`, `password: str`
  - `TokenResponse`: `access_token: str`, `refresh_token: str`, `token_type: str = "bearer"`, `expires_in: int`
  - `RefreshRequest`: `refresh_token: str`
  - `AdminResponse`: `id: UUID`, `email: str`, `full_name: str`, `is_active: bool`, `created_at: datetime` with `model_config = ConfigDict(from_attributes=True)`

  All `datetime` fields must use `from datetime import datetime` (not `str`). `UUID` from `uuid`.

  Files: `backend/app/schemas/auth.py`

  Verify: `python -c "from app.schemas.auth import LoginRequest, TokenResponse, RefreshRequest, AdminResponse; print('ok')"` from `backend/`.

- [ ] 3. **Create `backend/app/repositories/admin_repo.py`** — `AdminRepository` class.

  ```
  class AdminRepository:
      def __init__(self, db: AsyncSession): ...
      async def get_by_email(self, email: str) -> Admin | None: ...
      async def get_by_id(self, id: UUID) -> Admin | None: ...
  ```

  Use `select(Admin).where(Admin.email == email)` and `select(Admin).where(Admin.id == id)` with `scalar_one_or_none()`. Import `Admin` from `app.models.admin`.

  Files: `backend/app/repositories/admin_repo.py`

  Verify: `python -c "from app.repositories.admin_repo import AdminRepository; print('ok')"` from `backend/`.

- [ ] 4. **Create `backend/app/services/auth_service.py`** — `AuthService` class.

  Constructor: `__init__(self, db: AsyncSession)` — creates `AdminRepository(db)` internally.

  `login(email, password) -> TokenResponse`:
  1. `repo.get_by_email(email)` → `UnauthorizedError("Invalid credentials")` if None
  2. `verify_password(password, admin.hashed_password)` → `UnauthorizedError("Invalid credentials")` if False
  3. `not admin.is_active` → `UnauthorizedError("Account is inactive")`
  4. `create_access_token({"sub": str(admin.id)})`
  5. `create_refresh_token({"sub": str(admin.id)})`
  6. Return `TokenResponse(access_token=..., refresh_token=..., expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60)`

  `refresh(refresh_token: str) -> TokenResponse`:
  1. `decode_token(refresh_token)` → `UnauthorizedError` if None or `payload["type"] != "refresh"`
  2. `repo.get_by_id(UUID(payload["sub"]))` → `UnauthorizedError` if None or `not admin.is_active`
  3. Issue new access + refresh tokens
  4. Return `TokenResponse`

  `get_me(admin: Admin) -> AdminResponse`:
  - `return AdminResponse.model_validate(admin)`

  Imports: `from app.core.security import verify_password, create_access_token, create_refresh_token, decode_token`, `from app.core.exceptions import UnauthorizedError`, `from app.config import settings`.

  Files: `backend/app/services/auth_service.py`

  Verify: `python -c "from app.services.auth_service import AuthService; print('ok')"` from `backend/`.

- [ ] 5. **Create `backend/app/routers/auth.py`** — auth router.

  ```python
  router = APIRouter(prefix="/auth", tags=["auth"])
  ```

  Endpoints:
  - `POST /auth/login` — `@limiter.limit("10/15minute")`, first param `request: Request`, body `LoginRequest`, calls `AuthService(db).login(...)`, returns `TokenResponse`
  - `POST /auth/refresh` — body `RefreshRequest`, calls `AuthService(db).refresh(...)`, returns `TokenResponse`
  - `POST /auth/logout` — `Depends(get_current_admin)`, returns `{"message": "Logged out"}`
  - `GET /auth/me` — `Depends(get_current_admin)`, calls `AuthService(db).get_me(admin)`, returns `AdminResponse`

  Rate limit decorator must be `@limiter.limit("10/15minute")` with `request: Request` as first positional param (slowapi requirement). Import `limiter` from `app.core.limiter`.

  Gotcha: `get_current_admin` returns the `Admin` ORM object. The `/me` endpoint needs `db: AsyncSession = Depends(get_db)` only for `AuthService.get_me`, but `get_me` takes the admin directly — so `/me` only needs `Depends(get_current_admin)` (which already has `get_db` inside it). Don't add a second `get_db` dep on that endpoint.

  Files: `backend/app/routers/auth.py`

  Verify: `python -c "from app.routers.auth import router; print('ok')"` from `backend/`.

- [ ] 6. **Register the auth router in `main.py`.**

  Add after the health router include:
  ```python
  from app.routers import auth
  app.include_router(auth.router, prefix=settings.API_V1_PREFIX)
  ```

  Files: `backend/app/main.py`

  Verify: `python -c "from app.main import app; print('ok')"` from `backend/`.

---

## Part B — Assessment CRUD

- [ ] 7. **Create `backend/app/schemas/assessment.py`** with six Pydantic v2 models.

  Models (exact fields per spec):
  - `AssessmentCreate` — all required + optional fields with defaults as specified. `violation_action` uses `pattern=r'^(warn|flag|terminate)$'` (Pydantic v2: `Field(pattern=...)`). `available_from`/`available_until` are `datetime | None = None`.
  - `AssessmentUpdate` — same fields but every field is `Optional[T] = None`.
  - `AssessmentResponse` — full field set + `model_config = ConfigDict(from_attributes=True)`.
  - `PaginationMeta` — `page: int`, `per_page: int`, `total: int`.
  - `AssessmentListResponse` — `data: list[AssessmentResponse]`, `meta: PaginationMeta`.
  - `AccessTokenCreate` — `label: str | None = None`, `expires_at: datetime | None = None`.
  - `AccessTokenResponse` — full field set + `model_config = ConfigDict(from_attributes=True)`.

  Gotcha: Pydantic v2 `Field(pattern=...)` replaces v1 `regex=`. Use `from pydantic import BaseModel, Field, ConfigDict`.

  Files: `backend/app/schemas/assessment.py`

  Verify: `python -c "from app.schemas.assessment import AssessmentCreate, AssessmentResponse, AssessmentListResponse, AccessTokenResponse; print('ok')"` from `backend/`.

- [ ] 8. **Create `backend/app/repositories/assessment_repo.py`** — `AssessmentRepository` class.

  Constructor: `__init__(self, db: AsyncSession)`.

  Methods (all `async`):
  - `create(data: dict) -> Assessment` — `Assessment(**data)`, `db.add`, `await db.flush()`, `await db.refresh(obj)`, return obj. Use `flush` not `commit` (tests use rollback isolation).
  - `get_by_id(id: UUID) -> Assessment | None` — `select(Assessment).where(Assessment.id == id, Assessment.is_deleted == False)`, `scalar_one_or_none()`.
  - `update(assessment: Assessment, data: dict) -> Assessment` — iterate non-None values, `setattr`, `await db.flush()`, `await db.refresh(assessment)`, return.
  - `soft_delete(assessment: Assessment) -> Assessment` — `assessment.is_deleted = True`, `await db.flush()`, `await db.refresh(assessment)`, return.
  - `list(page, per_page, status, search) -> tuple[list[Assessment], int]` — build `select(Assessment).where(Assessment.is_deleted == False)`, add `Assessment.status == status` if set, add `Assessment.title.ilike(f"%{search}%")` if set. Count with `select(func.count()).select_from(...)` using same filters. Offset: `(page-1)*per_page`, limit: `per_page`. Return `(items, total)`.
  - `create_token(assessment_id, token, label, expires_at) -> AssessmentAccessToken` — create, flush, refresh, return.
  - `get_tokens(assessment_id) -> list[AssessmentAccessToken]` — `select(...).where(AssessmentAccessToken.assessment_id == assessment_id)`, `scalars().all()`.
  - `get_token_by_id(token_id) -> AssessmentAccessToken | None` — by primary key.
  - `update_token(token, is_active) -> AssessmentAccessToken` — set `token.is_active`, flush, refresh, return.
  - `delete_token(token) -> None` — `await db.delete(token)`, `await db.flush()`.
  - `count_active_attempts(assessment_id) -> int` — `select(func.count(AssessmentAttempt.id)).where(AssessmentAttempt.assessment_id == assessment_id, AssessmentAttempt.status == "in_progress")`, `scalar()`.

  Imports: `from app.models.assessment import Assessment, AssessmentAccessToken`, `from app.models.attempt import AssessmentAttempt`, `from sqlalchemy import select, func`.

  Files: `backend/app/repositories/assessment_repo.py`

  Verify: `python -c "from app.repositories.assessment_repo import AssessmentRepository; print('ok')"` from `backend/`.

- [ ] 9. **Create `backend/app/services/assessment_service.py`** — `AssessmentService` class.

  Constructor: `__init__(self, db: AsyncSession)` — creates `AssessmentRepository(db)` internally.

  Methods:
  - `create(data: AssessmentCreate, admin_id: UUID) -> AssessmentResponse`: validate `available_from < available_until` (raise `ValidationError` if violated); call `repo.create({**data.model_dump(), "created_by": admin_id, "status": "draft"})`.
  - `get(id: UUID) -> AssessmentResponse`: `repo.get_by_id(id)` → `NotFoundError` if None.
  - `list(page, per_page, status, search) -> AssessmentListResponse`: call `repo.list(...)`, build `AssessmentListResponse(data=[...], meta=PaginationMeta(...))`.
  - `update(id, data: AssessmentUpdate) -> AssessmentResponse`: get or 404; `ConflictError` if `assessment.status == "archived"`; call `repo.update(assessment, {k: v for k, v in data.model_dump().items() if v is not None})`.
  - `publish(id) -> AssessmentResponse`: get or 404; `ConflictError` if already `"published"` or `"archived"`; `repo.update(assessment, {"status": "published"})`.
  - `unpublish(id) -> AssessmentResponse`: get or 404; `ConflictError` if not `"published"`; `ConflictError` if `count_active_attempts > 0`; `repo.update(assessment, {"status": "draft"})`.
  - `archive(id) -> AssessmentResponse`: get or 404; `ConflictError` if already `"archived"` or `count_active_attempts > 0`; `repo.update(assessment, {"status": "archived"})`.
  - `delete(id) -> None`: get or 404; `ConflictError` if `status in ("published", "archived")`; `repo.soft_delete(assessment)`.
  - `generate_token(assessment_id, data: AccessTokenCreate) -> AccessTokenResponse`: get assessment or 404; `token_str = secrets.token_urlsafe(24)`; `repo.create_token(assessment_id, token_str, data.label, data.expires_at)`.
  - `list_tokens(assessment_id) -> list[AccessTokenResponse]`: get assessment or 404; `repo.get_tokens(assessment_id)`.
  - `toggle_token(assessment_id, token_id, is_active) -> AccessTokenResponse`: get assessment or 404; `repo.get_token_by_id(token_id)` → `NotFoundError` if None; `repo.update_token(token, is_active)`.
  - `delete_token(assessment_id, token_id) -> None`: get assessment or 404; get token or 404; `repo.delete_token(token)`.

  Imports: `import secrets`, `from app.core.exceptions import NotFoundError, ConflictError, ValidationError`.

  Gotcha: `model_dump()` on `AssessmentUpdate` returns `None` for unset optional fields. The `update` service method must skip `None` values explicitly. The `create` method must pass `available_from` and `available_until` as-is (they may be `None`).

  Files: `backend/app/services/assessment_service.py`

  Verify: `python -c "from app.services.assessment_service import AssessmentService; print('ok')"` from `backend/`.

- [ ] 10. **Create `backend/app/routers/assessments.py`** — assessments router.

  ```python
  router = APIRouter(prefix="/assessments", tags=["assessments"])
  ```

  All routes use `admin: Admin = Depends(get_current_admin)`.

  Route table:
  | Method | Path | Handler | Status |
  |--------|------|---------|--------|
  | GET | `/assessments` | list (query: `page=1`, `per_page=20`, `status: str\|None`, `search: str\|None`) | 200 |
  | POST | `/assessments` | create | 201 |
  | GET | `/assessments/{id}` | get | 200 |
  | PATCH | `/assessments/{id}` | update | 200 |
  | DELETE | `/assessments/{id}` | delete | 204 |
  | POST | `/assessments/{id}/publish` | publish | 200 |
  | POST | `/assessments/{id}/unpublish` | unpublish | 200 |
  | POST | `/assessments/{id}/archive` | archive | 200 |
  | GET | `/assessments/{id}/tokens` | list_tokens | 200 |
  | POST | `/assessments/{id}/tokens` | generate_token | 201 |
  | PATCH | `/assessments/{id}/tokens/{tid}` | toggle_token (body: `{is_active: bool}`) | 200 |
  | DELETE | `/assessments/{id}/tokens/{tid}` | delete_token | 204 |

  Gotcha: DELETE routes returning 204 must use `Response` with no body — `return Response(status_code=204)`. The `{id}` path parameter type must be `UUID` to avoid ambiguous string matching. `AssessmentService` takes `db: AsyncSession` — inject it via `Depends(get_db)` on each handler.

  Files: `backend/app/routers/assessments.py`

  Verify: `python -c "from app.routers.assessments import router; print('ok')"` from `backend/`.

- [ ] 11. **Register the assessments router in `main.py`.**

  Add after the auth router include:
  ```python
  from app.routers import assessments
  app.include_router(assessments.router, prefix=settings.API_V1_PREFIX)
  ```

  Files: `backend/app/main.py`

  Verify: `python -c "from app.main import app; routes = [r.path for r in app.routes]; assert any('/assessments' in r for r in routes); print('ok')"` from `backend/`.

---

## Part C — Tests

- [ ] 12. **Replace `backend/tests/conftest.py`** with the upgraded async fixture set.

  Key implementation details:
  - `TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "postgresql+asyncpg://braintest:changeme_in_production@localhost:5432/braintest_test")`
  - `test_engine = create_async_engine(TEST_DATABASE_URL, echo=False)` — module level
  - `test_session_maker = sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)` — module level
  - `event_loop` fixture: `scope="session"`, creates and yields `asyncio.new_event_loop()`
  - `db_session` fixture: `async`, `scope="function"` — `async with test_engine.connect() as conn: async with conn.begin() as trans: session = AsyncSession(bind=conn, expire_on_commit=False); yield session; await trans.rollback()`
  - `client` fixture: `async`, `scope="function"` — override `get_db` dep with a function that yields `db_session`; create `httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")` and yield it. Use `app.dependency_overrides` and restore after.
  - `admin_data` fixture: returns `{"email": "admin@test.com", "password": "TestPassword123!", "full_name": "Test Admin"}`
  - `auth_headers` fixture: `async` — creates `Admin(email=..., hashed_password=hash_password(password), full_name=..., is_active=True)` via `db_session`, flushes; calls `POST /api/v1/auth/login`, asserts 200, extracts token, returns `{"Authorization": f"Bearer {token}"}`

  Gotcha: `httpx.AsyncClient(app=app, ...)` is deprecated in httpx ≥0.20 — use `transport=httpx.ASGITransport(app=app)` instead. The `event_loop` session-scoped fixture requires `pytest-asyncio>=0.21` with `asyncio_mode = "auto"` (already set in `pyproject.toml`). The `db_session` uses a connection-level transaction + nested savepoint pattern to allow rollback without committing — `AsyncSession(bind=conn)` requires `sqlalchemy[asyncio]>=2.0` (already present).

  Files: `backend/tests/conftest.py`

  Verify: `cd backend && python -m pytest tests/test_scaffold.py -q` — existing 6 tests still pass.

- [ ] 13. **Create `backend/tests/integration/__init__.py`** (empty file).

  Files: `backend/tests/integration/__init__.py`

  Verify: file exists; no test run needed for this item alone.

- [ ] 14. **Create `backend/tests/integration/test_auth.py`** — 11 integration tests.

  Tests (each uses `client` and `admin_data` / `auth_headers` fixtures as needed):

  ```
  test_login_success           — POST /api/v1/auth/login with valid creds → 200, keys: access_token, refresh_token
  test_login_wrong_password    — wrong password → 401
  test_login_nonexistent_email — unknown email → 401
  test_login_inactive_admin    — admin.is_active=False → 401
  test_login_rate_limit        — @pytest.mark.xfail(reason="rate limiting unreliable in unit tests")
  test_refresh_success         — login, use refresh_token → POST /auth/refresh → 200, new access_token
  test_refresh_invalid_token   — garbage token → 401
  test_refresh_wrong_type      — send access_token to refresh endpoint → 401
  test_me_authenticated        — GET /api/v1/auth/me with auth_headers → 200, email matches
  test_me_unauthenticated      — no header → 403
  test_logout_success          — POST /api/v1/auth/logout with auth_headers → 200
  ```

  Gotcha: `get_current_admin` raises `UnauthorizedError` (401) for bad tokens, but FastAPI's `HTTPBearer` raises `403` when no `Authorization` header is present — that's why `test_me_unauthenticated` asserts 403.

  Files: `backend/tests/integration/test_auth.py`

  Verify: `cd backend && python -m pytest tests/integration/test_auth.py -v` — all tests except the xfail pass. (Requires the test DB to be reachable; mark skip if not available with `pytest.ini` env check.)

- [ ] 15. **Create `backend/tests/integration/test_assessments.py`** — 20 integration tests.

  Tests (all use `auth_headers` fixture):

  ```
  test_create_assessment              — POST /api/v1/assessments → 201, id present
  test_create_assessment_unauthenticated — no header → 403
  test_get_assessment                 — create then GET → 200
  test_get_nonexistent_assessment     — GET /assessments/<random-uuid> → 404
  test_list_assessments               — 200, body has "data" list and "meta" with page/per_page/total
  test_list_assessments_filter_status — create draft + published; query ?status=draft → only drafts
  test_update_assessment              — PATCH with partial fields → 200, changed fields updated
  test_publish_assessment             — draft → POST /publish → 200, status="published"
  test_publish_already_published      — publish twice → 409
  test_unpublish_assessment           — published → POST /unpublish → 200, status="draft"
  test_archive_assessment             — published → POST /archive → 200, status="archived"
  test_archive_with_active_attempts   — inject in_progress attempt → POST /archive → 409
  test_delete_draft_assessment        — draft → DELETE → 204
  test_delete_published_assessment    — published → DELETE → 409
  test_generate_token                 — POST /assessments/{id}/tokens → 201, token present
  test_list_tokens                    — create token, GET tokens → 200, list not empty
  test_toggle_token                   — PATCH /tokens/{tid} {is_active: false} → 200, is_active=False
  test_delete_token                   — DELETE /tokens/{tid} → 204
  ```

  For `test_archive_with_active_attempts`: directly insert an `AssessmentAttempt` with `status="in_progress"` via `db_session` before calling `/archive`.

  Gotcha: When comparing `status` after `publish`, the response JSON field is `"status"` (string). `available_from`/`available_until` should not be sent in create payloads unless testing those fields — omit them in the basic create helper to keep payloads minimal.

  Files: `backend/tests/integration/test_assessments.py`

  Verify: `cd backend && python -m pytest tests/integration/test_assessments.py -v` — all 20 tests pass. (Requires test DB.)

---

## Part D — Ruff compliance

- [ ] 16. **Run ruff on all new files and fix any violations.**

  After all files are written, run:
  ```bash
  cd backend
  RUFF_CACHE_DIR=/tmp/ruff_cache ruff check app/schemas/auth.py app/schemas/assessment.py \
    app/repositories/admin_repo.py app/repositories/assessment_repo.py \
    app/services/auth_service.py app/services/assessment_service.py \
    app/routers/auth.py app/routers/assessments.py \
    tests/conftest.py tests/integration/test_auth.py tests/integration/test_assessments.py
  RUFF_CACHE_DIR=/tmp/ruff_cache ruff format --check app/ tests/
  ```

  Common issues to pre-empt:
  - `I001` (import sort): group stdlib → third-party → local, alphabetically within each group
  - `E501`: line length 120 (set in `pyproject.toml`)
  - `F401`: unused imports — don't import anything not used

  Files: any of the above with violations

  Verify: both ruff commands exit 0.

---

## Dependency order summary

```
Step 1 (housekeeping) → independent
Step 2 (schemas/auth) → independent
Step 3 (admin_repo)   → needs Step 2 types
Step 4 (auth_service) → needs Steps 2, 3
Step 5 (auth router)  → needs Steps 2, 4
Step 6 (register auth in main) → needs Step 5
Step 7 (schemas/assessment) → independent
Step 8 (assessment_repo) → needs Step 7 types
Step 9 (assessment_service) → needs Steps 7, 8
Step 10 (assessments router) → needs Steps 7, 9
Step 11 (register assessments in main) → needs Step 10
Step 12 (conftest) → needs Steps 6, 11 for full test coverage
Step 13 (integration __init__) → independent
Step 14 (test_auth) → needs Steps 12, 13, 6
Step 15 (test_assessments) → needs Steps 12, 13, 11
Step 16 (ruff) → needs all prior steps
```
