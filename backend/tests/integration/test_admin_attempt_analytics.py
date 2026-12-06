from datetime import datetime, timedelta, timezone
from uuid import UUID

import pytest
from sqlalchemy import select

from app.models.admin import Admin
from app.models.assessment import Assessment
from app.models.attempt import AssessmentAttempt, AttemptQuestionSnapshot, AttemptResponse
from app.models.participant import Participant
from app.models.question import Question, QuestionOption
from app.services.admin_attempt_service import AdminAttemptService


async def create_analytics_data(db_session):
    admin = (await db_session.execute(select(Admin))).scalar_one()
    assessment = Assessment(
        title="Analytics Assessment",
        duration_seconds=3600,
        passing_score=50,
        status="published",
        created_by=admin.id,
        is_deleted=False,
    )
    deleted_assessment = Assessment(
        title="Deleted Assessment",
        duration_seconds=3600,
        passing_score=50,
        status="archived",
        created_by=admin.id,
        is_deleted=True,
    )
    participant_a = Participant(
        full_name="Participant A",
        participant_code="PA-001",
        session_token_hash="analytics-participant-a",
    )
    participant_b = Participant(
        full_name="Participant B",
        participant_code="PB-002",
        session_token_hash="analytics-participant-b",
    )
    db_session.add_all([assessment, deleted_assessment, participant_a, participant_b])
    await db_session.flush()

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    attempts = [
        AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant_a.id,
            status="submitted",
            grading_status="complete",
            percentage=80.0,
            passed=True,
            submitted_at=now,
        ),
        AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant_b.id,
            status="submitted",
            grading_status="complete",
            percentage=40.0,
            passed=False,
            submitted_at=now,
        ),
        AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant_a.id,
            status="in_progress",
        ),
        AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant_b.id,
            status="expired",
        ),
        AssessmentAttempt(
            assessment_id=deleted_assessment.id,
            participant_id=participant_a.id,
            status="submitted",
            grading_status="complete",
            percentage=100.0,
            passed=True,
        ),
    ]
    db_session.add_all(attempts)
    await db_session.flush()
    return assessment, attempts


@pytest.mark.asyncio
async def test_admin_attempt_analytics_calculations(client, auth_headers, db_session):
    assessment, _ = await create_analytics_data(db_session)

    response = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment.id)},
    )

    assert response.status_code == 200
    body = response.json()
    summary = body["summary"]
    assert summary["total_attempts"] == 4
    assert summary["total_participants"] == 2
    assert summary["completed_attempts"] == 2
    assert summary["in_progress_count"] == 1
    assert summary["expired_count"] == 1
    assert summary["completion_rate"] == 50.0
    assert summary["average_percentage"] == 60.0
    assert summary["highest_percentage"] == 80.0
    assert summary["lowest_percentage"] == 40.0
    assert summary["pass_rate"] == 50.0
    assert summary["failure_rate"] == 50.0


@pytest.mark.asyncio
async def test_admin_attempt_analytics_empty_and_deleted_records(client, auth_headers, db_session):
    assessment, _ = await create_analytics_data(db_session)

    empty_response = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(UUID(int=1))},
    )
    assert empty_response.status_code == 200
    empty_summary = empty_response.json()["summary"]
    assert empty_summary["total_attempts"] == 0
    assert empty_summary["completion_rate"] == 0
    assert empty_summary["average_percentage"] == 0
    assert empty_summary["pass_rate"] == 0
    assert empty_response.json()["score_distribution"] == [
        {"label": "0–20%", "participant_count": 0},
        {"label": "21–40%", "participant_count": 0},
        {"label": "41–60%", "participant_count": 0},
        {"label": "61–80%", "participant_count": 0},
        {"label": "81–100%", "participant_count": 0},
    ]
    assert empty_response.json()["question_analysis"] == []

    deleted_response = await client.get("/api/v1/admin/attempts", headers=auth_headers)
    assert deleted_response.status_code == 200
    assert deleted_response.json()["summary"]["total_attempts"] == 4


