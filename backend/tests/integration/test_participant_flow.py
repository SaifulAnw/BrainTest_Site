from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.core.security import hash_token
from app.models.admin import Admin
from app.models.assessment import Assessment, AssessmentAccessToken, AssessmentQuestion
from app.models.attempt import AssessmentAttempt, AttemptQuestionSnapshot, AttemptResponse
from app.models.integrity import IntegrityEvent
from app.models.participant import Participant
from app.models.question import Question, QuestionOption


async def create_published_assessment(
    db_session,
    *,
    available=False,
    require_email=False,
    require_participant_id=False,
):
    admin = (await db_session.execute(select(Admin))).scalar_one()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    assessment = Assessment(
        title="Participant flow assessment",
        duration_seconds=3600,
        passing_score=70,
        max_attempts=2,
        status="published",
        created_by=admin.id,
        is_deleted=False,
        require_email=require_email,
        require_participant_id=require_participant_id,
        available_from=now - timedelta(minutes=5) if available else None,
        available_until=now + timedelta(hours=2) if available else None,
    )
    db_session.add(assessment)
    await db_session.flush()

    question = Question(
        question_text="Select the correct answer",
        points=2,
        is_active=True,
        is_deleted=False,
    )
    db_session.add(question)
    await db_session.flush()
    correct = QuestionOption(
        question_id=question.id,
        option_text="Correct",
        is_correct=True,
        display_order=0,
    )
    incorrect = QuestionOption(
        question_id=question.id,
        option_text="Incorrect",
        is_correct=False,
        display_order=1,
    )
    db_session.add_all([correct, incorrect])
    db_session.add(AssessmentQuestion(assessment_id=assessment.id, question_id=question.id))

    raw_access_token = f"participant-access-{uuid4()}"
    access_token = AssessmentAccessToken(
        assessment_id=assessment.id,
        token_hash=hash_token(raw_access_token),
        is_active=True,
        expires_at=now + timedelta(hours=1),
    )
    db_session.add(access_token)
    await db_session.flush()
    return assessment, question, correct, access_token, raw_access_token


async def create_timed_out_attempt(
    client,
    db_session,
    *,
    essay_answers: list[str | None],
    essay_points: list[int] | None = None,
    passing_score: int = 70,
    save_multiple_choice: bool = True,
):
    assessment, question, correct_option, _, raw_access_token = await create_published_assessment(db_session)
    assessment.passing_score = passing_score
    points = essay_points or [5] * len(essay_answers)
    essays = [
        Question(
            question_text=f"Timeout essay {index + 1}",
            question_type="essay",
            points=essay_points,
        )
        for index, essay_points in enumerate(points)
    ]
    db_session.add_all(essays)
    await db_session.flush()
    db_session.add_all(
        AssessmentQuestion(
            assessment_id=assessment.id,
            question_id=essay.id,
            display_order=index + 1,
        )
        for index, essay in enumerate(essays)
    )
    await db_session.flush()

    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Timeout Participant"},
    )
    assert started.status_code == 201
    attempt_id = UUID(started.json()["attempt"]["id"])
    session_token = started.json()["session_token"]

    if save_multiple_choice:
        saved = await client.put(
            f"/api/v1/participant/attempts/{attempt_id}/answers",
            headers={"X-Participant-Session": session_token},
            json={"question_id": str(question.id), "selected_option_id": str(correct_option.id)},
        )
        assert saved.status_code == 200

    for essay, answer_text in zip(essays, essay_answers, strict=True):
        if answer_text is not None:
            saved = await client.put(
                f"/api/v1/participant/attempts/{attempt_id}/answers",
                headers={"X-Participant-Session": session_token},
                json={"question_id": str(essay.id), "answer_text": answer_text},
            )
            assert saved.status_code == 200

    event_id = uuid4()
    event = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/integrity-events",
        headers={"X-Participant-Session": session_token},
        json={"event_id": str(event_id), "event_type": "tab_hidden"},
    )
    assert event.status_code == 200

    attempt = await db_session.get(AssessmentAttempt, attempt_id)
    assert attempt is not None
    attempt.deadline = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
    attempt.recovery_token_expires_at = attempt.deadline
    await db_session.flush()
    return assessment, question, correct_option, essays, attempt, session_token, event_id


