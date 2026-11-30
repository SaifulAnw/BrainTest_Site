from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.admin import Admin


class AdminRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_by_email(self, email: str) -> Admin | None:
        result = await self.db.execute(select(Admin).where(Admin.email == email))
        return result.scalar_one_or_none()

    async def get_by_id(self, id: UUID) -> Admin | None:
        result = await self.db.execute(select(Admin).where(Admin.id == id))
        return result.scalar_one_or_none()

    async def get_by_id_for_update(self, id: UUID) -> Admin | None:
        result = await self.db.execute(select(Admin).where(Admin.id == id).with_for_update())
        return result.scalar_one_or_none()
