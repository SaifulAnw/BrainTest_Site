import os

import httpx
import pytest
from fastapi import FastAPI


@pytest.fixture
def test_db_url():
    return os.environ.get(
        "TEST_DATABASE_URL",
        "postgresql+asyncpg://braintest:changeme_in_production@localhost:5432/braintest_test",
    )


@pytest.fixture
def app() -> FastAPI:
    from app.main import app as fastapi_app

    return fastapi_app


@pytest.fixture
async def client(app: FastAPI):
    async with httpx.AsyncClient(app=app, base_url="http://test") as ac:
        yield ac