@pytest.mark.asyncio
async def test_participant_start_save_resume_and_submit(client, auth_headers, db_session):
    assessment, question, correct, _, raw_access_token = await create_published_assessment(
        db_session,
        available=True,
    )
    assessment.passing_score = 70
    question.points = 20

    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={
            "access_token": raw_access_token,
            "full_name": "Test Participant",
            "participant_code": f"PT-{uuid4()}",
        },
    )

    assert started.status_code == 201
    body = started.json()
    assert body["attempt"]["require_fullscreen"] is False
    assert body["attempt"]["disable_copy_paste"] is False
    session_token = body["session_token"]
    attempt_id = body["attempt"]["id"]
    assert body["attempt"]["assessment_id"] == str(assessment.id)
    assert len(body["questions"]) == 1
    assert all("is_correct" not in option for option in body["questions"][0]["options"])
    snapshot = (
        await db_session.execute(
            select(AttemptQuestionSnapshot).where(AttemptQuestionSnapshot.attempt_id == UUID(body["attempt"]["id"]))
        )
    ).scalar_one()
    assert any(option.get("is_correct") is True for option in snapshot.options)

    incorrect = (
        await db_session.execute(
            select(QuestionOption).where(
                QuestionOption.question_id == question.id,
                QuestionOption.id != correct.id,
            )
        )
    ).scalar_one()
    correct.is_correct = False
    incorrect.is_correct = True

    saved = await client.put(
        f"/api/v1/participant/attempts/{attempt_id}/answers",
        headers={"X-Participant-Session": session_token},
        json={"question_id": str(question.id), "selected_option_id": str(correct.id)},
    )
    assert saved.status_code == 200

    resumed = await client.post(
        "/api/v1/participant/sessions/start",
        headers={"X-Participant-Session": session_token},
        json={
            "access_token": raw_access_token,
            "full_name": "Test Participant",
        },
    )
    assert resumed.status_code == 200
    assert resumed.json()["resumed"] is True
    assert resumed.json()["saved_answers"][0]["selected_option_id"] == str(correct.id)
    assert all(
        "is_correct" not in option
        for question_snapshot in resumed.json()["questions"]
        for option in question_snapshot["options"]
    )

    submitted = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/submit",
        headers={"X-Participant-Session": session_token},
    )
    assert submitted.status_code == 200
    result = submitted.json()
    assert result["grading_status"] == "complete"
    assert result["total_score"] == 20
    assert result["max_possible_score"] == 20
    assert result["percentage"] == 100
    assert result["correct_count"] == 1
    assert result["incorrect_count"] == 0
    assert result["unanswered_count"] == 0
    assert result["passed"] is True

    duplicate_submit = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/submit",
        headers={"X-Participant-Session": session_token},
    )
    assert duplicate_submit.status_code == 409


