"""Validated model actions and persistent coding task views."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import object_session

from vouch.database import CodingTask, Interview

CodeLanguage = Literal[
    "python", "javascript", "typescript", "java", "cpp", "csharp", "go", "rust", "sql", "plaintext"
]


class CodingSpec(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=3, max_length=120)
    prompt: str = Field(min_length=20, max_length=6000)
    language: CodeLanguage = "python"
    starter_code: str = Field(default="", max_length=10000)


class InterviewAction(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    speech: str = Field(min_length=1, max_length=1200)
    action: Literal["speak", "open_coding", "hint", "review_code"] = "speak"
    task: CodingSpec | None = None
    notes: str = Field(default="", max_length=6000)


def task_view(task: CodingTask) -> dict:
    return {
        "id": task.id,
        "title": task.title,
        "prompt": task.prompt,
        "language": task.language,
        "code": task.code,
        "status": task.status,
        "revision": task.revision,
        "submissions": task.submissions,
    }


def interview_tasks(interview: Interview) -> list[CodingTask]:
    session = object_session(interview)
    if not session:
        return []
    return list(
        session.scalars(
            select(CodingTask)
            .where(CodingTask.interview_id == interview.id)
            .order_by(CodingTask.created_at, CodingTask.id)
        )
    )


class CodingOpening(InterviewAction):
    action: Literal["open_coding"] = "open_coding"
    task: CodingSpec


class HintReply(InterviewAction):
    action: Literal["hint"] = "hint"
    task: None = None


class CodeReview(InterviewAction):
    action: Literal["review_code"] = "review_code"
    task: None = None
    code_evidence: str = Field(
        min_length=1,
        max_length=500,
        description="An exact nonempty excerpt from the supplied candidate code being reviewed.",
    )
    notes: str = Field(min_length=1, max_length=6000)
