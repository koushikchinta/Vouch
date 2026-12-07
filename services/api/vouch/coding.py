"""Autosaved interview notepads, assisted practice, and immutable submissions."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from vouch.database import CodingTask
from vouch.interview_actions import CodeLanguage, interview_tasks, task_view
from vouch.interviews import (
    Database,
    find_interview,
    interview_lock,
    message,
    next_reply,
    save,
    serialize,
)
from vouch.llm import OllamaInterviewer, get_interviewer

router = APIRouter(prefix="/interviews", tags=["coding notepad"])


class OpenNotepad(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID


@router.post("/{interview_id}/coding/open")
async def open_notepad(
    interview_id: UUID,
    body: OpenNotepad,
    session: Database,
    llm: Annotated[OllamaInterviewer, Depends(get_interviewer)],
):
    async with interview_lock(str(interview_id)):
        session.expire_all()
        interview = find_interview(str(interview_id), session)
        if interview.status != "active":
            raise HTTPException(409, "This interview has ended")
        if "Coding" not in interview.snapshot["activities"]:
            raise HTTPException(403, "Coding is not enabled for this interview")
        if any(task.status == "active" for task in interview_tasks(interview)):
            return serialize(interview)
        existing = next(
            (item for item in interview.messages if item["id"] == str(body.request_id)), None
        )
        if existing and existing.get("coding_action") != "open":
            raise HTTPException(409, "Request ID was already used for another action")
        if existing and any(
            item.get("request_id") == str(body.request_id)
            for item in interview.messages
            if item["role"] == "assistant"
        ):
            return serialize(interview)
        if not existing:
            request = message(
                "user",
                "Please open the coding notepad for the current problem.",
                coding_action="open",
            )
            request["id"] = str(body.request_id)
            interview.messages = [*interview.messages, request]
            save(interview, session)
        await next_reply(interview, session, llm)
        return serialize(interview)


class DraftUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(max_length=50000)
    language: CodeLanguage
    revision: int = Field(ge=0)


class CodingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    request_id: UUID
    kind: Literal["hint", "help", "submit"]
    question: str = Field(default="", max_length=2000)
    revision: int = Field(ge=0)


def find_task(interview_id: str, task_id: str, session) -> CodingTask:
    task = session.get(CodingTask, task_id)
    if not task or task.interview_id != interview_id:
        raise HTTPException(404, "Coding task not found")
    return task


@router.put("/{interview_id}/coding/{task_id}/draft")
async def save_draft(interview_id: UUID, task_id: UUID, body: DraftUpdate, session: Database):
    async with interview_lock(str(interview_id)):
        session.expire_all()
        interview = find_interview(str(interview_id), session)
        task = find_task(interview.id, str(task_id), session)
        if interview.status != "active" or task.status != "active":
            raise HTTPException(
                409, "This notepad is read-only because the task or interview ended"
            )
        # Replaying a successful autosave is harmless; stale, different edits cannot overwrite it.
        if task.code == body.code and task.language == body.language:
            return task_view(task)
        if task.revision != body.revision:
            raise HTTPException(
                409, "This draft changed elsewhere. Reload the saved draft before editing."
            )
        task.code = body.code
        task.language = body.language
        task.revision += 1
        save(interview, session)
        return task_view(task)


@router.post("/{interview_id}/coding/{task_id}/actions")
async def coding_action(
    interview_id: UUID,
    task_id: UUID,
    body: CodingRequest,
    session: Database,
    llm: Annotated[OllamaInterviewer, Depends(get_interviewer)],
):
    async with interview_lock(str(interview_id)):
        session.expire_all()
        interview = find_interview(str(interview_id), session)
        task = find_task(interview.id, str(task_id), session)
        if interview.status != "active":
            raise HTTPException(409, "This interview has ended")
        existing = next(
            (item for item in interview.messages if item["id"] == str(body.request_id)), None
        )
        if existing:
            if (
                existing.get("coding_task_id") != task.id
                or existing.get("coding_action") != body.kind
                or existing.get("question", "") != body.question
            ):
                raise HTTPException(409, "Request ID was already used for another action")
        else:
            if task.status != "active":
                raise HTTPException(409, "This coding task has already been submitted")
            if task.revision != body.revision:
                raise HTTPException(
                    409, "Save the current code before asking for help or submitting"
                )
            if body.kind in ("hint", "help") and not interview.snapshot.get("allow_hints", False):
                raise HTTPException(403, "Hints and solution help are disabled for this interview")
            if body.kind == "submit":
                if not task.code.strip():
                    raise HTTPException(422, "Write some code before submitting your solution")
                text = "I have submitted my code in the notepad. Please review my solution."
                task.status = "submitted"
                task.submissions = [
                    {"code": task.code, "language": task.language, "revision": task.revision}
                ]
            elif body.kind == "hint":
                text = (
                    "Please give me a useful hint for the current task, without the full solution."
                )
            else:
                text = "Please help me with my current code. " + (
                    body.question or "Explain a next step."
                )
            request = message(
                "user",
                text,
                coding_task_id=task.id,
                coding_action=body.kind,
                question=body.question,
                code_snapshot=task.code,
                assistance=body.kind in ("hint", "help"),
            )
            request["id"] = str(body.request_id)
            interview.messages = [*interview.messages, request]
            # Preserve code, submission and assistance evidence even if the model goes offline.
            save(interview, session)
        await next_reply(interview, session, llm)
        return serialize(interview)