@pytest.mark.asyncio
async def test_timeout_finalizes_saved_answers_and_preserves_integrity_events(
    client,
    auth_headers,
    db_session,
):
    assessment, question, correct_option, essays, attempt, session_token, event_id = await create_timed_out_attempt(
        client,
        db_session,
        essay_answers=["A saved essay response"],
    )
    essay = essays[0]
    attempt_id = attempt.id
    assessment_id = assessment.id
    question_id = question.id
    correct_option_id = correct_option.id
    essay_id = essay.id
    deadline = attempt.deadline
    attempt.status = "expired"
    await db_session.flush()

    state_response = await client.get(
        f"/api/v1/participant/attempts/{attempt_id}/state",
        headers={"X-Participant-Session": session_token},
    )
    assert state_response.status_code == 200
    state = state_response.json()
    assert state["attempt"]["status"] == "submitted"
    assert state["submission"]["submission_type"] == "timeout"
    assert state["submission"]["grading_status"] == "pending"
    assert state["submission"]["submitted_at"] == deadline.isoformat()
    assert {answer["question_id"] for answer in state["saved_answers"]} == {
        str(question_id),
        str(essay_id),
    }

    responses = (
        await db_session.execute(
            select(AttemptResponse).where(AttemptResponse.attempt_id == attempt_id)
        )
    ).scalars().all()
    response_map = {response.question_id: response for response in responses}
    assert response_map[question_id].selected_option_id == correct_option_id
    assert response_map[question_id].score_earned == question.points
    assert response_map[essay_id].answer_text == "A saved essay response"
    assert response_map[essay_id].grading_status == "pending"

    listed = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment_id)},
    )
    assert listed.status_code == 200
    attempt_row = next(row for row in listed.json()["items"] if row["id"] == str(attempt_id))
    assert attempt_row["status"] == "submitted"
    assert attempt_row["submission_type"] == "timeout"
    assert attempt_row["grading_status"] == "pending"
    assert listed.json()["summary"]["pending_grading_count"] == 1

    detail = await client.get(f"/api/v1/admin/attempts/{attempt_id}", headers=auth_headers)
    assert detail.status_code == 200
    detail_body = detail.json()
    assert [event["id"] for event in detail_body["integrity_events"]] == [str(event_id)]
    detail_questions = {item["question_id"]: item for item in detail_body["questions"]}
    assert detail_questions[str(question_id)]["selected_option_id"] == str(correct_option_id)
    assert detail_questions[str(question_id)]["selected_option_text"] == "Correct"
    assert detail_questions[str(essay_id)]["answer_text"] == "A saved essay response"
    assert detail_questions[str(essay_id)]["grading_status"] == "pending"

    duplicate_state = await client.get(
        f"/api/v1/participant/attempts/{attempt_id}/state",
        headers={"X-Participant-Session": session_token},
    )
    assert duplicate_state.status_code == 200
    assert duplicate_state.json()["submission"]["submitted_at"] == state["submission"]["submitted_at"]
    await db_session.refresh(attempt)
    assert attempt.total_score is None

    graded = await client.put(
        f"/api/v1/admin/attempts/{attempt_id}/questions/{essay_id}/grade",
        headers=auth_headers,
        json={"score": 4, "feedback": "Good response."},
    )
    assert graded.status_code == 200
    await db_session.refresh(attempt)
    assert attempt.grading_status == "complete"
    assert attempt.total_score == 6
    assert attempt.max_possible_score == 7
    assert attempt.percentage == 85.71
    assert attempt.passed is True

    graded_detail = await client.get(f"/api/v1/admin/attempts/{attempt_id}", headers=auth_headers)
    assert graded_detail.status_code == 200
    graded_detail_body = graded_detail.json()
    assert graded_detail_body["attempt"]["total_score"] == 6
    assert graded_detail_body["attempt"]["max_possible_score"] == 7
    graded_essay = next(item for item in graded_detail_body["questions"] if item["question_id"] == str(essay_id))
    assert graded_essay["answer_text"] == "A saved essay response"
    assert graded_essay["grading_status"] == "graded"
    assert graded_essay["score_earned"] == 4

    analytics = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment_id)},
    )
    assert analytics.json()["summary"]["completed_attempts"] == 1
    assert analytics.json()["summary"]["pending_grading_count"] == 0
    assert analytics.json()["summary"]["pass_rate"] == 100
    final_list = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment_id)},
    )
    assert final_list.status_code == 200
    final_row = next(row for row in final_list.json()["items"] if row["id"] == str(attempt_id))
    assert final_row["submission_type"] == "timeout"
    assert final_row["grading_status"] == "complete"
    assert final_row["total_score"] == 6
    assert final_row["max_possible_score"] == 7
    assert final_row["percentage"] == 85.71
    assert final_row["passed"] is True


