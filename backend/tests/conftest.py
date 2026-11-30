import asyncio
import os

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker

from app.core.dependencies import get_db
from app.core.limiter import limiter
from app.core.security import hash_password
from app.main import app
from app.models.admin import Admin

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+asyncpg://braintest:changeme_in_production@localhost:5432/braintest_test",
)

test_engine = create_async_engine(TEST_DATABASE_URL, echo=False)
test_session_maker = sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="function")
async def db_session():
    async with test_engine.connect() as conn:
        await conn.begin()
        session = AsyncSession(bind=conn, expire_on_commit=False)
        yield session
        await session.close()
        await conn.rollback()


@pytest.fixture(scope="function")
async def client(db_session: AsyncSession):
    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as ac:
        yield ac
    app.dependency_overrides.pop(get_db, None)


@pytest.fixture
def admin_data() -> dict:
    return {
        "email": "admin@test.com",
        "password": "TestPassword123!",
        "full_name": "Test Admin",
    }


@pytest.fixture
async def auth_headers(client: httpx.AsyncClient, db_session: AsyncSession, admin_data: dict) -> dict:
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()

    response = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": admin_data["password"]},
    )
    assert response.status_code == 200
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def reset_limiter():
    limiter.reset()
    yield
    limiter.reset()
