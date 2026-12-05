from uuid import UUID

from fastapi import APIRouter, Body, Depends, Header, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_db
from app.core.limiter import limiter
from app.schemas.participant import (
    AttemptStateResponse,
    IntegrityEventRequest,
    IntegrityEventResponse,
    ParticipantStartRequest,
    ParticipantStartResponse,
    SaveAnswerRequest,
    SavedAnswerOut,
    SubmitAttemptRequest,
    SubmitAttemptResponse,
)
from app.services.participant_service import ParticipantService

router = APIRouter(prefix="/participant", tags=["participant"])


@router.post(
    "/sessions/start",
    response_model=ParticipantStartResponse,
    status_code=status.HTTP_201_CREATED,
)
async def start_participant_session(
    payload: ParticipantStartRequest,
    response: Response,
    x_participant_session: str | None = Header(default=None, alias="X-Participant-Session"),
    db: AsyncSession = Depends(get_db),
) -> ParticipantStartResponse:
    service = ParticipantService(db)
    result = await service.start_session(payload, session_token=x_participant_session)
    if result.resumed:
        response.status_code = status.HTTP_200_OK
    return result


@router.put("/attempts/{attempt_id}/answers", response_model=SavedAnswerOut)
async def save_participant_answer(
    attempt_id: UUID,
    payload: SaveAnswerRequest,
    x_participant_session: str | None = Header(default=None, alias="X-Participant-Session"),
    db: AsyncSession = Depends(get_db),
) -> SavedAnswerOut:
    service = ParticipantService(db)
    return await service.save_answer(attempt_id, payload, session_token=x_participant_session)


@router.post(
    "/attempts/{attempt_id}/integrity-events",
    response_model=IntegrityEventResponse,
)
@limiter.limit("60/minute")
async def record_participant_integrity_event(
    request: Request,
    attempt_id: UUID,
    payload: IntegrityEventRequest,
    x_participant_session: str | None = Header(default=None, alias="X-Participant-Session"),
    db: AsyncSession = Depends(get_db),
) -> IntegrityEventResponse:
    service = ParticipantService(db)
    return await service.record_integrity_event(
        attempt_id,
        payload,
        session_token=x_participant_session,
    )


@router.post("/attempts/{attempt_id}/submit", response_model=SubmitAttemptResponse)
async def submit_participant_attempt(
    attempt_id: UUID,
    payload: SubmitAttemptRequest | None = Body(default=None),
    x_participant_session: str | None = Header(default=None, alias="X-Participant-Session"),
    db: AsyncSession = Depends(get_db),
) -> SubmitAttemptResponse:
    service = ParticipantService(db)
    return await service.submit_attempt(attempt_id, payload, session_token=x_participant_session)


@router.get("/attempts/{attempt_id}/state", response_model=AttemptStateResponse)
async def get_participant_attempt_state(
    attempt_id: UUID,
    x_participant_session: str | None = Header(default=None, alias="X-Participant-Session"),
    db: AsyncSession = Depends(get_db),
) -> AttemptStateResponse:
    service = ParticipantService(db)
    return await service.get_attempt_state(attempt_id, session_token=x_participant_session)