@pytest.mark.asyncio
async def test_timeout_after_ten_saved_answers_keeps_detail_and_scores_them(
    client,
    auth_headers,
    db_session,
):
    assessment, first_question, first_option, _, raw_access_token = await create_published_assessment(db_session)
    additional_questions = [
        Question(
            question_text=f"Saved timeout question {index}",
            points=2,
            is_active=True,
            is_deleted=False,
        )
        for index in range(2, 11)
    ]
    db_session.add_all(additional_questions)
    await db_session.flush()

    additional_options = [
        QuestionOption(
            question_id=question.id,
            option_text=f"Correct option {index}",
            is_correct=True,
            display_order=0,
        )
        for index, question in enumerate(additional_questions, start=2)
    ]
    db_session.add_all(additional_options)
    db_session.add_all(
        AssessmentQuestion(
            assessment_id=assessment.id,
            question_id=question.id,
            display_order=index,
        )
        for index, question in enumerate(additional_questions, start=1)
    )
    await db_session.flush()

    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Ten Answer Participant"},
    )
    assert started.status_code == 201
    attempt_id = UUID(started.json()["attempt"]["id"])
    session_token = started.json()["session_token"]
    question_options = [(first_question, first_option), *zip(additional_questions, additional_options, strict=True)]

    for question, option in question_options:
        saved = await client.put(
            f"/api/v1/participant/attempts/{attempt_id}/answers",
            headers={"X-Participant-Session": session_token},
            json={"question_id": str(question.id), "selected_option_id": str(option.id)},
        )
        assert saved.status_code == 200

    attempt = await db_session.get(AssessmentAttempt, attempt_id)
    assert attempt is not None
    attempt.deadline = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
    attempt.recovery_token_expires_at = attempt.deadline
    await db_session.flush()

    state = await client.get(
        f"/api/v1/participant/attempts/{attempt_id}/state",
        headers={"X-Participant-Session": session_token},
    )
    assert state.status_code == 200
    submission = state.json()["submission"]
    assert submission["submission_type"] == "timeout"
    assert submission["grading_status"] == "complete"
    assert submission["total_score"] == 20
    assert submission["max_possible_score"] == 20
    assert submission["percentage"] == 100
    assert submission["passed"] is True

    responses = (
        await db_session.execute(
            select(AttemptResponse).where(AttemptResponse.attempt_id == attempt_id)
        )
    ).scalars().all()
    assert len(responses) == 10
    assert all(response.selected_option_id is not None for response in responses)
    assert all(response.score_earned == 2 for response in responses)

    detail = await client.get(f"/api/v1/admin/attempts/{attempt_id}", headers=auth_headers)
    assert detail.status_code == 200
    detail_questions = {item["question_id"]: item for item in detail.json()["questions"]}
    assert len(detail_questions) == 10
    assert all(item["selected_option_id"] is not None for item in detail_questions.values())
    assert all(item["selected_option_text"].startswith("Correct") for item in detail_questions.values())

    attempts = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment.id)},
    )
    assert attempts.status_code == 200
    row = next(item for item in attempts.json()["items"] if item["id"] == str(attempt_id))
    assert row["submission_type"] == "timeout"
    assert row["total_score"] == 20
    assert row["max_possible_score"] == 20
    assert row["passed"] is True


@pytest.mark.parametrize("operation", ["save_answer", "integrity_event", "submit"])
@pytest.mark.asyncio
async def test_timed_out_attempt_rejects_late_participant_actions(
    operation,
    client,
    auth_headers,
    db_session,
):
    _, question, correct_option, _, attempt, session_token, _ = await create_timed_out_attempt(
        client,
        db_session,
        essay_answers=["A saved essay response"],
    )
    attempt_id = attempt.id

    state_response = await client.get(
        f"/api/v1/participant/attempts/{attempt_id}/state",
        headers={"X-Participant-Session": session_token},
    )
    assert state_response.status_code == 200
    assert state_response.json()["attempt"]["status"] == "submitted"

    if operation == "save_answer":
        response = await client.put(
            f"/api/v1/participant/attempts/{attempt_id}/answers",
            headers={"X-Participant-Session": session_token},
            json={
                "question_id": str(question.id),
                "selected_option_id": str(correct_option.id),
            },
        )
    elif operation == "integrity_event":
        response = await client.post(
            f"/api/v1/participant/attempts/{attempt_id}/integrity-events",
            headers={"X-Participant-Session": session_token},
            json={"event_id": str(uuid4()), "event_type": "focus_lost"},
        )
    else:
        response = await client.post(
            f"/api/v1/participant/attempts/{attempt_id}/submit",
            headers={"X-Participant-Session": session_token},
        )

    assert response.status_code == 409