@pytest.mark.asyncio
async def test_admin_attempt_analytics_filters_validation(client, auth_headers):
    invalid_status = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"status": "not-a-status"},
    )
    assert invalid_status.status_code == 422

    invalid_range = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={
            "date_from": "2026-12-31T00:00:00Z",
            "date_to": "2026-01-01T00:00:00Z",
        },
    )
    assert invalid_range.status_code == 422


@pytest.mark.asyncio
async def test_admin_attempt_analytics_date_range_filter(client, auth_headers, db_session):
    assessment, attempts = await create_analytics_data(db_session)
    now = datetime.now(timezone.utc)

    inclusive_day = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={
            "assessment_id": str(assessment.id),
            "date_from": (now.date() - timedelta(days=1)).isoformat(),
            "date_to": now.date().isoformat(),
        },
    )
    assert inclusive_day.status_code == 200
    assert inclusive_day.json()["summary"]["total_attempts"] == 4

    included = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={
            "assessment_id": str(assessment.id),
            "date_from": (now - timedelta(days=1)).isoformat(),
            "date_to": (now + timedelta(days=1)).isoformat(),
        },
    )
    assert included.status_code == 200
    assert included.json()["summary"]["total_attempts"] == 4

    excluded = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={
            "assessment_id": str(assessment.id),
            "date_from": (now + timedelta(days=10)).isoformat(),
            "date_to": (now + timedelta(days=11)).isoformat(),
        },
    )
    assert excluded.status_code == 200
    assert excluded.json()["summary"]["total_attempts"] == 0


@pytest.mark.asyncio
async def test_admin_analytics_finalizes_due_attempts_before_summary_and_list(
    client,
    auth_headers,
    db_session,
    monkeypatch,
):
    fixed_now = datetime(2026, 12, 3, 10, 0, 0)
    monkeypatch.setattr(AdminAttemptService, "_utc_now", staticmethod(lambda: fixed_now))
    assessment, baseline_attempts = await create_analytics_data(db_session)
    for attempt in baseline_attempts:
        attempt.created_at = fixed_now
        attempt.updated_at = fixed_now - timedelta(days=1)

    participant = Participant(
        full_name="Expiration participant",
        participant_code="EXPIRATION-001",
        session_token_hash="expiration-session-001",
    )
    db_session.add(participant)
    await db_session.flush()

    attempts = {
        "future": AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="in_progress",
            deadline=fixed_now + timedelta(seconds=1),
            created_at=fixed_now,
            updated_at=fixed_now - timedelta(days=1),
        ),
        "overdue": AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="in_progress",
            deadline=fixed_now - timedelta(seconds=1),
            created_at=fixed_now,
            updated_at=fixed_now - timedelta(days=1),
        ),
        "exact": AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="in_progress",
            deadline=fixed_now,
            created_at=fixed_now,
            updated_at=fixed_now - timedelta(days=1),
        ),
        "submitted": AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="submitted",
            grading_status="complete",
            deadline=fixed_now - timedelta(days=1),
            created_at=fixed_now,
            updated_at=fixed_now - timedelta(days=1),
        ),
        "expired": AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="expired",
            deadline=fixed_now - timedelta(days=1),
            created_at=fixed_now,
            updated_at=fixed_now - timedelta(days=1),
        ),
        "outside_date_range": AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="in_progress",
            deadline=fixed_now - timedelta(seconds=1),
            created_at=fixed_now - timedelta(days=3),
            updated_at=fixed_now - timedelta(days=1),
        ),
    }
    db_session.add_all(attempts.values())
    await db_session.flush()

    params = {
        "assessment_id": str(assessment.id),
        "date_from": fixed_now.date().isoformat(),
        "date_to": fixed_now.date().isoformat(),
        "per_page": 100,
    }
    response = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params=params,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["summary"]["total_attempts"] == 9
    assert body["summary"]["in_progress_count"] == 2
    assert body["summary"]["submitted_count"] == 6, [
        (item["participant_name"], item["status"], item["submission_type"])
        for item in body["items"]
    ]
    assert body["summary"]["completed_attempts"] == 6
    assert body["summary"]["expired_count"] == 1
    list_statuses = {item["id"]: item["status"] for item in body["items"]}
    assert list_statuses[str(attempts["future"].id)] == "in_progress"
    assert list_statuses[str(attempts["overdue"].id)] == "submitted"
    assert list_statuses[str(attempts["exact"].id)] == "submitted"
    assert list_statuses[str(attempts["submitted"].id)] == "submitted"
    assert list_statuses[str(attempts["expired"].id)] == "submitted"
    assert str(attempts["outside_date_range"].id) not in list_statuses

    filtered_in_progress = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={**params, "status": "in_progress"},
    )
    assert filtered_in_progress.status_code == 200
    assert filtered_in_progress.json()["summary"]["total_attempts"] == 2
    assert {item["id"] for item in filtered_in_progress.json()["items"]} == {
        str(baseline_attempts[2].id),
        str(attempts["future"].id),
    }

    await db_session.refresh(attempts["overdue"])
    await db_session.refresh(attempts["exact"])
    await db_session.refresh(attempts["future"])
    await db_session.refresh(attempts["submitted"])
    await db_session.refresh(attempts["expired"])
    await db_session.refresh(attempts["outside_date_range"])
    assert attempts["overdue"].updated_at == fixed_now
    assert attempts["exact"].updated_at == fixed_now
    assert attempts["future"].updated_at == fixed_now - timedelta(days=1)
    assert attempts["submitted"].updated_at == fixed_now - timedelta(days=1)
    assert attempts["expired"].updated_at == fixed_now
    assert attempts["outside_date_range"].status == "submitted"
    assert attempts["outside_date_range"].updated_at == fixed_now

    expired_updated_at = attempts["overdue"].updated_at
    repeated = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params=params,
    )
    assert repeated.status_code == 200
    await db_session.refresh(attempts["overdue"])
    assert attempts["overdue"].updated_at == expired_updated_at
    assert repeated.json()["summary"]["in_progress_count"] == 2
    assert repeated.json()["summary"]["expired_count"] == 1


