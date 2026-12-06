from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.core.security import hash_token
from app.models.admin import Admin
from app.models.assessment import Assessment, AssessmentAccessToken, AssessmentQuestion
from app.models.attempt import AssessmentAttempt, AttemptQuestionSnapshot, AttemptResponse
from app.models.participant import Participant
from app.models.question import Question, QuestionOption


async def create_submitted_essay_attempt(client, db_session):
    admin = (await db_session.execute(select(Admin))).scalar_one()
    assessment = Assessment(
        title="Essay grading assessment",
        duration_seconds=1800,
        passing_score=70,
        max_attempts=2,
        status="published",
        created_by=admin.id,
        is_deleted=False,
    )
    multiple_choice = Question(question_text="Select the answer.", points=2)
    essay = Question(
        question_text="Explain your reasoning.",
        question_type="essay",
        points=5,
        reference_answer="A reference answer.",
        rubric="Award points for explanation.",
    )
    second_essay = Question(
        question_text="Give an example.",
        question_type="essay",
        points=3,
        reference_answer="A valid example.",
        rubric="Award points for a relevant example.",
    )
    db_session.add_all([assessment, multiple_choice, essay, second_essay])
    await db_session.flush()
    correct_option = QuestionOption(
        question_id=multiple_choice.id,
        option_text="Correct",
        is_correct=True,
        display_order=0,
    )
    incorrect_option = QuestionOption(
        question_id=multiple_choice.id,
        option_text="Incorrect",
        is_correct=False,
        display_order=1,
    )
    db_session.add_all([
        correct_option,
        incorrect_option,
        AssessmentQuestion(assessment_id=assessment.id, question_id=multiple_choice.id, display_order=0),
        AssessmentQuestion(assessment_id=assessment.id, question_id=essay.id, display_order=1),
        AssessmentQuestion(assessment_id=assessment.id, question_id=second_essay.id, display_order=2),
    ])
    raw_access_token = f"essay-access-{uuid4()}"
    db_session.add(
        AssessmentAccessToken(
            assessment_id=assessment.id,
            token_hash=hash_token(raw_access_token),
            is_active=True,
        )
    )
    await db_session.flush()

    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={
            "access_token": raw_access_token,
            "full_name": "Essay Grading Participant",
            "participant_code": f"EG-{uuid4()}",
        },
    )
    assert started.status_code == 201
    attempt_id = started.json()["attempt"]["id"]
    session_token = started.json()["session_token"]
    saved_mc = await client.put(
        f"/api/v1/participant/attempts/{attempt_id}/answers",
        headers={"X-Participant-Session": session_token},
        json={"question_id": str(multiple_choice.id), "selected_option_id": str(correct_option.id)},
    )
    assert saved_mc.status_code == 200
    saved_essay = await client.put(
        f"/api/v1/participant/attempts/{attempt_id}/answers",
        headers={"X-Participant-Session": session_token},
        json={"question_id": str(essay.id), "answer_text": "My explanation."},
    )
    assert saved_essay.status_code == 200
    saved_second_essay = await client.put(
        f"/api/v1/participant/attempts/{attempt_id}/answers",
        headers={"X-Participant-Session": session_token},
        json={"question_id": str(second_essay.id), "answer_text": "A suitable example."},
    )
    assert saved_second_essay.status_code == 200
    submitted = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/submit",
        headers={"X-Participant-Session": session_token},
    )
    assert submitted.status_code == 200
    assert submitted.json()["grading_status"] == "pending"
    return admin, assessment, attempt_id, session_token, [essay, second_essay]