@pytest.mark.asyncio
async def test_timeout_blank_essays_are_zero_and_do_not_block_other_grading(
    client,
    auth_headers,
    db_session,
):
    assessment, _, _, essays, attempt, session_token, _ = await create_timed_out_attempt(
        client,
        db_session,
        essay_answers=["Answered essay", None],
        essay_points=[5, 3],
        passing_score=40,
    )
    answered_essay, blank_essay = essays
    listed = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment.id)},
    )
    assert listed.status_code == 200
    listed_attempt = next(row for row in listed.json()["items"] if row["id"] == str(attempt.id))
    assert listed_attempt["status"] == "submitted"
    assert listed_attempt["submission_type"] == "timeout"
    assert listed_attempt["grading_status"] == "pending"

    state = await client.get(
        f"/api/v1/participant/attempts/{attempt.id}/state",
        headers={"X-Participant-Session": session_token},
    )
    assert state.status_code == 200
    assert state.json()["submission"]["grading_status"] == "pending"

    responses = (
        await db_session.execute(
            select(AttemptResponse).where(AttemptResponse.attempt_id == attempt.id)
        )
    ).scalars().all()
    response_map = {response.question_id: response for response in responses}
    assert response_map[answered_essay.id].grading_status == "pending"
    assert response_map[blank_essay.id].answer_text is None
    assert response_map[blank_essay.id].score_earned == 0
    assert response_map[blank_essay.id].grading_status == "not_required"

    graded = await client.put(
        f"/api/v1/admin/attempts/{attempt.id}/questions/{answered_essay.id}/grade",
        headers=auth_headers,
        json={"score": 2, "feedback": "Partial credit."},
    )
    assert graded.status_code == 200
    await db_session.refresh(attempt)
    assert attempt.grading_status == "complete"
    assert attempt.total_score == 4
    assert attempt.max_possible_score == 10
    assert attempt.percentage == 40
    assert attempt.passed is True

    analytics = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment.id)},
    )
    assert analytics.status_code == 200
    assert analytics.json()["summary"]["completed_attempts"] == 1
    assert analytics.json()["summary"]["pass_rate"] == 100
    essay_analysis = {item["question_id"]: item for item in analytics.json()["question_analysis"]}
    assert essay_analysis[str(blank_essay.id)]["average_score"] == 0
    assert essay_analysis[str(blank_essay.id)]["graded_count"] == 1


@pytest.mark.asyncio
async def test_timeout_with_all_essays_blank_completes_at_zero(
    client,
    auth_headers,
    db_session,
):
    assessment, _, _, essays, attempt, session_token, _ = await create_timed_out_attempt(
        client,
        db_session,
        essay_answers=[None, None],
        essay_points=[5, 3],
        save_multiple_choice=False,
    )
    state = await client.get(
        f"/api/v1/participant/attempts/{attempt.id}/state",
        headers={"X-Participant-Session": session_token},
    )
    assert state.status_code == 200
    submission = state.json()["submission"]
    assert submission["submission_type"] == "timeout"
    assert submission["grading_status"] == "complete"
    assert submission["total_score"] == 0
    assert submission["max_possible_score"] == 10
    assert submission["percentage"] == 0
    assert submission["passed"] is False
    assert submission["unanswered_count"] == 3

    responses = (
        await db_session.execute(
            select(AttemptResponse).where(
                AttemptResponse.attempt_id == attempt.id,
                AttemptResponse.question_id.in_([essay.id for essay in essays]),
            )
        )
    ).scalars().all()
    assert len(responses) == 2
    assert all(response.score_earned == 0 for response in responses)
    assert all(response.grading_status == "not_required" for response in responses)

    listed = await client.get(
        "/api/v1/admin/attempts",
        headers=auth_headers,
        params={"assessment_id": str(assessment.id)},
    )
    assert listed.status_code == 200
    row = next(item for item in listed.json()["items"] if item["id"] == str(attempt.id))
    assert row["submission_type"] == "timeout"
    assert row["grading_status"] == "complete"
    assert listed.json()["summary"]["pending_grading_count"] == 0


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("earned_score", "expected_passed"),
    [(69, False), (70, True), (100, True)],
)
async def test_submission_uses_percentage_for_passing_grade(
    client,
    auth_headers,
    db_session,
    earned_score,
    expected_passed,
):
    assessment, question, correct_option, _, raw_access_token = await create_published_assessment(db_session)
    assessment.passing_score = 70
    question.points = 69

    additional_questions = [
        Question(question_text=f"Question {points}", points=points, is_active=True, is_deleted=False)
        for points in (1, 30)
    ]
    db_session.add_all(additional_questions)
    await db_session.flush()

    additional_options = [
        QuestionOption(
            question_id=additional_question.id,
            option_text="Correct",
            is_correct=True,
            display_order=0,
        )
        for additional_question in additional_questions
    ]
    db_session.add_all(additional_options)
    db_session.add_all(
        AssessmentQuestion(
            assessment_id=assessment.id,
            question_id=additional_question.id,
            display_order=index + 1,
        )
        for index, additional_question in enumerate(additional_questions)
    )
    await db_session.flush()

    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Percentage Participant"},
    )
    assert started.status_code == 201
    attempt_id = started.json()["attempt"]["id"]
    session_token = started.json()["session_token"]

    question_options = [
        (question, correct_option),
        *zip(additional_questions, additional_options, strict=True),
    ]
    selected_score = 0
    for submitted_question, option in question_options:
        if selected_score + submitted_question.points <= earned_score:
            answer = await client.put(
                f"/api/v1/participant/attempts/{attempt_id}/answers",
                headers={"X-Participant-Session": session_token},
                json={"question_id": str(submitted_question.id), "selected_option_id": str(option.id)},
            )
            assert answer.status_code == 200
            selected_score += submitted_question.points

    submitted = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/submit",
        headers={"X-Participant-Session": session_token},
    )
    assert submitted.status_code == 200
    assert submitted.json()["percentage"] == earned_score
    assert submitted.json()["passed"] is expected_passed


