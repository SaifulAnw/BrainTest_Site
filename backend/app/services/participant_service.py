import random
import re
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, UnauthorizedError, ValidationError
from app.core.security import hash_token
from app.models.attempt import AssessmentAttempt, AttemptQuestionSnapshot, AttemptResponse
from app.models.integrity import IntegrityEvent
from app.models.participant import Participant
from app.repositories.participant_repo import ParticipantRepository
from app.schemas.participant import (
    AttemptStateResponse,
    IntegrityAction,
    IntegrityEventRequest,
    IntegrityEventResponse,
    ParticipantAttemptOut,
    ParticipantStartRequest,
    ParticipantStartResponse,
    SaveAnswerRequest,
    SavedAnswerOut,
    SnapshotOptionOut,
    SnapshotQuestionOut,
    SubmitAttemptRequest,
    SubmitAttemptResponse,
)


def validate_attempt_credential(
    attempt: AssessmentAttempt,
    raw_token: str | None,
    now: datetime,
    *,
    check_expiry: bool = True,
) -> None:
    if not raw_token:
        raise UnauthorizedError("Session credential is required")
    if not attempt.recovery_token_hash:
        raise UnauthorizedError("Attempt has no recovery credential")
    if check_expiry and attempt.recovery_token_expires_at is not None and now >= attempt.recovery_token_expires_at:
        raise UnauthorizedError("Session credential has expired")
    if hash_token(raw_token) != attempt.recovery_token_hash:
        raise UnauthorizedError("Invalid session credential")


