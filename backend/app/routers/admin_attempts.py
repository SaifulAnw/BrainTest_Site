from __future__ import annotations

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_admin, get_db
from app.core.exceptions import NotFoundError
from app.models.admin import Admin
from app.schemas.admin_attempt import (
    AdminAttemptDetailResponse,
    AdminAttemptListItem,
    AdminAttemptListResponse,
    AdminAttemptQuestionAnalysis,
    AdminAttemptQuestionReview,
    AdminAttemptScoreBucket,
    AdminAttemptSummary,
    AdminIntegrityEvent,
    ManualGradeRequest,
)
from app.services.admin_attempt_service import AdminAttemptService

router = APIRouter(prefix="/admin/attempts", tags=["admin-attempts"])


@router.get("", response_model=AdminAttemptListResponse)
async def list_admin_attempts(
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=20, ge=1, le=100),
    status: str | None = None,
    assessment_id: UUID | None = None,
    search: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminAttemptListResponse:
    summary_data, score_distribution, question_analysis, total, rows = await AdminAttemptService(db).list_attempts(
        page,
        per_page,
        status,
        assessment_id,
        search,
        date_from,
        date_to,
    )

    items = [
        AdminAttemptListItem(
            id=attempt.id,
            assessment_id=attempt.assessment_id,
            assessment_title=assessment_title,
            participant_id=attempt.participant_id,
            participant_name=participant_name,
            participant_code=participant_code,
            status=attempt.status,
            submission_type=attempt.submission_type,
            grading_status=attempt.grading_status,
            started_at=attempt.started_at,
            deadline=attempt.deadline,
            submitted_at=attempt.submitted_at,
            total_score=attempt.total_score,
            max_possible_score=attempt.max_possible_score,
            percentage=attempt.percentage,
            passed=attempt.passed,
        )
        for attempt, assessment_title, participant_name, participant_code in rows
    ]

    summary = AdminAttemptSummary(**summary_data)

    return AdminAttemptListResponse(
        summary=summary,
        score_distribution=[AdminAttemptScoreBucket(**bucket) for bucket in score_distribution],
        question_analysis=[AdminAttemptQuestionAnalysis(**item) for item in question_analysis],
        items=items,
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{attempt_id}", response_model=AdminAttemptDetailResponse)
async def get_admin_attempt_detail(
    attempt_id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminAttemptDetailResponse:
    service = AdminAttemptService(db)
    row = await service.get_detail(attempt_id)

    if row is None:
        raise NotFoundError("Attempt not found")

    attempt, assessment_title, participant_name, participant_code = row

    snapshots = await service.repo.get_snapshots(attempt.id)
    responses = await service.repo.get_responses(attempt.id)
    integrity_events = await service.repo.get_integrity_events(attempt.id)
    resp_map = {r.question_id: r for r in responses}

    questions = [_build_question_review(snap, resp_map.get(snap.question_id)) for snap in snapshots]

    return AdminAttemptDetailResponse(
        attempt=AdminAttemptListItem(
            id=attempt.id,
            assessment_id=attempt.assessment_id,
            assessment_title=assessment_title,
            participant_id=attempt.participant_id,
            participant_name=participant_name,
            participant_code=participant_code,
            status=attempt.status,
            submission_type=attempt.submission_type,
            grading_status=attempt.grading_status,
            started_at=attempt.started_at,
            deadline=attempt.deadline,
            submitted_at=attempt.submitted_at,
            total_duration_seconds=attempt.total_duration_seconds,
            total_score=attempt.total_score,
            max_possible_score=attempt.max_possible_score,
            percentage=attempt.percentage,
            passed=attempt.passed,
        ),
        violation_count=attempt.violation_count,
        integrity_review_status=attempt.integrity_review_status,
        integrity_events=[
            AdminIntegrityEvent(
                id=event.id,
                event_type=event.event_type,
                severity=event.severity,
                duration_seconds=event.duration_seconds,
                occurred_at=event.occurred_at,
            )
            for event in integrity_events
        ],
        correct_count=attempt.correct_count,
        incorrect_count=attempt.incorrect_count,
        unanswered_count=attempt.unanswered_count,
        questions=questions,
    )


@router.put(
    "/{attempt_id}/questions/{question_id}/grade",
    response_model=AdminAttemptQuestionReview,
)
async def grade_admin_attempt_question(
    attempt_id: UUID,
    question_id: UUID,
    body: ManualGradeRequest,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminAttemptQuestionReview:
    service = AdminAttemptService(db)
    await service.grade_question(attempt_id, question_id, body, admin.id)
    snapshot = await service.repo.get_snapshot_for_question(attempt_id, question_id)
    response = await service.repo.get_response_for_question_for_update(attempt_id, question_id)
    if snapshot is None or response is None:
        raise NotFoundError("Graded essay response not found")
    return _build_question_review(snapshot, response)


def _build_question_review(snapshot, response) -> AdminAttemptQuestionReview:
    options = snapshot.options if isinstance(snapshot.options, list) else []
    selected_option_id = response.selected_option_id if response else None
    selected_option_text = next(
        (
            str(option["option_text"])
            for option in options
            if isinstance(option, dict) and str(option.get("id")) == str(selected_option_id) and "option_text" in option
        ),
        None,
    )
    answer_key_available = any(
        isinstance(option, dict) and isinstance(option.get("is_correct"), bool) for option in options
    )
    correct_option_text = next(
        (
            str(option["option_text"])
            for option in options
            if isinstance(option, dict) and option.get("is_correct") is True and "option_text" in option
        ),
        None,
    )
    return AdminAttemptQuestionReview(
        question_id=snapshot.question_id,
        display_order=snapshot.display_order,
        question_text=snapshot.question_text,
        question_type=snapshot.question_type,
        points=snapshot.points,
        reference_answer=snapshot.reference_answer,
        rubric=snapshot.rubric,
        selected_option_id=selected_option_id,
        selected_option_text=selected_option_text,
        answer_text=response.answer_text if response else None,
        is_correct=response.is_correct if response else None,
        answer_key_available=answer_key_available,
        correct_option_text=correct_option_text,
        score_earned=response.score_earned if response else None,
        grading_status=response.grading_status if response else "not_started",
        grading_feedback=response.grading_feedback if response else None,
        graded_by=response.graded_by if response else None,
        graded_at=response.graded_at if response else None,
        time_spent_seconds=response.time_spent_seconds if response else None,
        responded_at=response.responded_at if response else None,
    )