@pytest.mark.asyncio
async def test_essay_answer_is_saved_restored_and_left_pending_at_submission(client, auth_headers, db_session):
    assessment, _, _, _, raw_access_token = await create_published_assessment(db_session)
    essay = Question(
        question_text="Explain your reasoning.",
        question_type="essay",
        points=5,
        reference_answer="A reference answer.",
        rubric="Award points for explanation.",
    )
    db_session.add(essay)
    await db_session.flush()
    db_session.add(AssessmentQuestion(assessment_id=assessment.id, question_id=essay.id))
    await db_session.flush()

    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Essay Participant"},
    )
    assert started.status_code == 201
    attempt_id = started.json()["attempt"]["id"]
    session_token = started.json()["session_token"]
    essay_snapshot = next(item for item in started.json()["questions"] if item["question_type"] == "essay")
    assert essay_snapshot["options"] == []
    assert "reference_answer" not in essay_snapshot
    assert "rubric" not in essay_snapshot

    saved = await client.put(
        f"/api/v1/participant/attempts/{attempt_id}/answers",
        headers={"X-Participant-Session": session_token},
        json={
            "question_id": str(essay.id),
            "selected_option_id": None,
            "answer_text": "My free-text response.",
        },
    )
    assert saved.status_code == 200
    assert saved.json()["answer_text"] == "My free-text response."

    resumed = await client.post(
        "/api/v1/participant/sessions/start",
        headers={"X-Participant-Session": session_token},
        json={"access_token": raw_access_token, "full_name": "Essay Participant"},
    )
    assert resumed.status_code == 200
    assert next(item for item in resumed.json()["saved_answers"] if item["question_id"] == str(essay.id))[
        "answer_text"
    ] == "My free-text response."

    submitted = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/submit",
        headers={"X-Participant-Session": session_token},
    )
    assert submitted.status_code == 200
    result = submitted.json()
    assert result["grading_status"] == "pending"
    assert result["max_possible_score"] == 7
    assert result["total_score"] is None
    assert result["percentage"] is None
    assert result["passed"] is None
    assert result["correct_count"] is None

    essay_response = (
        await db_session.execute(
            select(AttemptResponse).where(
                AttemptResponse.attempt_id == UUID(attempt_id),
                AttemptResponse.question_id == essay.id,
            )
        )
    ).scalar_one()
    assert essay_response.answer_text == "My free-text response."
    assert essay_response.grading_status == "pending"
    assert essay_response.is_correct is None
    assert essay_response.score_earned is None


