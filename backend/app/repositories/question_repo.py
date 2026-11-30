from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import Assessment, AssessmentQuestion
from app.models.attempt import AttemptResponse
from app.models.question import Category, Question, QuestionOption


class QuestionRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_category(self, category_id: UUID) -> Category | None:
        result = await self.db.execute(select(Category).where(Category.id == category_id))
        return result.scalar_one_or_none()

    async def list_questions(
        self,
        page: int,
        per_page: int,
        search: str | None,
        category_id: UUID | None,
        difficulty: str | None,
    ) -> tuple[list[Question], int]:
        filters = [Question.is_deleted.is_(False)]
        if search:
            filters.append(Question.question_text.ilike(f"%{search}%"))
        if category_id:
            filters.append(Question.category_id == category_id)
        if difficulty:
            filters.append(Question.difficulty == difficulty)

        total = await self.db.scalar(select(func.count(Question.id)).where(*filters))
        result = await self.db.execute(
            select(Question)
            .where(*filters)
            .order_by(Question.created_at.desc(), Question.id.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
        questions = list(result.scalars().all())
        await self.load_options(questions)
        return questions, total or 0

    async def load_options(self, questions: list[Question]) -> None:
        if not questions:
            return
        result = await self.db.execute(
            select(QuestionOption)
            .where(QuestionOption.question_id.in_([question.id for question in questions]))
            .order_by(QuestionOption.question_id, QuestionOption.display_order)
        )
        options = result.scalars().all()
        grouped: dict[UUID, list[QuestionOption]] = {question.id: [] for question in questions}
        for option in options:
            grouped.setdefault(option.question_id, []).append(option)
        for question in questions:
            question.options = grouped.get(question.id, [])

    async def get_by_id(self, id: UUID) -> Question | None:
        result = await self.db.execute(select(Question).where(Question.id == id, Question.is_deleted.is_(False)))
        question = result.scalar_one_or_none()
        if question:
            await self.load_options([question])
        return question

    async def get_by_id_for_update(self, id: UUID) -> Question | None:
        result = await self.db.execute(
            select(Question).where(Question.id == id, Question.is_deleted.is_(False)).with_for_update()
        )
        question = result.scalar_one_or_none()
        if question:
            await self.load_options([question])
        return question

    async def is_assigned_to_published_assessment(self, question_id: UUID) -> bool:
        result = await self.db.scalar(
            select(func.count())
            .select_from(AssessmentQuestion)
            .join(Assessment, Assessment.id == AssessmentQuestion.assessment_id)
            .where(
                AssessmentQuestion.question_id == question_id,
                Assessment.status == "published",
                Assessment.is_deleted.is_(False),
            )
        )
        return bool(result)

    async def create(self, data: dict, options: list[dict]) -> Question:
        question = Question(**data)
        self.db.add(question)
        await self.db.flush()
        for index, option in enumerate(options):
            self.db.add(QuestionOption(question_id=question.id, display_order=index, **option))
        await self.db.flush()
        await self.load_options([question])
        await self.db.refresh(question)
        return question

    async def update(self, question: Question, data: dict) -> Question:
        for key, value in data.items():
            setattr(question, key, value)
        await self.db.flush()
        await self.db.refresh(question)
        await self.load_options([question])
        return question

    async def replace_options(self, question: Question, options: list[dict]) -> None:
        existing_result = await self.db.execute(
            select(QuestionOption)
            .where(QuestionOption.question_id == question.id)
            .order_by(QuestionOption.display_order)
        )
        existing = list(existing_result.scalars().all())
        existing_by_id = {option.id: option for option in existing}
        keep_ids = {option["id"] for option in options if option.get("id")}

        for option in existing:
            if option.id not in keep_ids:
                referenced = await self.db.scalar(
                    select(func.count(AttemptResponse.id)).where(AttemptResponse.selected_option_id == option.id)
                )
                if referenced:
                    raise ValueError("An option referenced by an attempt cannot be removed")

        for index, option_data in enumerate(options):
            option_id = option_data.get("id")
            if option_id:
                option = existing_by_id.get(option_id)
                if option:
                    option.option_text = option_data["option_text"]
                    option.is_correct = option_data["is_correct"]
                    option.display_order = index
                else:
                    raise ValueError("Option not found for this question")
            else:
                self.db.add(
                    QuestionOption(
                        question_id=question.id,
                        option_text=option_data["option_text"],
                        is_correct=option_data["is_correct"],
                        display_order=index,
                    )
                )

        for option in existing:
            if option.id not in keep_ids:
                await self.db.delete(option)

        await self.db.flush()
        await self.load_options([question])

    async def soft_delete(self, question: Question) -> Question:
        question.is_deleted = True
        question.is_active = False
        await self.db.flush()
        await self.db.refresh(question)
        return question