class ParticipantService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.repo = ParticipantRepository(db)

    @staticmethod
    def _utc_now() -> datetime:
        return datetime.now(timezone.utc).replace(tzinfo=None)

    async def start_session(
        self,
        payload: ParticipantStartRequest,
        session_token: str | None = None,
    ) -> ParticipantStartResponse:
        now = self._utc_now()
        expired_changed = False

        try:
            token_row = await self.repo.get_access_token(payload.access_token.strip())
            if token_row is None or not token_row.is_active:
                raise UnauthorizedError("Invalid or inactive access token")
            if token_row.expires_at is not None and now >= token_row.expires_at:
                raise UnauthorizedError("Access token has expired")

            assessment = await self.repo.get_assessment_for_update(token_row.assessment_id)
            if assessment is None or assessment.is_deleted:
                raise NotFoundError("Assessment not found")
            if assessment.status != "published":
                raise ValidationError("Assessment is not published")
            if assessment.available_from is not None and now < assessment.available_from:
                raise ValidationError("Assessment is not yet available")
            if assessment.available_until is not None and now >= assessment.available_until:
                raise ValidationError("Assessment availability window has ended")

            provided_token = (session_token or payload.session_token or "").strip() or None
            if provided_token is not None:
                candidate_attempt = await self.repo.find_attempt_by_recovery_hash_for_update(
                    assessment_id=assessment.id,
                    recovery_token_hash=hash_token(provided_token),
                )
                if candidate_attempt is None:
                    raise UnauthorizedError("Invalid session credential")
                if (
                    candidate_attempt.deadline is not None
                    and now >= candidate_attempt.deadline
                    and candidate_attempt.status in {"in_progress", "expired"}
                ):
                    await self._finalize_attempt_if_due(candidate_attempt, now)
                    await self.db.commit()
                    raise UnauthorizedError("Attempt has expired")
                if candidate_attempt.status != "in_progress":
                    raise UnauthorizedError("Attempt is not active")

                validate_attempt_credential(candidate_attempt, provided_token, now)
                snapshots = await self.repo.get_snapshots_by_attempt(candidate_attempt.id)
                responses = await self.repo.list_responses_by_attempt(candidate_attempt.id)
                saved_answers = [
                    SavedAnswerOut(
                        question_id=r.question_id,
                        selected_option_id=r.selected_option_id,
                        answer_text=r.answer_text,
                        responded_at=r.responded_at,
                    )
                    for r in responses
                ]
                await self.db.commit()
                return ParticipantStartResponse(
                    session_token=None,
                    resumed=True,
                    attempt=self._to_attempt_out(candidate_attempt, assessment),
                    questions=self._build_snapshot_items(snapshots),
                    saved_answers=saved_answers,
                )

            full_name = payload.full_name.strip()
            if not full_name:
                raise ValidationError("Full name is required")

            code = (
                payload.participant_code.strip()
                if payload.participant_code and payload.participant_code.strip()
                else None
            )
            email = payload.email.strip() if payload.email and payload.email.strip() else None
            if assessment.require_email and not email:
                raise ValidationError("Email is required")
            if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
                raise ValidationError("A valid email address is required")
            participant = await self._resolve_or_create_participant(
                require_participant_id=bool(assessment.require_participant_id),
                full_name=full_name,
                participant_code=code,
                email=email,
            )

            existing_in_progress = await self.repo.get_in_progress_attempt_for_update(
                assessment_id=assessment.id,
                participant_id=participant.id,
            )
            if existing_in_progress is not None:
                if existing_in_progress.deadline is not None and now >= existing_in_progress.deadline:
                    await self._finalize_attempt_if_due(existing_in_progress, now)
                    expired_changed = True
                else:
                    raise UnauthorizedError("Valid session credential is required to resume an active attempt")

            ended_count = await self.repo.count_ended_attempts(assessment.id, participant.id)
            if assessment.max_attempts is not None and ended_count >= assessment.max_attempts:
                if expired_changed:
                    await self.db.commit()
                raise ConflictError("Maximum attempt limit reached for this assessment")

            eligible = await self.repo.get_eligible_questions(assessment.id)
            if not eligible:
                raise ValidationError("No active questions available for this assessment")

            raw_session_token = secrets.token_urlsafe(32)
            token_hash = hash_token(raw_session_token)
            deadline = now + timedelta(seconds=assessment.duration_seconds)

            attempt = await self.repo.create_attempt(
                assessment_id=assessment.id,
                participant_id=participant.id,
                started_at=now,
                deadline=deadline,
                recovery_token_hash=token_hash,
                recovery_token_expires_at=deadline,
            )

            selected = list(eligible)
            if assessment.randomize_questions:
                random.shuffle(selected)
            if assessment.question_count is not None and assessment.question_count < len(selected):
                selected = selected[: assessment.question_count]

            options_map = await self.repo.get_options_by_question_ids([q.id for q in selected])
            snapshots = self._build_snapshots(attempt.id, selected, options_map)
            await self.repo.create_snapshots(snapshots)
            await self.db.commit()

            return ParticipantStartResponse(
                session_token=raw_session_token,
                resumed=False,
                attempt=self._to_attempt_out(attempt, assessment),
                questions=self._build_snapshot_items(snapshots),
            )
        except Exception:
            await self.db.rollback()
            raise

    async def _resolve_or_create_participant(
        self,
        require_participant_id: bool,
        full_name: str,
        participant_code: str | None,
        email: str | None,
    ) -> Participant:
        if require_participant_id and not participant_code:
            raise ValidationError("Participant ID is required")
        if participant_code:
            existing = await self.repo.find_by_participant_code(participant_code)
            if existing is not None:
                return existing
        initial_hash = hash_token(secrets.token_urlsafe(32))
        return await self.repo.create_participant(
            full_name=full_name,
            email=email,
            participant_code=participant_code,
            session_token_hash=initial_hash,
        )

    async def _get_verified_active_attempt(
        self,
        attempt_id: UUID,
        raw_session_token: str | None,
        now: datetime,
    ) -> AssessmentAttempt:
        attempt = await self.repo.get_attempt_for_update(attempt_id)
        if attempt is None:
            raise NotFoundError("Attempt not found")
        validate_attempt_credential(
            attempt,
            raw_session_token,
            now,
            check_expiry=False,
        )

        if attempt.deadline is not None and now >= attempt.deadline:
            if attempt.status in {"in_progress", "expired"}:
                finalized = await self._finalize_attempt_if_due(attempt, now)
                if finalized:
                    await self.db.commit()
            raise ConflictError("Attempt deadline has passed")

        if attempt.recovery_token_expires_at is not None and now >= attempt.recovery_token_expires_at:
            raise UnauthorizedError("Session credential has expired")

        if attempt.status != "in_progress":
            raise ConflictError(f"Attempt cannot be modified in status '{attempt.status}'")
        return attempt

    async def _finalize_attempt_if_due(self, attempt: AssessmentAttempt, now: datetime) -> bool:
        if (
            attempt.status not in {"in_progress", "expired"}
            or attempt.deadline is None
            or now < attempt.deadline
        ):
            return False
        assessment = await self.repo.get_assessment(attempt.assessment_id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        await self._finalize_attempt(
            attempt,
            assessment,
            attempt.deadline,
            submission_type="timeout",
        )
        attempt.updated_at = now
        return True

    async def finalize_due_attempts(self, now: datetime | None = None) -> int:
        finalized_at = now or self._utc_now()
        attempts = await self.repo.get_due_attempts_for_update(finalized_at)
        for attempt in attempts:
            await self._finalize_attempt_if_due(attempt, finalized_at)
        return len(attempts)

    async def _finalize_attempt(
        self,
        attempt: AssessmentAttempt,
        assessment,
        submitted_at: datetime,
        *,
        submission_type: str,
    ) -> None:
        snapshots = await self.repo.get_snapshots_by_attempt(attempt.id)
        responses = await self.repo.list_responses_by_attempt(attempt.id)
        response_map = {response.question_id: response for response in responses}
        snapshot_correct_options: dict[UUID, set[UUID]] = {}
        legacy_question_ids: list[UUID] = []
        for snapshot in snapshots:
            if snapshot.question_type == "essay":
                continue
            options = snapshot.options if isinstance(snapshot.options, list) else []
            if any(isinstance(option, dict) and isinstance(option.get("is_correct"), bool) for option in options):
                snapshot_correct_options[snapshot.question_id] = {
                    UUID(str(option["id"]))
                    for option in options
                    if isinstance(option, dict) and option.get("is_correct") is True and "id" in option
                }
            else:
                legacy_question_ids.append(snapshot.question_id)
        correct_map = await self.repo.get_correct_options_by_question_ids(legacy_question_ids)

        total_score = 0
        max_possible_score = 0
        correct_count = 0
        incorrect_count = 0
        unanswered_count = 0
        has_pending_essay = False

        for snapshot in snapshots:
            max_possible_score += snapshot.points
            response = response_map.get(snapshot.question_id)
            if snapshot.question_type == "essay":
                answer_is_blank = response is None or not (response.answer_text or "").strip()
                if submission_type == "timeout" and answer_is_blank:
                    if response is None:
                        response = AttemptResponse(
                            attempt_id=attempt.id,
                            question_id=snapshot.question_id,
                        )
                        self.db.add(response)
                        response_map[snapshot.question_id] = response
                    response.score_earned = 0
                    response.is_correct = None
                    response.grading_status = "not_required"
                else:
                    has_pending_essay = True
                    if response is None:
                        response = AttemptResponse(
                            attempt_id=attempt.id,
                            question_id=snapshot.question_id,
                        )
                        self.db.add(response)
                        response_map[snapshot.question_id] = response
                    response.grading_status = "pending"
                    response.is_correct = None
                    response.score_earned = None
                if answer_is_blank:
                    unanswered_count += 1
                continue

            selected_option_id = response.selected_option_id if response else None
            if selected_option_id is None:
                unanswered_count += 1
                if response is not None:
                    response.is_correct = False
                    response.score_earned = 0
                    response.grading_status = "not_required"
            elif (
                selected_option_id in snapshot_correct_options[snapshot.question_id]
                if snapshot.question_id in snapshot_correct_options
                else correct_map.get(snapshot.question_id) == selected_option_id
            ):
                correct_count += 1
                total_score += snapshot.points
                if response is not None:
                    response.is_correct = True
                    response.score_earned = snapshot.points
                    response.grading_status = "not_required"
            else:
                incorrect_count += 1
                if response is not None:
                    response.is_correct = False
                    response.score_earned = 0
                    response.grading_status = "not_required"

        attempt.status = "submitted"
        attempt.submission_type = submission_type
        attempt.grading_status = "pending" if has_pending_essay else "complete"
        attempt.submitted_at = submitted_at
        if attempt.started_at is not None:
            attempt.total_duration_seconds = max(0, int((submitted_at - attempt.started_at).total_seconds()))
        attempt.max_possible_score = max_possible_score
        attempt.correct_count = correct_count
        attempt.incorrect_count = incorrect_count
        attempt.unanswered_count = unanswered_count
        if has_pending_essay:
            attempt.total_score = None
            attempt.percentage = None
            attempt.passed = None
        else:
            percentage = round((total_score / max_possible_score) * 100, 2) if max_possible_score > 0 else 0.0
            attempt.total_score = total_score
            attempt.percentage = percentage
            attempt.passed = percentage >= assessment.passing_score

    async def save_answer(
        self,
        attempt_id: UUID,
        payload: SaveAnswerRequest,
        session_token: str | None = None,
    ) -> SavedAnswerOut:
        now = self._utc_now()
        token = (session_token or payload.session_token or "").strip() or None
        try:
            attempt = await self._get_verified_active_attempt(attempt_id, token, now)
            snapshot = await self.repo.get_snapshot_for_question(attempt.id, payload.question_id)
            if snapshot is None:
                raise ValidationError("Question is not part of this attempt")

            if snapshot.question_type == "essay" and payload.selected_option_id is not None:
                raise ValidationError("Essay answers must be submitted as text")
            if snapshot.question_type == "multiple_choice" and payload.answer_text is not None:
                raise ValidationError("Multiple-choice answers cannot contain answer text")

            if snapshot.question_type == "multiple_choice" and payload.selected_option_id is not None:
                if not self._is_option_in_snapshot(snapshot, payload.selected_option_id):
                    raise ValidationError("Selected option is not part of the question snapshot")
                option = await self.repo.get_option_for_question(payload.question_id, payload.selected_option_id)
                if option is None:
                    raise ValidationError("Selected option does not belong to the question")

            saved = await self.repo.upsert_response(
                attempt_id=attempt.id,
                question_id=payload.question_id,
                selected_option_id=payload.selected_option_id,
                answer_text=payload.answer_text,
                responded_at=now,
                time_spent_seconds=payload.time_spent_seconds,
            )
            await self.db.commit()
            return SavedAnswerOut(
                question_id=saved.question_id,
                selected_option_id=saved.selected_option_id,
                answer_text=saved.answer_text,
                responded_at=saved.responded_at,
            )
        except Exception:
            await self.db.rollback()
            raise

    async def submit_attempt(
        self,
        attempt_id: UUID,
        payload: SubmitAttemptRequest | None = None,
        session_token: str | None = None,
    ) -> SubmitAttemptResponse:
        now = self._utc_now()
        raw_token = (
            session_token or (payload.session_token if payload and payload.session_token else None) or ""
        ).strip() or None
        try:
            attempt = await self._get_verified_active_attempt(attempt_id, raw_token, now)
            assessment = await self.repo.get_assessment_for_update(attempt.assessment_id)
            if assessment is None:
                raise NotFoundError("Assessment not found")

            await self._finalize_attempt(
                attempt,
                assessment,
                now,
                submission_type="manual",
            )
            await self.db.commit()

            submission = self._build_submit_response(
                attempt,
                show_results_to_participant=bool(assessment.show_results_to_participant),
            )
            if submission is None:
                raise ConflictError("Attempt was not finalized")
            return submission
        except Exception:
            await self.db.rollback()
            raise

    @staticmethod
    def _build_snapshots(
        attempt_id: UUID,
        questions,
        options_map: dict[UUID, list],
    ) -> list[AttemptQuestionSnapshot]:
        return [
            AttemptQuestionSnapshot(
                attempt_id=attempt_id,
                question_id=question.id,
                question_text=question.question_text,
                question_type=question.question_type,
                points=question.points,
                reference_answer=question.reference_answer,
                rubric=question.rubric,
                display_order=index,
                options=[
                    {
                        "id": str(option.id),
                        "option_text": option.option_text,
                        "is_correct": option.is_correct,
                    }
                    for option in options_map.get(question.id, [])
                ],
            )
            for index, question in enumerate(questions)
        ]

    @staticmethod
    def _to_attempt_out(attempt: AssessmentAttempt, assessment) -> ParticipantAttemptOut:
        return ParticipantAttemptOut(
            id=attempt.id,
            assessment_id=assessment.id,
            assessment_title=assessment.title,
            status=attempt.status,
            grading_status=attempt.grading_status,
            started_at=attempt.started_at,
            deadline=attempt.deadline,
            duration_seconds=assessment.duration_seconds,
            show_results_to_participant=assessment.show_results_to_participant,
            require_fullscreen=assessment.require_fullscreen,
            disable_copy_paste=assessment.disable_copy_paste,
            max_violations=assessment.max_violations,
            violation_action=assessment.violation_action,
        )

    async def record_integrity_event(
        self,
        attempt_id: UUID,
        payload: IntegrityEventRequest,
        session_token: str | None,
    ) -> IntegrityEventResponse:
        now = self._utc_now()
        try:
            attempt = await self.repo.get_attempt_for_update(attempt_id)
            if attempt is None:
                raise NotFoundError("Attempt not found")
            validate_attempt_credential(
                attempt,
                session_token,
                now,
                check_expiry=False,
            )

            if attempt.deadline is not None and now >= attempt.deadline:
                if attempt.status in {"in_progress", "expired"}:
                    finalized = await self._finalize_attempt_if_due(attempt, now)
                    if finalized:
                        await self.db.commit()
                raise ConflictError("Attempt deadline has passed")

            if attempt.recovery_token_expires_at is not None and now >= attempt.recovery_token_expires_at:
                raise UnauthorizedError("Session credential has expired")

            assessment = await self.repo.get_assessment_for_update(attempt.assessment_id)
            if assessment is None or assessment.is_deleted:
                raise NotFoundError("Assessment not found")

            existing = await self.repo.get_integrity_event(payload.event_id)
            if existing is not None:
                if existing.attempt_id != attempt.id:
                    raise ConflictError("Integrity event ID has already been used")
                if (
                    existing.event_type != payload.event_type
                    or existing.duration_seconds != payload.duration_seconds
                ):
                    raise ConflictError("Integrity event ID was reused with different data")
                await self.db.commit()
                return self._integrity_event_response(
                    existing.id,
                    attempt,
                    max_violations=assessment.max_violations,
                    action_applied="none",
                    duplicate=True,
                )

            if attempt.status not in {"in_progress", "expired"}:
                raise ConflictError(f"Attempt cannot be modified in status '{attempt.status}'")

            self._validate_integrity_event_policy(payload.event_type, assessment)

            event = IntegrityEvent(
                id=payload.event_id,
                attempt_id=attempt.id,
                event_type=payload.event_type,
                severity=self._integrity_event_severity(payload.event_type),
                duration_seconds=payload.duration_seconds,
                occurred_at=now,
            )
            created = await self.repo.create_integrity_event(event)
            if not created:
                existing = await self.repo.get_integrity_event(payload.event_id)
                if existing is None or existing.attempt_id != attempt.id:
                    raise ConflictError("Integrity event ID has already been used")
                if (
                    existing.event_type != payload.event_type
                    or existing.duration_seconds != payload.duration_seconds
                ):
                    raise ConflictError("Integrity event ID was reused with different data")
                await self.db.commit()
                return self._integrity_event_response(
                    existing.id,
                    attempt,
                    max_violations=assessment.max_violations,
                    action_applied="none",
                    duplicate=True,
                )

            attempt.violation_count += 1
            action_applied: IntegrityAction = "none"
            if attempt.violation_count >= assessment.max_violations:
                if assessment.violation_action == "warn":
                    action_applied = "warn"
                elif assessment.violation_action == "flag":
                    action_applied = "flag"
                    attempt.integrity_review_status = "flagged"
                elif assessment.violation_action == "terminate":
                    action_applied = "terminate"
                    attempt.status = "terminated"
                else:
                    raise ValidationError("Assessment has an invalid violation action")

            await self.db.commit()
            return self._integrity_event_response(
                event.id,
                attempt,
                max_violations=assessment.max_violations,
                action_applied=action_applied,
            )
        except Exception:
            await self.db.rollback()
            raise

    @staticmethod
    def _validate_integrity_event_policy(event_type: str, assessment) -> None:
        if event_type == "fullscreen_exit" and not assessment.require_fullscreen:
            raise ValidationError("Fullscreen monitoring is not enabled")
        if event_type in {"copy_blocked", "cut_blocked", "paste_blocked"} and not assessment.disable_copy_paste:
            raise ValidationError("Copy/paste monitoring is not enabled")

    @staticmethod
    def _integrity_event_severity(event_type: str) -> str:
        if event_type == "fullscreen_exit":
            return "high"
        if event_type in {"copy_blocked", "cut_blocked", "paste_blocked"}:
            return "medium"
        return "low"

    @staticmethod
    def _integrity_event_response(
        event_id: UUID,
        attempt: AssessmentAttempt,
        *,
        max_violations: int,
        action_applied: IntegrityAction,
        duplicate: bool = False,
    ) -> IntegrityEventResponse:
        return IntegrityEventResponse(
            event_id=event_id,
            violation_count=attempt.violation_count,
            max_violations=max_violations,
            integrity_review_status=attempt.integrity_review_status,
            attempt_status=attempt.status,
            action_applied=action_applied,
            duplicate=duplicate,
        )

    @staticmethod
    def _build_snapshot_items(snapshots: list[AttemptQuestionSnapshot]) -> list[SnapshotQuestionOut]:
        items: list[SnapshotQuestionOut] = []
        for snap in snapshots:
            raw_opts = snap.options if isinstance(snap.options, list) else []
            opts = [
                SnapshotOptionOut(
                    id=UUID(str(opt["id"])),
                    option_text=str(opt["option_text"]),
                )
                for opt in raw_opts
                if "id" in opt and "option_text" in opt
            ]
            items.append(
                SnapshotQuestionOut(
                    question_id=snap.question_id,
                    display_order=snap.display_order,
                    question_text=snap.question_text,
                    question_type=snap.question_type,
                    points=snap.points,
                    options=opts,
                )
            )
        return items

    @staticmethod
    def _is_option_in_snapshot(snapshot: AttemptQuestionSnapshot, option_id: UUID) -> bool:
        raw_opts = snapshot.options if isinstance(snapshot.options, list) else []
        return any(isinstance(opt, dict) and str(opt.get("id", "")) == str(option_id) for opt in raw_opts)

    def _build_submit_response(
        self,
        attempt: AssessmentAttempt,
        show_results_to_participant: bool,
    ) -> SubmitAttemptResponse | None:
        if attempt.status != "submitted" or attempt.submitted_at is None:
            return None
        show_final_result = show_results_to_participant and attempt.grading_status == "complete"
        return SubmitAttemptResponse(
            attempt_id=attempt.id,
            status=attempt.status,
            submission_type=attempt.submission_type,
            grading_status=attempt.grading_status,
            submitted_at=attempt.submitted_at,
            total_score=attempt.total_score if show_final_result else None,
            max_possible_score=attempt.max_possible_score if show_results_to_participant else None,
            percentage=attempt.percentage if show_final_result else None,
            correct_count=attempt.correct_count if show_final_result else None,
            incorrect_count=attempt.incorrect_count if show_final_result else None,
            unanswered_count=attempt.unanswered_count if show_final_result else None,
            passed=attempt.passed if show_final_result else None,
            show_results_to_participant=show_results_to_participant,
        )

    async def get_attempt_state(
        self,
        attempt_id: UUID,
        session_token: str | None = None,
    ) -> AttemptStateResponse:
        now = self._utc_now()
        raw_token = (session_token or "").strip() or None
        try:
            attempt = await self.repo.get_attempt_for_update(attempt_id)
            if attempt is None:
                raise NotFoundError("Attempt not found")
            validate_attempt_credential(
                attempt,
                raw_token,
                now,
                check_expiry=False,
            )

            deadline_reached = (
                attempt.status in {"in_progress", "expired"}
                and attempt.submitted_at is None
                and attempt.deadline is not None
                and now >= attempt.deadline
            )
            if deadline_reached:
                await self._finalize_attempt_if_due(attempt, now)
                await self.db.commit()
            elif (
                attempt.recovery_token_expires_at is not None
                and now >= attempt.recovery_token_expires_at
                and attempt.submission_type != "timeout"
            ):
                raise UnauthorizedError("Session credential has expired")

            assessment = await self.repo.get_assessment_for_update(attempt.assessment_id)
            if assessment is None or assessment.is_deleted:
                raise NotFoundError("Assessment not found")

            snapshots = await self.repo.get_snapshots_by_attempt(attempt.id)
            responses = await self.repo.list_responses_by_attempt(attempt.id)
            saved_answers = [
                SavedAnswerOut(
                    question_id=r.question_id,
                    selected_option_id=r.selected_option_id,
                    answer_text=r.answer_text,
                    responded_at=r.responded_at,
                )
                for r in responses
            ]
            submission = self._build_submit_response(
                attempt,
                show_results_to_participant=bool(assessment.show_results_to_participant),
            )
            return AttemptStateResponse(
                attempt=self._to_attempt_out(attempt, assessment),
                questions=self._build_snapshot_items(snapshots),
                saved_answers=saved_answers,
                submission=submission,
            )
        except Exception:
            await self.db.rollback()
            raise
