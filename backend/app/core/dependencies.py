from typing import AsyncGenerator

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ForbiddenError, UnauthorizedError
from app.core.security import decode_token
from app.database import async_session_maker

security = HTTPBearer(auto_error=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session_maker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_current_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: AsyncSession = Depends(get_db),
):
    if credentials is None:
        raise ForbiddenError("Authentication required")
    token = credentials.credentials
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        raise UnauthorizedError("Invalid or expired token")
    admin_id = payload.get("sub")
    if not admin_id:
        raise UnauthorizedError("Invalid token payload")
    from app.models.admin import Admin

    result = await db.execute(select(Admin).where(Admin.id == admin_id, Admin.is_active == True))  # noqa: E712
    admin = result.scalar_one_or_none()
    if not admin:
        raise UnauthorizedError("Admin not found or inactive")
    if payload.get("tv") != admin.token_version:
        raise UnauthorizedError("Token has been revoked")
    return admin
