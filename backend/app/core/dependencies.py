from typing import AsyncGenerator

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import UnauthorizedError
from app.core.security import decode_token
from app.database import async_session_maker

security = HTTPBearer()


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session_maker() as session:
        try:
            yield session
        finally:
            await session.close()


async def get_current_admin(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
):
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
    return admin
