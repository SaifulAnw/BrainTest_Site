import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from typing import cast

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import SQLAlchemyError
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.config import settings
from app.core.exceptions import AppException, app_exception_handler
from app.core.limiter import limiter
from app.database import async_session_maker
from app.routers import admin_attempts, assessments, auth, categories, health, participant, questions
from app.services.participant_service import ParticipantService

logger = logging.getLogger(__name__)


async def _finalize_expired_attempts() -> None:
    while True:
        try:
            async with async_session_maker() as db:
                finalized_count = await ParticipantService(db).finalize_due_attempts()
                if finalized_count:
                    await db.commit()
        except SQLAlchemyError:
            logger.exception("Failed to finalize attempts past their deadline")
        await asyncio.sleep(1)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting {settings.APP_NAME} in {settings.ENVIRONMENT} environment")
    finalizer_task = asyncio.create_task(_finalize_expired_attempts())
    try:
        yield
    finally:
        finalizer_task.cancel()
        with suppress(asyncio.CancelledError):
            await finalizer_task


app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    docs_url="/docs",
    lifespan=lifespan,
)


def rate_limit_handler(request: Request, exc: Exception) -> Response:
    return _rate_limit_exceeded_handler(request, cast(RateLimitExceeded, exc))


async def handle_app_exception(request: Request, exc: Exception) -> Response:
    return await app_exception_handler(request, cast(AppException, exc))


app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
app.add_exception_handler(AppException, handle_app_exception)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router, prefix=settings.API_V1_PREFIX)
app.include_router(auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(assessments.router, prefix=settings.API_V1_PREFIX)
app.include_router(categories.router, prefix=settings.API_V1_PREFIX)
app.include_router(questions.router, prefix=settings.API_V1_PREFIX)
app.include_router(participant.router, prefix=settings.API_V1_PREFIX)
app.include_router(admin_attempts.router, prefix=settings.API_V1_PREFIX)
