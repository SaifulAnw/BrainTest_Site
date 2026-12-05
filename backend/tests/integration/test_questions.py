from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.admin import Admin
from app.models.assessment import Assessment, AssessmentQuestion
from app.models.question import Category, Question, QuestionOption


async def create_category(db_session, name="Science"):
    category = Category(name=name, description="Science questions")
    db_session.add(category)
    await db_session.flush()
    return category


async def create_assessment(db_session, title, status):
    result = await db_session.execute(select(Admin).where(Admin.email == "admin@test.com"))
    admin = result.scalar_one()
    assessment = Assessment(title=title, created_by=admin.id, status=status)
    db_session.add(assessment)
    await db_session.flush()
    return assessment


@pytest.mark.asyncio
async def test_list_questions_empty(client, auth_headers):
    response = await client.get("/api/v1/questions", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["data"] == []


@pytest.mark.asyncio
async def test_question_requires_authentication(client):
    response = await client.get("/api/v1/questions")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_create_question(client, auth_headers, db_session):
    category = await create_category(db_session)
    response = await client.post(
        "/api/v1/questions",
        headers=auth_headers,
        json={
            "question_text": "What is H2O?",
            "category_id": str(category.id),
            "difficulty": "easy",
            "points": 2,
            "explanation": "Water",
            "options": [
                {"option_text": "Water", "is_correct": True},
                {"option_text": "Hydrogen", "is_correct": False},
            ],
        },
    )
    assert response.status_code == 201
    assert response.json()["question_text"] == "What is H2O?"
    assert response.json()["question_type"] == "multiple_choice"
    assert len(response.json()["options"]) == 2


@pytest.mark.asyncio
async def test_create_essay_question_without_options(client, auth_headers):
    response = await client.post(
        "/api/v1/questions",
        headers=auth_headers,
        json={
            "question_text": "Explain the water cycle.",
            "question_type": "essay",
            "points": 5,
            "reference_answer": "Water evaporates, condenses, and precipitates.",
            "rubric": "Award points for each stage.",
            "options": [],
        },
    )

    assert response.status_code == 201
    body = response.json()
    assert body["question_type"] == "essay"
    assert body["points"] == 5
    assert body["reference_answer"].startswith("Water evaporates")
    assert body["rubric"] == "Award points for each stage."
    assert body["options"] == []


@pytest.mark.asyncio
async def test_create_question_requires_one_correct(client, auth_headers):
    response = await client.post(
        "/api/v1/questions",
        headers=auth_headers,
        json={
            "question_text": "Invalid question",
            "options": [
                {"option_text": "A", "is_correct": False},
                {"option_text": "B", "is_correct": False},
            ],
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_create_question_rejects_duplicate_options(client, auth_headers):
    response = await client.post(
        "/api/v1/questions",
        headers=auth_headers,
        json={
            "question_text": "Duplicate options",
            "options": [
                {"option_text": "Same", "is_correct": True},
                {"option_text": "same", "is_correct": False},
            ],
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_create_question_missing_category(client, auth_headers):
    response = await client.post(
        "/api/v1/questions",
        headers=auth_headers,
        json={
            "question_text": "Missing category",
            "category_id": str(uuid4()),
            "options": [
                {"option_text": "A", "is_correct": True},
                {"option_text": "B", "is_correct": False},
            ],
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_get_question(client, auth_headers, db_session):
    question = Question(question_text="Capital of France?", difficulty="easy", points=1)
    db_session.add(question)
    await db_session.flush()
    db_session.add(QuestionOption(question_id=question.id, option_text="Paris", is_correct=True, display_order=0))
    db_session.add(QuestionOption(question_id=question.id, option_text="London", is_correct=False, display_order=1))
    await db_session.flush()

    response = await client.get(f"/api/v1/questions/{question.id}", headers=auth_headers)
    assert response.status_code == 200
    assert len(response.json()["options"]) == 2


@pytest.mark.asyncio
async def test_update_question_and_options(client, auth_headers, db_session):
    question = Question(question_text="Old text", difficulty="medium", points=1)
    db_session.add(question)
    await db_session.flush()
    first = QuestionOption(question_id=question.id, option_text="Old A", is_correct=True, display_order=0)
    second = QuestionOption(question_id=question.id, option_text="Old B", is_correct=False, display_order=1)
    db_session.add_all([first, second])
    await db_session.flush()

    response = await client.patch(
        f"/api/v1/questions/{question.id}",
        headers=auth_headers,
        json={
            "question_text": "New text",
            "options": [
                {"id": str(first.id), "option_text": "New A", "is_correct": False},
                {"id": str(second.id), "option_text": "New B", "is_correct": True},
            ],
        },
    )
    assert response.status_code == 200
    assert response.json()["question_text"] == "New text"
    assert sum(option["is_correct"] for option in response.json()["options"]) == 1


@pytest.mark.asyncio
async def test_delete_question_soft_delete(client, auth_headers, db_session):
    question = Question(question_text="Delete me", difficulty="medium", points=1)
    db_session.add(question)
    await db_session.flush()

    response = await client.delete(f"/api/v1/questions/{question.id}", headers=auth_headers)
    assert response.status_code == 204

    detail = await client.get(f"/api/v1/questions/{question.id}", headers=auth_headers)
    assert detail.status_code == 404


@pytest.mark.asyncio
async def test_update_published_assessment_question_returns_conflict(client, auth_headers, db_session):
    question = Question(question_text="Published question", difficulty="medium", points=1)
    assessment = await create_assessment(db_session, "Published Assessment", "published")
    db_session.add(question)
    await db_session.flush()
    db_session.add(AssessmentQuestion(assessment_id=assessment.id, question_id=question.id))
    await db_session.flush()

    response = await client.patch(
        f"/api/v1/questions/{question.id}",
        headers=auth_headers,
        json={"question_text": "Should not update"},
    )

    assert response.status_code == 409
    assert "published assessment" in response.json()["error"]["message"].lower()


@pytest.mark.asyncio
async def test_delete_published_assessment_question_returns_conflict(client, auth_headers, db_session):
    question = Question(question_text="Published question", difficulty="medium", points=1)
    assessment = await create_assessment(db_session, "Published Assessment", "published")
    db_session.add(question)
    await db_session.flush()
    db_session.add(AssessmentQuestion(assessment_id=assessment.id, question_id=question.id))
    await db_session.flush()

    response = await client.delete(f"/api/v1/questions/{question.id}", headers=auth_headers)

    assert response.status_code == 409
    assert "published assessment" in response.json()["error"]["message"].lower()

    detail = await client.get(f"/api/v1/questions/{question.id}", headers=auth_headers)
    assert detail.status_code == 200


@pytest.mark.asyncio
async def test_update_draft_assessment_question_remains_allowed(client, auth_headers, db_session):
    question = Question(question_text="Draft question", difficulty="medium", points=1)
    assessment = await create_assessment(db_session, "Draft Assessment", "draft")
    db_session.add(question)
    await db_session.flush()
    db_session.add(AssessmentQuestion(assessment_id=assessment.id, question_id=question.id))
    await db_session.flush()

    response = await client.patch(
        f"/api/v1/questions/{question.id}",
        headers=auth_headers,
        json={"question_text": "Updated draft question"},
    )

    assert response.status_code == 200
    assert response.json()["question_text"] == "Updated draft question"


@pytest.mark.asyncio
async def test_unassigned_question_remains_editable(client, auth_headers, db_session):
    question = Question(question_text="Unassigned question", difficulty="medium", points=1)
    db_session.add(question)
    await db_session.flush()

    response = await client.patch(
        f"/api/v1/questions/{question.id}",
        headers=auth_headers,
        json={"question_text": "Updated unassigned question"},
    )

    assert response.status_code == 200
    assert response.json()["question_text"] == "Updated unassigned question"


@pytest.mark.asyncio
async def test_question_search_category_and_difficulty(client, auth_headers, db_session):
    category = await create_category(db_session)
    question = Question(
        question_text="Photosynthesis basics",
        category_id=category.id,
        difficulty="easy",
        points=1,
    )
    db_session.add(question)
    await db_session.flush()

    response = await client.get(
        f"/api/v1/questions?search=photosynthesis&category_id={category.id}&difficulty=easy&page=1&per_page=10",
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["meta"]["total"] == 1