@pytest.mark.asyncio
async def test_admin_attempt_analytics_requires_admin(client):
    response = await client.get("/api/v1/admin/attempts")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_score_distribution_and_question_analysis_use_filtered_submitted_snapshots(
    client, auth_headers, db_session
):
    admin = (await db_session.execute(select(Admin))).scalar_one()
    assessment = Assessment(
        title="Distribution and question analysis",
        duration_seconds=600,
        passing_score=1,
        status="published",
        created_by=admin.id,
        is_deleted=False,
    )
    other_assessment = Assessment(
        title="Other assessment",
        duration_seconds=600,
        passing_score=1,
        status="published",
        created_by=admin.id,
        is_deleted=False,
    )
    correct_question = Question(question_text="Historically snapshotted question", points=1, is_active=True)
    unanswered_question = Question(question_text="Question with no responses", points=1, is_active=True)
    db_session.add_all([assessment, other_assessment, correct_question, unanswered_question])
    await db_session.flush()

    correct_option = QuestionOption(
        question_id=correct_question.id,
        option_text="Correct",
        is_correct=True,
        display_order=0,
    )
    incorrect_option = QuestionOption(
        question_id=correct_question.id,
        option_text="Incorrect",
        is_correct=False,
        display_order=1,
    )
    db_session.add_all([correct_option, incorrect_option])
    await db_session.flush()

    today = datetime.now(timezone.utc).replace(tzinfo=None)
    scores = [0, 20, 20.9, 21, 40, 41, 60, 61, 80, 81, 100]
    question_attempts = []
    for index, score in enumerate(scores):
        participant = Participant(
            full_name=f"Distribution Participant {index}",
            participant_code=f"DIST-{index}-{UUID(int=index + 1)}",
            session_token_hash=f"distribution-session-{UUID(int=index + 1)}",
        )
        db_session.add(participant)
        await db_session.flush()
        attempt = AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="submitted",
            grading_status="complete",
            percentage=score,
            created_at=today,
        )
        db_session.add(attempt)
        await db_session.flush()
        question_attempts.append(attempt)
        db_session.add_all(
            [
                AttemptQuestionSnapshot(
                    attempt_id=attempt.id,
                    question_id=correct_question.id,
                    question_text="Historically snapshotted question",
                    points=1,
                    display_order=0,
                    options=[
                        {"id": str(correct_option.id), "option_text": "Correct"},
                        {"id": str(incorrect_option.id), "option_text": "Incorrect"},
                    ],
                ),
                AttemptQuestionSnapshot(
                    attempt_id=attempt.id,
                    question_id=unanswered_question.id,
                    question_text="Question with no responses",
                    points=1,
                    display_order=1,
                    options=[],
                ),
            ]
        )
        if index % 3 == 0:
            response = AttemptResponse(
                attempt_id=attempt.id,
                question_id=correct_question.id,
                selected_option_id=correct_option.id,
                is_correct=True,
                score_earned=1,
                time_spent_seconds=12,
            )
            db_session.add(response)
        elif index % 3 == 1:
            response = AttemptResponse(
                attempt_id=attempt.id,
                question_id=correct_question.id,
                selected_option_id=incorrect_option.id,
                is_correct=False,
                score_earned=0,
                time_spent_seconds=9,
            )
            db_session.add(response)

    db_session.add(
        AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=question_attempts[0].participant_id,
            status="submitted",
            grading_status="complete",
            percentage=10,
            created_at=today,
        )
    )

    non_submitted_participant = Participant(
        full_name="In progress participant",
        participant_code="DIST-IN-PROGRESS",
        session_token_hash="distribution-session-in-progress",
    )
    db_session.add(non_submitted_participant)
    await db_session.flush()
    in_progress = AssessmentAttempt(
        assessment_id=assessment.id,
        participant_id=non_submitted_participant.id,
        status="in_progress",
        percentage=90,
        created_at=today,
    )
    db_session.add(in_progress)
    await db_session.flush()
    db_session.add(
        AttemptQuestionSnapshot(
            attempt_id=in_progress.id,
            question_id=correct_question.id,
            question_text="Historically snapshotted question",
            points=1,
            display_order=0,
            options=[],
        )
    )

    other_participant = Participant(
        full_name="Other assessment participant",
        participant_code="DIST-OTHER",
        session_token_hash="distribution-session-other",
    )
    db_session.add(other_participant)
    await db_session.flush()
    other_attempt = AssessmentAttempt(
        assessment_id=other_assessment.id,
        participant_id=other_participant.id,
        status="submitted",
        grading_status="complete",
        percentage=50,
        created_at=today,
    )
    db_session.add(other_attempt)
    await db_session.flush()
    db_session.add(
        AttemptQuestionSnapshot(
            attempt_id=other_attempt.id,
            question_id=correct_question.id,
            question_text="Historically snapshotted question",
            points=1,
            display_order=0,
            options=[],
        )
    )

    old_participant = Participant(
        full_name="Outside date participant",
        participant_code="DIST-OLD",
        session_token_hash="distribution-session-old",
    )
    db_session.add(old_participant)
    await db_session.flush()
    old_attempt = AssessmentAttempt(
        assessment_id=assessment.id,
        participant_id=old_participant.id,
        status="submitted",
        grading_status="complete",
        percentage=50,
        created_at=today - timedelta(days=3),
    )
    db_session.add(old_attempt)
    await db_session.flush()
    db_session.add(
        AttemptQuestionSnapshot(
            attempt_id=old_attempt.id,
            question_id=correct_question.id,
            question_text="Historically snapshotted question",
            points=1,
            display_order=0,
            options=[],
        )
    )

    await db_session.flush()
    response = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={
            "assessment_id": str(assessment.id),
            "date_from": today.date().isoformat(),
            "date_to": today.date().isoformat(),
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["score_distribution"] == [
        {"label": "0–20%", "participant_count": 3},
        {"label": "21–40%", "participant_count": 2},
        {"label": "41–60%", "participant_count": 2},
        {"label": "61–80%", "participant_count": 2},
        {"label": "81–100%", "participant_count": 2},
    ]
    analysis = {item["question_text"]: item for item in body["question_analysis"]}
    assert analysis["Historically snapshotted question"] == {
        "question_id": str(correct_question.id),
        "question_text": "Historically snapshotted question",
        "question_type": "multiple_choice",
        "attempt_count": 11,
        "graded_count": 11,
        "pending_grading_count": 0,
        "correct_count": 4,
        "incorrect_count": 4,
        "unanswered_count": 3,
        "correct_percentage": 36.36,
        "average_score": None,
    }
    assert analysis["Question with no responses"]["attempt_count"] == 11
    assert analysis["Question with no responses"]["unanswered_count"] == 11


@pytest.mark.asyncio
async def test_attempt_detail_uses_snapshot_option_text_and_marks_legacy_key_unavailable(
    client, auth_headers, db_session
):
    admin = (await db_session.execute(select(Admin))).scalar_one()
    assessment = Assessment(
        title="Attempt detail snapshots",
        duration_seconds=600,
        passing_score=1,
        status="published",
        created_by=admin.id,
        is_deleted=False,
    )
    question = Question(question_text="Current question text", points=1, is_active=True)
    db_session.add_all([assessment, question])
    await db_session.flush()
    correct_option = QuestionOption(
        question_id=question.id,
        option_text="Correct snapshot option",
        is_correct=True,
        display_order=0,
    )
    selected_option = QuestionOption(
        question_id=question.id,
        option_text="Selected snapshot option",
        is_correct=False,
        display_order=1,
    )
    db_session.add_all([correct_option, selected_option])
    await db_session.flush()

    details = []
    for suffix, options in (
        (
            "new",
            [
                {"id": str(correct_option.id), "option_text": "Correct snapshot option", "is_correct": True},
                {"id": str(selected_option.id), "option_text": "Selected snapshot option", "is_correct": False},
            ],
        ),
        (
            "legacy",
            [
                {"id": str(correct_option.id), "option_text": "Correct snapshot option"},
                {"id": str(selected_option.id), "option_text": "Selected snapshot option"},
            ],
        ),
    ):
        participant = Participant(
            full_name=f"Detail {suffix}",
            participant_code=f"DETAIL-{suffix}",
            session_token_hash=f"detail-session-{suffix}",
        )
        db_session.add(participant)
        await db_session.flush()
        attempt = AssessmentAttempt(
            assessment_id=assessment.id,
            participant_id=participant.id,
            status="submitted",
            grading_status="complete",
            total_score=0,
            max_possible_score=1,
            percentage=0,
            correct_count=0,
            incorrect_count=1,
            unanswered_count=0,
        )
        db_session.add(attempt)
        await db_session.flush()
        db_session.add(
            AttemptQuestionSnapshot(
                attempt_id=attempt.id,
                question_id=question.id,
                question_text=f"Question text {suffix}",
                points=1,
                display_order=0,
                options=options,
            )
        )
        db_session.add(
            AttemptResponse(
                attempt_id=attempt.id,
                question_id=question.id,
                selected_option_id=selected_option.id,
                is_correct=False,
                score_earned=0,
                time_spent_seconds=17,
            )
        )
        details.append(attempt)

    await db_session.flush()
    new_detail = await client.get(
        f"/api/v1/admin/attempts/{details[0].id}",
        headers=auth_headers,
    )
    legacy_detail = await client.get(
        f"/api/v1/admin/attempts/{details[1].id}",
        headers=auth_headers,
    )

    assert new_detail.status_code == 200
    new_question = new_detail.json()["questions"][0]
    assert new_question["selected_option_text"] == "Selected snapshot option"
    assert new_question["correct_option_text"] == "Correct snapshot option"
    assert new_question["answer_key_available"] is True
    assert new_question["is_correct"] is False
    assert new_question["score_earned"] == 0
    assert new_question["time_spent_seconds"] == 17

    assert legacy_detail.status_code == 200
    legacy_question = legacy_detail.json()["questions"][0]
    assert legacy_question["selected_option_text"] == "Selected snapshot option"
    assert legacy_question["correct_option_text"] is None
    assert legacy_question["answer_key_available"] is False
