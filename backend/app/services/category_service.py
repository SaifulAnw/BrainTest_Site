from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.repositories.category_repo import CategoryRepository
from app.schemas.category import (
    CategoryCreate,
    CategoryListResponse,
    CategoryResponse,
    CategoryUpdate,
    PaginationMeta,
)


class CategoryService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.repo = CategoryRepository(db)

    async def list(self, page: int, per_page: int, search: str | None) -> CategoryListResponse:
        items, total = await self.repo.list_categories(page, per_page, search)
        return CategoryListResponse(
            data=[CategoryResponse.model_validate(item) for item in items],
            meta=PaginationMeta(page=page, per_page=per_page, total=total),
        )

    async def get(self, id: UUID) -> CategoryResponse:
        category = await self.repo.get_by_id(id)
        if category is None:
            raise NotFoundError("Category not found")
        return CategoryResponse.model_validate(category)

    async def create(self, data: CategoryCreate) -> CategoryResponse:
        name = data.name.strip()
        if not name:
            raise ValidationError("Category name cannot be blank")
        if await self.repo.get_by_name(name):
            raise ConflictError("A category with this name already exists")
        try:
            category = await self.repo.create({**data.model_dump(), "name": name})
        except IntegrityError:
            raise ConflictError("A category with this name already exists")
        return CategoryResponse.model_validate(category)

    async def update(self, id: UUID, data: CategoryUpdate) -> CategoryResponse:
        category = await self.repo.get_by_id(id)
        if category is None:
            raise NotFoundError("Category not found")

        values = data.model_dump(exclude_unset=True)
        name = values.get("name")
        if name is not None:
            name = name.strip()
            if not name:
                raise ValidationError("Category name cannot be blank")
            if await self.repo.get_by_name(name, exclude_id=id):
                raise ConflictError("A category with this name already exists")
            values["name"] = name

        if values:
            try:
                category = await self.repo.update(category, values)
            except IntegrityError:
                raise ConflictError("A category with this name already exists")
        return CategoryResponse.model_validate(category)

    async def delete(self, id: UUID) -> None:
        category = await self.repo.get_by_id(id)
        if category is None:
            raise NotFoundError("Category not found")
        if await self.repo.count_questions(id) > 0:
            raise ConflictError("Category cannot be deleted because questions reference it")
        try:
            await self.repo.delete(category)
        except IntegrityError:
            await self.db.rollback()
            raise ConflictError("Category cannot be deleted because questions reference it")
