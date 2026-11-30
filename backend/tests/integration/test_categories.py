from uuid import uuid4

import pytest

from app.models.question import Category, Question
from app.repositories.category_repo import CategoryRepository


@pytest.mark.asyncio
async def test_list_categories_empty(client, auth_headers):
    response = await client.get("/api/v1/categories", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["data"] == []
    assert response.json()["meta"]["total"] == 0


@pytest.mark.asyncio
async def test_create_category(client, auth_headers):
    response = await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": "Mathematics", "description": "Math questions"},
    )
    assert response.status_code == 201
    assert response.json()["name"] == "Mathematics"


@pytest.mark.asyncio
async def test_create_category_validation(client, auth_headers):
    response = await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": ""},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_create_category_duplicate(client, auth_headers):
    await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": "Science"},
    )
    response = await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": "science"},
    )
    assert response.status_code == 409


@pytest.mark.asyncio
async def test_get_category(client, auth_headers):
    created = await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": "History"},
    )
    response = await client.get(
        f"/api/v1/categories/{created.json()['id']}",
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["name"] == "History"


@pytest.mark.asyncio
async def test_get_category_not_found(client, auth_headers):
    response = await client.get(f"/api/v1/categories/{uuid4()}", headers=auth_headers)
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_update_category(client, auth_headers):
    created = await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": "Old Name"},
    )
    response = await client.patch(
        f"/api/v1/categories/{created.json()['id']}",
        headers=auth_headers,
        json={"name": "New Name", "description": "Updated"},
    )
    assert response.status_code == 200
    assert response.json()["name"] == "New Name"


@pytest.mark.asyncio
async def test_delete_category(client, auth_headers):
    created = await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": "Unused"},
    )
    response = await client.delete(
        f"/api/v1/categories/{created.json()['id']}",
        headers=auth_headers,
    )
    assert response.status_code == 204


@pytest.mark.asyncio
async def test_delete_category_with_question(client, auth_headers, db_session):
    category = Category(name="In Use", description="Referenced")
    db_session.add(category)
    await db_session.flush()

    question = Question(question_text="What is one plus one?", category_id=category.id)
    db_session.add(question)
    await db_session.flush()

    response = await client.delete(
        f"/api/v1/categories/{category.id}",
        headers=auth_headers,
    )
    assert response.status_code == 409


@pytest.mark.asyncio
async def test_category_search_and_pagination(client, auth_headers):
    for name in ("Mathematics", "Literature", "Mathematics Advanced"):
        await client.post("/api/v1/categories", headers=auth_headers, json={"name": name})

    response = await client.get(
        "/api/v1/categories?page=1&per_page=1&search=mathematics",
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["meta"]["total"] == 2
    assert len(response.json()["data"]) == 1


@pytest.mark.asyncio
async def test_category_requires_authentication(client):
    response = await client.get("/api/v1/categories")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_create_category_description_too_long(client, auth_headers):
    response = await client.post(
        "/api/v1/categories",
        headers=auth_headers,
        json={"name": "Long Description", "description": "x" * 2001},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_delete_category_fk_race_returns_conflict(client, auth_headers, db_session, monkeypatch):
    category = Category(name="Race Category", description="Referenced concurrently")
    db_session.add(category)
    await db_session.flush()

    async def count_questions_override(self, category_id):
        return 0

    monkeypatch.setattr(CategoryRepository, "count_questions", count_questions_override)

    db_session.add(Question(question_text="Concurrent reference", category_id=category.id))
    await db_session.flush()

    response = await client.delete(
        f"/api/v1/categories/{category.id}",
        headers=auth_headers,
    )
    assert response.status_code == 409