@pytest.mark.asyncio
async def test_submitted_attempt_rejects_answer_updates(client, auth_headers, db_session):
    _, question, correct, _, raw_access_token = await create_published_assessment(db_session)
    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={
            "access_token": raw_access_token,
            "full_name": "Locked Attempt Participant",
        },
    )
    attempt_id = started.json()["attempt"]["id"]
    session_token = started.json()["session_token"]
    question_id = question.id

    submitted = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/submit",
        headers={"X-Participant-Session": session_token},
    )
    assert submitted.status_code == 200

    update = await client.put(
        f"/api/v1/participant/attempts/{attempt_id}/answers",
        headers={"X-Participant-Session": session_token},
        json={"question_id": str(question_id), "selected_option_id": str(correct.id)},
    )
    assert update.status_code == 409


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("violation_action", "expected_status", "expected_review_status"),
    [
        ("warn", "in_progress", "no_issues"),
        ("flag", "in_progress", "flagged"),
        ("terminate", "terminated", "no_issues"),
    ],
)
async def test_integrity_event_deduplicates_and_applies_threshold_action(
    client,
    auth_headers,
    db_session,
    violation_action,
    expected_status,
    expected_review_status,
):
    assessment, _, _, _, raw_access_token = await create_published_assessment(db_session)
    assessment.max_violations = 2
    assessment.violation_action = violation_action
    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Integrity participant"},
    )
    attempt_id = started.json()["attempt"]["id"]
    session_token = started.json()["session_token"]
    event_url = f"/api/v1/participant/attempts/{attempt_id}/integrity-events"
    first_event_id = str(uuid4())

    first = await client.post(
        event_url,
        headers={"X-Participant-Session": session_token},
        json={"event_id": first_event_id, "event_type": "tab_hidden"},
    )
    assert first.status_code == 200
    assert first.json()["violation_count"] == 1
    assert first.json()["action_applied"] == "none"

    duplicate = await client.post(
        event_url,
        headers={"X-Participant-Session": session_token},
        json={"event_id": first_event_id, "event_type": "tab_hidden"},
    )
    assert duplicate.status_code == 200
    assert duplicate.json()["duplicate"] is True
    assert duplicate.json()["violation_count"] == 1

    second = await client.post(
        event_url,
        headers={"X-Participant-Session": session_token},
        json={"event_id": str(uuid4()), "event_type": "tab_hidden"},
    )
    assert second.status_code == 200
    assert second.json()["violation_count"] == 2
    assert second.json()["action_applied"] == violation_action
    assert second.json()["attempt_status"] == expected_status
    assert second.json()["integrity_review_status"] == expected_review_status

    if violation_action == "terminate":
        state = await client.get(
            f"/api/v1/participant/attempts/{attempt_id}/state",
            headers={"X-Participant-Session": session_token},
        )
        assert state.status_code == 200
        assert state.json()["attempt"]["status"] == "terminated"

    detail = await client.get(
        f"/api/v1/admin/attempts/{attempt_id}",
        headers=auth_headers,
    )
    assert detail.status_code == 200
    assert detail.json()["violation_count"] == 2
    assert detail.json()["integrity_review_status"] == expected_review_status
    assert len(detail.json()["integrity_events"]) == 2

    events = (
        await db_session.execute(
            select(IntegrityEvent).where(IntegrityEvent.attempt_id == UUID(attempt_id))
        )
    ).scalars().all()
    assert len(events) == 2

    if violation_action == "terminate":
        saved_after_termination = await client.put(
            f"/api/v1/participant/attempts/{attempt_id}/answers",
            headers={"X-Participant-Session": session_token},
            json={"question_id": str(uuid4()), "selected_option_id": None},
        )
        assert saved_after_termination.status_code == 409


@pytest.mark.asyncio
async def test_integrity_event_id_cannot_be_reused_with_different_data(client, auth_headers, db_session):
    _, _, _, _, raw_access_token = await create_published_assessment(db_session)
    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Dedupe participant"},
    )
    attempt_id = started.json()["attempt"]["id"]
    session_token = started.json()["session_token"]
    event_url = f"/api/v1/participant/attempts/{attempt_id}/integrity-events"
    event_id = str(uuid4())

    accepted = await client.post(
        event_url,
        headers={"X-Participant-Session": session_token},
        json={"event_id": event_id, "event_type": "tab_hidden"},
    )
    assert accepted.status_code == 200

    reused = await client.post(
        event_url,
        headers={"X-Participant-Session": session_token},
        json={"event_id": event_id, "event_type": "focus_lost"},
    )
    assert reused.status_code == 409