@pytest.mark.asyncio
async def test_manual_grading_finalizes_scores_and_analytics_only_after_all_essays(
    client,
    auth_headers,
    db_session,
):
    admin, assessment, attempt_id, session_token, essays = await create_submitted_essay_attempt(client, db_session)
    essay, second_essay = essays
    detail_url = f"/api/v1/admin/attempts/{attempt_id}"
    grade_url = f"{detail_url}/questions/{essay.id}/grade"

    unauthorized = await client.put(grade_url, json={"score": 3, "feedback": "Good"})
    assert unauthorized.status_code == 403

    pending = await client.get(detail_url, headers=auth_headers)
    assert pending.status_code == 200
    essay_review = next(item for item in pending.json()["questions"] if item["question_type"] == "essay")
    assert essay_review["answer_text"] == "My explanation."
    assert essay_review["reference_answer"] == "A reference answer."
    assert essay_review["rubric"] == "Award points for explanation."
    assert essay_review["grading_status"] == "pending"

    pending_analytics = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment.id)},
    )
    pending_summary = pending_analytics.json()["summary"]
    assert pending_summary["submitted_count"] == 1
    assert pending_summary["completed_attempts"] == 0
    assert pending_summary["pending_grading_count"] == 1
    assert pending_summary["average_percentage"] == 0
    assert pending_summary["pass_rate"] == 0
    assert pending_summary["failure_rate"] == 0
    assert all(bucket["participant_count"] == 0 for bucket in pending_analytics.json()["score_distribution"])
    pending_essay_analysis = next(
        item for item in pending_analytics.json()["question_analysis"] if item["question_type"] == "essay"
    )
    assert pending_essay_analysis["pending_grading_count"] == 1
    assert pending_essay_analysis["average_score"] is None

    over_max = await client.put(
        grade_url,
        headers=auth_headers,
        json={"score": 6, "feedback": "Invalid"},
    )
    assert over_max.status_code == 422

    graded = await client.put(
        grade_url,
        headers=auth_headers,
        json={"score": 3, "feedback": "Clear explanation."},
    )
    assert graded.status_code == 200
    assert graded.json()["grading_status"] == "graded"
    assert graded.json()["graded_by"] == str(admin.id)
    assert graded.json()["graded_at"] is not None
    assert graded.json()["answer_text"] == "My explanation."

    still_pending = (await client.get(detail_url, headers=auth_headers)).json()["attempt"]
    assert still_pending["grading_status"] == "pending"
    assert still_pending["total_score"] is None

    graded_second = await client.put(
        f"{detail_url}/questions/{second_essay.id}/grade",
        headers=auth_headers,
        json={"score": 1, "feedback": "Relevant example."},
    )
    assert graded_second.status_code == 200

    finalized = await client.get(detail_url, headers=auth_headers)
    attempt = finalized.json()["attempt"]
    assert attempt["grading_status"] == "complete"
    assert attempt["total_score"] == 6
    assert attempt["max_possible_score"] == 10
    assert attempt["percentage"] == 60
    assert attempt["passed"] is False
    essay_review = next(item for item in finalized.json()["questions"] if item["question_type"] == "essay")
    assert essay_review["score_earned"] == 3
    assert essay_review["grading_feedback"] == "Clear explanation."
    assert essay_review["is_correct"] is None

    finalized_analytics = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment.id)},
    )
    summary = finalized_analytics.json()["summary"]
    assert summary["completed_attempts"] == 1
    assert summary["pending_grading_count"] == 0
    assert summary["average_percentage"] == 60.0
    assert summary["pass_rate"] == 0
    assert summary["failure_rate"] == 100
    essay_analysis = next(
        item for item in finalized_analytics.json()["question_analysis"] if item["question_type"] == "essay"
    )
    assert essay_analysis["average_score"] == 3
    assert essay_analysis["correct_percentage"] is None
    second_essay_analysis = next(
        item
        for item in finalized_analytics.json()["question_analysis"]
        if item["question_text"] == second_essay.question_text
    )
    assert second_essay_analysis["average_score"] == 1

    regraded = await client.put(
        grade_url,
        headers=auth_headers,
        json={"score": 5, "feedback": "Updated feedback."},
    )
    assert regraded.status_code == 200
    updated_attempt = (await client.get(detail_url, headers=auth_headers)).json()["attempt"]
    assert updated_attempt["total_score"] == 8
    assert updated_attempt["percentage"] == 80
    assert updated_attempt["passed"] is True

    regraded_again = await client.put(
        grade_url,
        headers=auth_headers,
        json={"score": 1, "feedback": "Updated again."},
    )
    assert regraded_again.status_code == 200
    updated_attempt = (await client.get(detail_url, headers=auth_headers)).json()["attempt"]
    assert updated_attempt["total_score"] == 4
    assert updated_attempt["percentage"] == 40
    assert updated_attempt["passed"] is False
    assert regraded.json()["answer_text"] == "My explanation."

    unchanged_response = (
        await db_session.execute(
            select(AttemptResponse).where(
                AttemptResponse.attempt_id == UUID(attempt_id),
                AttemptResponse.question_id == essay.id,
            )
        )
    ).scalar_one()
    assert unchanged_response.answer_text == "My explanation."
    assert unchanged_response.grading_feedback == "Updated again."

    after_submit_edit = await client.put(
        f"/api/v1/participant/attempts/{attempt_id}/answers",
        headers={"X-Participant-Session": session_token},
        json={"question_id": str(essay.id), "answer_text": "Changed after submit"},
    )
    assert after_submit_edit.status_code == 409


@pytest.mark.asyncio
async def test_manual_grading_rejects_non_submitted_attempt(client, auth_headers, db_session):
    admin = (await db_session.execute(select(Admin))).scalar_one()
    assessment = Assessment(
        title="In-progress essay grading assessment",
        duration_seconds=1800,
        status="published",
        created_by=admin.id,
    )
    essay = Question(question_text="Essay?", question_type="essay", points=5)
    participant = Participant(full_name="Participant", session_token_hash=f"session-{uuid4()}")
    db_session.add_all([assessment, essay, participant])
    await db_session.flush()
    attempt = AssessmentAttempt(
        assessment_id=assessment.id,
        participant_id=participant.id,
        status="in_progress",
    )
    db_session.add(attempt)
    await db_session.flush()
    db_session.add(
        AttemptQuestionSnapshot(
            attempt_id=attempt.id,
            question_id=essay.id,
            question_text=essay.question_text,
            question_type="essay",
            points=essay.points,
            display_order=0,
            options=[],
        )
    )
    await db_session.flush()

    response = await client.put(
        f"/api/v1/admin/attempts/{attempt.id}/questions/{essay.id}/grade",
        headers=auth_headers,
        json={"score": 0},
    )
    assert response.status_code == 409
