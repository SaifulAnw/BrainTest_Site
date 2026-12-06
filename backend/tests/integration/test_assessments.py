from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest

from app.core.security import hash_token
from app.models.assessment import Assessment, AssessmentAccessToken, AssessmentQuestion
from app.models.attempt import AssessmentAttempt
from app.models.participant import Participant
from app.models.question import Question, QuestionOption


async def create_assessment(client, auth_headers, title="Test Assessment"):
    response = await client.post(
        "/api/v1/assessments",
        headers=auth_headers,
        json={"title": title, "duration_seconds": 3600, "passing_score": 70},
    )
    assert response.status_code == 201
    return response.json()


async def assign_active_question(db_session, assessment_id):
    question = Question(
        question_text="Test question",
        is_active=True,
        is_deleted=False,
        points=1,
    )
    db_session.add(question)
    await db_session.flush()
    db_session.add(
        AssessmentQuestion(
            assessment_id=UUID(assessment_id),
            question_id=question.id,
            display_order=0,
        )
    )
    await db_session.flush()


@pytest.mark.asyncio
async def test_create_assessment(client, auth_headers):
    assessment = await create_assessment(client, auth_headers)
    assert "id" in assessment
    assert assessment["status"] == "draft"


@pytest.mark.asyncio
@pytest.mark.parametrize("passing_score", [-1, 101])
async def test_create_assessment_rejects_passing_grade_out_of_range(client, auth_headers, passing_score):
    response = await client.post(
        "/api/v1/assessments",
        headers=auth_headers,
        json={"title": "Invalid passing grade", "passing_score": passing_score},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
@pytest.mark.parametrize("passing_score", [-1, 101])
async def test_update_assessment_rejects_passing_grade_out_of_range(client, auth_headers, passing_score):
    created = await create_assessment(client, auth_headers)
    response = await client.patch(
        f"/api/v1/assessments/{created['id']}",
        headers=auth_headers,
        json={"passing_score": passing_score},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_assessment_availability_datetimes_normalize_to_utc(client, auth_headers):
    response = await client.post(
        "/api/v1/assessments",
        headers=auth_headers,
        json={
            "title": "Timezone normalization",
            "available_from": "2026-01-01T10:00:00+07:00",
            "available_until": "2026-01-01T11:00:00+07:00",
        },
    )

    assert response.status_code == 201
    assert response.json()["available_from"] == "2026-01-01T03:00:00"
    assert response.json()["available_until"] == "2026-01-01T04:00:00"


@pytest.mark.asyncio
async def test_create_assessment_unauthenticated(client):
    response = await client.post("/api/v1/assessments", json={"title": "Unauthorized"})
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_get_assessment(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    response = await client.get(f"/api/v1/assessments/{created['id']}", headers=auth_headers)
    assert response.status_code == 200


@pytest.mark.asyncio
async def test_get_nonexistent_assessment(client, auth_headers):
    response = await client.get(f"/api/v1/assessments/{uuid4()}", headers=auth_headers)
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_list_assessments(client, auth_headers):
    await create_assessment(client, auth_headers)
    response = await client.get("/api/v1/assessments", headers=auth_headers)
    assert response.status_code == 200
    assert isinstance(response.json()["data"], list)
    assert {"page", "per_page", "total"} <= response.json()["meta"].keys()


@pytest.mark.asyncio
async def test_list_assessments_filter_status(client, auth_headers):
    await create_assessment(client, auth_headers)
    response = await client.get("/api/v1/assessments?status=draft", headers=auth_headers)
    assert response.status_code == 200
    assert all(item["status"] == "draft" for item in response.json()["data"])


@pytest.mark.asyncio
async def test_update_assessment(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    response = await client.patch(
        f"/api/v1/assessments/{created['id']}",
        headers=auth_headers,
        json={"title": "Updated Assessment"},
    )
    assert response.status_code == 200
    assert response.json()["title"] == "Updated Assessment"


@pytest.mark.asyncio
async def test_publish_assessment(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    await assign_active_question(db_session, created["id"])
    response = await client.post(f"/api/v1/assessments/{created['id']}/publish", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["status"] == "published"


@pytest.mark.asyncio
async def test_publish_assessment_without_questions(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    response = await client.post(
        f"/api/v1/assessments/{created['id']}/publish",
        headers=auth_headers,
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_publish_assessment_invalid_duration(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    await assign_active_question(db_session, created["id"])
    await client.patch(
        f"/api/v1/assessments/{created['id']}",
        headers=auth_headers,
        json={"duration_seconds": 0},
    )
    response = await client.post(
        f"/api/v1/assessments/{created['id']}/publish",
        headers=auth_headers,
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_publish_assessment_invalid_availability(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    await assign_active_question(db_session, created["id"])
    now = datetime.now(timezone.utc)
    response = await client.patch(
        f"/api/v1/assessments/{created['id']}",
        headers=auth_headers,
        json={
            "available_from": (now + timedelta(days=2)).isoformat(),
            "available_until": (now + timedelta(days=1)).isoformat(),
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_unpublish_assessment(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    await assign_active_question(db_session, created["id"])
    publish_response = await client.post(
        f"/api/v1/assessments/{created['id']}/publish",
        headers=auth_headers,
    )
    assert publish_response.status_code == 200
    response = await client.post(f"/api/v1/assessments/{created['id']}/unpublish", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["status"] == "draft"


@pytest.mark.asyncio
async def test_archive_assessment(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    await assign_active_question(db_session, created["id"])
    response = await client.post(f"/api/v1/assessments/{created['id']}/archive", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["status"] == "archived"


@pytest.mark.asyncio
async def test_archive_with_active_attempts(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    participant = Participant(
        full_name="Test Participant",
        email="participant@test.com",
        participant_code="PT-001",
        session_token_hash="test-session-token",
    )
    db_session.add(participant)
    await db_session.flush()
    db_session.add(
        AssessmentAttempt(
            assessment_id=UUID(created["id"]),
            participant_id=participant.id,
            status="in_progress",
        )
    )
    await db_session.flush()
    response = await client.post(f"/api/v1/assessments/{created['id']}/archive", headers=auth_headers)
    assert response.status_code == 409


@pytest.mark.asyncio
async def test_delete_draft_assessment(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    response = await client.delete(f"/api/v1/assessments/{created['id']}", headers=auth_headers)
    assert response.status_code == 204


@pytest.mark.asyncio
async def test_delete_published_assessment(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    await assign_active_question(db_session, created["id"])
    await client.post(f"/api/v1/assessments/{created['id']}/publish", headers=auth_headers)
    response = await client.delete(f"/api/v1/assessments/{created['id']}", headers=auth_headers)
    assert response.status_code == 409


@pytest.mark.asyncio
async def test_generate_token(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    response = await client.post(
        f"/api/v1/assessments/{created['id']}/tokens",
        headers=auth_headers,
        json={"label": "Main link"},
    )
    assert response.status_code == 201
    assert "token" in response.json()


@pytest.mark.asyncio
async def test_list_tokens(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    await client.post(
        f"/api/v1/assessments/{created['id']}/tokens",
        headers=auth_headers,
        json={"label": "Main link"},
    )
    response = await client.get(f"/api/v1/assessments/{created['id']}/tokens", headers=auth_headers)
    assert response.status_code == 200
    assert len(response.json()) > 0


@pytest.mark.asyncio
async def test_toggle_token(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    token_response = await client.post(
        f"/api/v1/assessments/{created['id']}/tokens",
        headers=auth_headers,
        json={},
    )
    token_id = token_response.json()["id"]
    response = await client.patch(
        f"/api/v1/assessments/{created['id']}/tokens/{token_id}",
        headers=auth_headers,
        json={"is_active": False},
    )
    assert response.status_code == 200
    assert response.json()["is_active"] is False


@pytest.mark.asyncio
async def test_delete_token(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    token_response = await client.post(
        f"/api/v1/assessments/{created['id']}/tokens",
        headers=auth_headers,
        json={},
    )
    token_id = token_response.json()["id"]
    response = await client.delete(
        f"/api/v1/assessments/{created['id']}/tokens/{token_id}",
        headers=auth_headers,
    )
    assert response.status_code == 204


@pytest.mark.asyncio
async def test_access_token_raw_value_only_on_generation(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    generated = await client.post(
        f"/api/v1/assessments/{created['id']}/tokens",
        headers=auth_headers,
        json={},
    )
    assert generated.status_code == 201
    raw_token = generated.json()["token"]
    assert raw_token
    stored_token = await db_session.get(AssessmentAccessToken, UUID(generated.json()["id"]))
    assert stored_token.token_hash == hash_token(raw_token)
    assert stored_token.token_hash != raw_token

    listed = await client.get(
        f"/api/v1/assessments/{created['id']}/tokens",
        headers=auth_headers,
    )
    assert listed.status_code == 200
    assert listed.json()[0]["token"] is None

    toggled = await client.patch(
        f"/api/v1/assessments/{created['id']}/tokens/{generated.json()['id']}",
        headers=auth_headers,
        json={"is_active": False},
    )
    assert toggled.status_code == 200
    assert toggled.json()["token"] is None
    assert toggled.json()["is_active"] is False


@pytest.mark.asyncio
async def test_delete_draft_assessment_deactivates_token_in_database(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    generated = await client.post(
        f"/api/v1/assessments/{created['id']}/tokens",
        headers=auth_headers,
        json={},
    )
    deleted = await client.delete(
        f"/api/v1/assessments/{created['id']}",
        headers=auth_headers,
    )
    assert deleted.status_code == 204

    token_obj = await db_session.get(AssessmentAccessToken, UUID(generated.json()["id"]))
    assert token_obj.is_active is False


@pytest.mark.asyncio
async def test_assessment_pagination_is_deterministic(client, auth_headers, db_session):
    first = await create_assessment(client, auth_headers, "First")
    second = await create_assessment(client, auth_headers, "Second")
    fixed_time = datetime.now(timezone.utc).replace(tzinfo=None)

    first_obj = await db_session.get(Assessment, UUID(first["id"]))
    second_obj = await db_session.get(Assessment, UUID(second["id"]))
    first_obj.created_at = fixed_time
    second_obj.created_at = fixed_time
    await db_session.flush()

    response = await client.get(
        "/api/v1/assessments?page=1&per_page=1",
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["data"]

    ids = response.json()["data"]
    assert ids[0]["id"] == str(max(UUID(first["id"]), UUID(second["id"])))


async def create_assignable_question(db_session, text="Assigned question", is_active=True, is_deleted=False):
    question = Question(
        question_text=text,
        difficulty="easy",
        points=2,
        is_active=is_active,
        is_deleted=is_deleted,
    )
    db_session.add(question)
    await db_session.flush()
    db_session.add_all(
        [
            QuestionOption(question_id=question.id, option_text="A", is_correct=True, display_order=0),
            QuestionOption(question_id=question.id, option_text="B", is_correct=False, display_order=1),
        ]
    )
    await db_session.flush()
    return question


@pytest.mark.asyncio
async def test_list_assigned_questions_empty(client, auth_headers):
    created = await create_assessment(client, auth_headers)
    response = await client.get(f"/api/v1/assessments/{created['id']}/questions", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["data"] == []


@pytest.mark.asyncio
async def test_add_and_retrieve_assigned_question(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    question = await create_assignable_question(db_session)

    added = await client.post(
        f"/api/v1/assessments/{created['id']}/questions/{question.id}",
        headers=auth_headers,
    )
    assert added.status_code == 201
    assert added.json()["display_order"] == 0
    assert added.json()["question"]["id"] == str(question.id)

    listed = await client.get(f"/api/v1/assessments/{created['id']}/questions", headers=auth_headers)
    assert listed.status_code == 200
    assert len(listed.json()["data"]) == 1


@pytest.mark.asyncio
async def test_remove_assigned_question_persists(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    question = await create_assignable_question(db_session)
    await client.post(f"/api/v1/assessments/{created['id']}/questions/{question.id}", headers=auth_headers)

    removed = await client.delete(
        f"/api/v1/assessments/{created['id']}/questions/{question.id}",
        headers=auth_headers,
    )
    assert removed.status_code == 204

    listed = await client.get(f"/api/v1/assessments/{created['id']}/questions", headers=auth_headers)
    assert listed.json()["data"] == []


@pytest.mark.asyncio
async def test_duplicate_assignment_returns_409(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    question = await create_assignable_question(db_session)
    first = await client.post(f"/api/v1/assessments/{created['id']}/questions/{question.id}", headers=auth_headers)
    assert first.status_code == 201

    duplicate = await client.post(f"/api/v1/assessments/{created['id']}/questions/{question.id}", headers=auth_headers)
    assert duplicate.status_code == 409


@pytest.mark.asyncio
async def test_invalid_assessment_and_question_ids(client, auth_headers, db_session):
    question = await create_assignable_question(db_session)
    invalid_assessment = await client.post(
        f"/api/v1/assessments/{uuid4()}/questions/{question.id}",
        headers=auth_headers,
    )
    assert invalid_assessment.status_code == 404

    created = await create_assessment(client, auth_headers)
    invalid_question = await client.post(
        f"/api/v1/assessments/{created['id']}/questions/{uuid4()}",
        headers=auth_headers,
    )
    assert invalid_question.status_code == 404


@pytest.mark.asyncio
async def test_deleted_or_inactive_question_cannot_be_assigned(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    deleted = await create_assignable_question(db_session, "Deleted", is_deleted=True)
    inactive = await create_assignable_question(db_session, "Inactive", is_active=False)

    deleted_response = await client.post(
        f"/api/v1/assessments/{created['id']}/questions/{deleted.id}",
        headers=auth_headers,
    )
    inactive_response = await client.post(
        f"/api/v1/assessments/{created['id']}/questions/{inactive.id}",
        headers=auth_headers,
    )
    assert deleted_response.status_code == 404
    assert inactive_response.status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["published", "archived"])
async def test_assignment_mutations_reject_non_draft_assessment(client, auth_headers, db_session, status):
    created = await create_assessment(client, auth_headers)
    assessment = await db_session.get(Assessment, UUID(created["id"]))
    assessment.status = status
    question = await create_assignable_question(db_session)
    await db_session.flush()

    added = await client.post(
        f"/api/v1/assessments/{created['id']}/questions/{question.id}",
        headers=auth_headers,
    )
    removed = await client.delete(
        f"/api/v1/assessments/{created['id']}/questions/{question.id}",
        headers=auth_headers,
    )
    assert added.status_code == 409
    assert removed.status_code == 409


@pytest.mark.asyncio
async def test_reorder_assigned_questions_persists(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    first = await create_assignable_question(db_session, "First")
    second = await create_assignable_question(db_session, "Second")
    await client.post(f"/api/v1/assessments/{created['id']}/questions/{first.id}", headers=auth_headers)
    await client.post(f"/api/v1/assessments/{created['id']}/questions/{second.id}", headers=auth_headers)

    response = await client.patch(
        f"/api/v1/assessments/{created['id']}/questions/reorder",
        headers=auth_headers,
        json={"question_ids": [str(second.id), str(first.id)]},
    )
    assert response.status_code == 200
    assert [item["question"]["id"] for item in response.json()["data"]] == [str(second.id), str(first.id)]
    assert [item["display_order"] for item in response.json()["data"]] == [0, 1]

    listed = await client.get(f"/api/v1/assessments/{created['id']}/questions", headers=auth_headers)
    assert [item["question"]["id"] for item in listed.json()["data"]] == [str(second.id), str(first.id)]


@pytest.mark.asyncio
async def test_reorder_invalid_assessment_returns_404(client, auth_headers):
    response = await client.patch(
        f"/api/v1/assessments/{uuid4()}/questions/reorder",
        headers=auth_headers,
        json={"question_ids": []},
    )
    assert response.status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["published", "archived"])
async def test_reorder_rejects_non_draft_assessment(client, auth_headers, db_session, status):
    created = await create_assessment(client, auth_headers)
    assessment = await db_session.get(Assessment, UUID(created["id"]))
    assessment.status = status
    await db_session.flush()

    response = await client.patch(
        f"/api/v1/assessments/{created['id']}/questions/reorder",
        headers=auth_headers,
        json={"question_ids": []},
    )
    assert response.status_code == 409


@pytest.mark.asyncio
async def test_reorder_rejects_duplicate_missing_extra_ids_without_mutation(client, auth_headers, db_session):
    created = await create_assessment(client, auth_headers)
    first = await create_assignable_question(db_session, "First")
    second = await create_assignable_question(db_session, "Second")
    extra = await create_assignable_question(db_session, "Extra")
    await client.post(f"/api/v1/assessments/{created['id']}/questions/{first.id}", headers=auth_headers)
    await client.post(f"/api/v1/assessments/{created['id']}/questions/{second.id}", headers=auth_headers)

    duplicate = await client.patch(
        f"/api/v1/assessments/{created['id']}/questions/reorder",
        headers=auth_headers,
        json={"question_ids": [str(first.id), str(first.id)]},
    )
    missing = await client.patch(
        f"/api/v1/assessments/{created['id']}/questions/reorder",
        headers=auth_headers,
        json={"question_ids": [str(first.id)]},
    )
    extra_payload = await client.patch(
        f"/api/v1/assessments/{created['id']}/questions/reorder",
        headers=auth_headers,
        json={"question_ids": [str(first.id), str(second.id), str(extra.id)]},
    )
    assert duplicate.status_code == 422
    assert missing.status_code == 422
    assert extra_payload.status_code == 422

    listed = await client.get(f"/api/v1/assessments/{created['id']}/questions", headers=auth_headers)
    assert [item["display_order"] for item in listed.json()["data"]] == [0, 1]


@pytest.mark.asyncio
async def test_invalid_status_filter_returns_422(client, auth_headers):
    response = await client.get(
        "/api/v1/assessments?status=invalid",
        headers=auth_headers,
    )
    assert response.status_code == 422
