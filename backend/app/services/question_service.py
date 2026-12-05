from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.repositories.category_repo import CategoryRepository
from app.repositories.question_repo import QuestionRepository
from app.schemas.question import (
    PaginationMeta,
    QuestionCreate,
    QuestionListResponse,
    QuestionOptionResponse,
    QuestionResponse,
    QuestionUpdate,
)


class QuestionService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.repo = QuestionRepository(db)
        self.category_repo = CategoryRepository(db)

    @staticmethod
    def validate_options(options) -> None:
        if len(options) < 2:
            raise ValidationError("A question must have at least two options")
        texts = [option.option_text.strip().lower() for option in options]
        if any(not text for text in texts):
            raise ValidationError("Option text cannot be blank")
        if len(set(texts)) != len(texts):
            raise ValidationError("Option text must be unique within a question")
        if sum(option.is_correct for option in options) != 1:
            raise ValidationError("Exactly one option must be marked as correct")

    async def list(
        self,
        page: int,
        per_page: int,
        search: str | None,
        category_id: UUID | None,
        difficulty: str | None,
    ) -> QuestionListResponse:
        items, total = await self.repo.list_questions(page, per_page, search, category_id, difficulty)
        return QuestionListResponse(
            data=[self._response(item) for item in items],
            meta=PaginationMeta(page=page, per_page=per_page, total=total),
        )

    async def get(self, id: UUID) -> QuestionResponse:
        question = await self.repo.get_by_id(id)
        if question is None:
            raise NotFoundError("Question not found")
        return self._response(question)

    async def create(self, data: QuestionCreate) -> QuestionResponse:
        if data.question_type == "multiple_choice":
            self.validate_options(data.options)
        if data.category_id:
            category = await self.category_repo.get_by_id(data.category_id)
            if category is None:
                raise ValidationError("Category not found")
        question = await self.repo.create(
            {key: value for key, value in data.model_dump(exclude={"options"}).items()},
            [{"option_text": option.option_text.strip(), "is_correct": option.is_correct} for option in data.options],
        )
        return self._response(question)

    async def update(self, id: UUID, data: QuestionUpdate) -> QuestionResponse:
        question = await self.repo.get_by_id_for_update(id)
        if question is None:
            raise NotFoundError("Question not found")
        if await self.repo.is_assigned_to_published_assessment(id):
            raise ConflictError("Question is currently used by a published assessment and cannot be edited")

        values = data.model_dump(exclude={"options"}, exclude_unset=True)
        if "question_type" in values and values["question_type"] is None:
            raise ValidationError("Question type cannot be null")
        if "question_text" in values and not values["question_text"].strip():
            raise ValidationError("Question text cannot be blank")
        if "category_id" in values and values["category_id"]:
            category = await self.category_repo.get_by_id(values["category_id"])
            if category is None:
                raise ValidationError("Category not found")

        question_type = values.get("question_type", question.question_type)
        options = data.options
        if question_type == "multiple_choice":
            if options is None and question.question_type == "essay":
                raise ValidationError("Multiple-choice questions require options")
            if options is not None:
                self.validate_options(options)
        else:
            if options:
                raise ValidationError("Essay questions cannot have options")
            if options is None and question.question_type == "multiple_choice":
                options = []

        if values:
            question = await self.repo.update(question, values)
        if options is not None:
            try:
                await self.repo.replace_options(
                    question,
                    [
                        {
                            "id": option.id,
                            "option_text": option.option_text.strip(),
                            "is_correct": option.is_correct,
                        }
                        for option in options
                    ],
                )
            except ValueError as exc:
                raise ConflictError(str(exc))
        await self.db.flush()
        await self.repo.load_options([question])
        return self._response(question)

    async def delete(self, id: UUID) -> None:
        question = await self.repo.get_by_id_for_update(id)
        if question is None:
            raise NotFoundError("Question not found")
        if await self.repo.is_assigned_to_published_assessment(id):
            raise ConflictError("Question is currently used by a published assessment and cannot be deleted")
        await self.repo.soft_delete(question)

    @staticmethod
    def _response(question) -> QuestionResponse:
        options = sorted(getattr(question, "options", []), key=lambda option: option.display_order)
        return QuestionResponse.model_validate(
            {
                **{
                    column: getattr(question, column)
                    for column in (
                        "id",
                        "question_text",
                        "question_type",
                        "description",
                        "image_url",
                        "category_id",
                        "difficulty",
                        "points",
                        "explanation",
                        "reference_answer",
                        "rubric",
                        "is_active",
                        "is_deleted",
                        "created_at",
                        "updated_at",
                    )
                },
                "options": [QuestionOptionResponse.model_validate(option) for option in options],
            }
        )
