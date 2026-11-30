from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.question import Category, Question


class CategoryRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_categories(self, page: int, per_page: int, search: str | None) -> tuple[list[Category], int]:
        filters = []
        if search:
            filters.append(Category.name.ilike(f"%{search}%"))

        count_query = select(func.count(Category.id)).where(*filters)
        total = await self.db.scalar(count_query)

        query = select(Category)
        if filters:
            query = query.where(*filters)
        query = query.order_by(Category.created_at.desc(), Category.id.desc())
        query = query.offset((page - 1) * per_page).limit(per_page)
        result = await self.db.execute(query)
        return list(result.scalars().all()), total or 0

    async def get_by_id(self, id: UUID) -> Category | None:
        result = await self.db.execute(select(Category).where(Category.id == id))
        return result.scalar_one_or_none()

    async def get_by_name(self, name: str, exclude_id: UUID | None = None) -> Category | None:
        query = select(Category).where(func.lower(Category.name) == name.strip().lower())
        if exclude_id:
            query = query.where(Category.id != exclude_id)
        result = await self.db.execute(query)
        return result.scalar_one_or_none()

    async def create(self, data: dict) -> Category:
        category = Category(**data)
        self.db.add(category)
        await self.db.flush()
        await self.db.refresh(category)
        return category

    async def update(self, category: Category, data: dict) -> Category:
        for key, value in data.items():
            setattr(category, key, value)
        await self.db.flush()
        await self.db.refresh(category)
        return category

    async def count_questions(self, category_id: UUID) -> int:
        result = await self.db.execute(select(func.count(Question.id)).where(Question.category_id == category_id))
        return result.scalar_one()

    async def delete(self, category: Category) -> None:
        await self.db.delete(category)
        await self.db.flush()