@pytest.mark.asyncio
async def test_integrity_event_rejects_disabled_policy_types(client, auth_headers, db_session):
    _, _, _, _, raw_access_token = await create_published_assessment(db_session)
    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Policy participant"},
    )
    attempt_id = started.json()["attempt"]["id"]
    response = await client.post(
        f"/api/v1/participant/attempts/{attempt_id}/integrity-events",
        headers={"X-Participant-Session": started.json()["session_token"]},
        json={"event_id": str(uuid4()), "event_type": "copy_blocked"},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_integrity_event_requires_valid_session_token(client, auth_headers, db_session):
    _, _, _, _, raw_access_token = await create_published_assessment(db_session)
    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Unauthenticated integrity participant"},
    )
    response = await client.post(
        f"/api/v1/participant/attempts/{started.json()['attempt']['id']}/integrity-events",
        json={"event_id": str(uuid4()), "event_type": "tab_hidden"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_expired_attempt_is_marked_before_expired_credential_rejection(
    client,
    auth_headers,
    db_session,
):
    assessment, _, _, _, _ = await create_published_assessment(db_session)
    participant = Participant(
        full_name="Expired Participant",
        participant_code=f"EX-{uuid4()}",
        session_token_hash=hash_token(f"participant-session-{uuid4()}"),
    )
    db_session.add(participant)
    await db_session.flush()
    expired_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)
    raw_session_token = f"expired-session-{uuid4()}"
    attempt = AssessmentAttempt(
        assessment_id=assessment.id,
        participant_id=participant.id,
        status="in_progress",
        started_at=expired_at - timedelta(hours=1),
        deadline=expired_at,
        recovery_token_hash=hash_token(raw_session_token),
        recovery_token_expires_at=expired_at,
    )
    db_session.add(attempt)
    await db_session.flush()

    response = await client.get(
        f"/api/v1/participant/attempts/{attempt.id}/state",
        headers={"X-Participant-Session": raw_session_token},
    )

    assert response.status_code == 200
    assert response.json()["attempt"]["status"] == "submitted"
    assert response.json()["submission"]["submission_type"] == "timeout"
    assert response.json()["attempt"]["grading_status"] == "complete"
    await db_session.refresh(attempt)
    assert attempt.status == "submitted"
    assert attempt.submission_type == "timeout"


@pytest.mark.asyncio
async def test_expired_access_token_is_rejected(client, auth_headers, db_session):
    assessment, _, _, _, _ = await create_published_assessment(db_session)
    expired_raw_token = f"expired-access-{uuid4()}"
    token = AssessmentAccessToken(
        assessment_id=assessment.id,
        token_hash=hash_token(expired_raw_token),
        is_active=True,
        expires_at=datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1),
    )
    db_session.add(token)
    await db_session.flush()

    response = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": expired_raw_token, "full_name": "Expired Token User"},
    )

    assert response.status_code == 401


@pytest.mark.asyncio
async def test_inactive_access_token_is_rejected(client, auth_headers, db_session):
    assessment, _, _, _, raw_access_token = await create_published_assessment(db_session)
    token = (
        await db_session.execute(
            select(AssessmentAccessToken).where(
                AssessmentAccessToken.assessment_id == assessment.id,
            )
        )
    ).scalar_one()
    token.is_active = False

    response = await client.post(
        "/api/v1/participant/sessions/start",
        json={"access_token": raw_access_token, "full_name": "Inactive Token User"},
    )

    assert response.status_code == 401


@pytest.mark.asyncio
async def test_required_participant_email_is_enforced(client, auth_headers, db_session):
    _, _, _, _, raw_access_token = await create_published_assessment(
        db_session,
        require_email=True,
    )
    response = await client.post(
        "/api/v1/participant/sessions/start",
        json={
            "access_token": raw_access_token,
            "full_name": "Identity Participant",
        },
    )
    assert response.status_code == 422
    assert "email is required" in response.json()["error"]["message"].lower()


@pytest.mark.asyncio
async def test_required_participant_id_is_enforced(client, auth_headers, db_session):
    _, _, _, _, raw_access_token = await create_published_assessment(
        db_session,
        require_participant_id=True,
    )
    response = await client.post(
        "/api/v1/participant/sessions/start",
        json={
            "access_token": raw_access_token,
            "full_name": "Identity Participant",
        },
    )
    assert response.status_code == 422
    assert "participant id is required" in response.json()["error"]["message"].lower()


@pytest.mark.asyncio
async def test_required_participant_email_is_saved(client, auth_headers, db_session):
    _, _, _, _, raw_access_token = await create_published_assessment(
        db_session,
        require_email=True,
        require_participant_id=True,
    )
    code = f"ID-{uuid4()}"
    started = await client.post(
        "/api/v1/participant/sessions/start",
        json={
            "access_token": raw_access_token,
            "full_name": "Identity Participant",
            "email": "identity@example.com",
            "participant_code": code,
        },
    )
    assert started.status_code == 201
    participant = (
        await db_session.execute(select(Participant).where(Participant.participant_code == code))
    ).scalar_one()
    assert participant.email == "identity@example.com"
