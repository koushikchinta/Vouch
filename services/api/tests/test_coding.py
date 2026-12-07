import json
from uuid import uuid4

import pytest
from fastapi import HTTPException

from vouch.llm import get_interviewer
from vouch.main import app


class CodingLLM:
    def __init__(self):
        self.reply = {
            "speech": (
                "I've opened a coding task in your notepad. Write a function to remove duplicates."
            ),
            "action": "open_coding",
            "notes": "",
            "task": {
                "title": "Remove duplicates",
                "prompt": (
                    "Return unique integers from a list while preserving their original order."
                ),
                "language": "python",
                "starter_code": "def unique(values):\n    pass\n",
            },
        }
        self.calls = []
        self.fail = False

    async def chat(self, messages, schema=None):
        self.calls.append(messages)
        if self.fail:
            raise HTTPException(502, "Local model unavailable")
        return json.dumps(self.reply)


@pytest.fixture
def coding_model():
    model = CodingLLM()
    app.dependency_overrides[get_interviewer] = lambda: model
    return model


def opened(client, model, *, hints=True):
    session = client.post("/interviews", json={"allow_hints": hints}).json()
    response = client.post(f"/interviews/{session['id']}/reply")
    assert response.status_code == 200
    data = response.json()
    return data["id"], data["tasks"][0]


def draft(
    client, session_id, task, code="def unique(values):\n    return list(dict.fromkeys(values))\n"
):
    return client.put(
        f"/interviews/{session_id}/coding/{task['id']}/draft",
        json={"code": code, "language": "python", "revision": task["revision"]},
    )


def action(client, session_id, task, kind, **extra):
    return client.post(
        f"/interviews/{session_id}/coding/{task['id']}/actions",
        json={"request_id": str(uuid4()), "kind": kind, "revision": task["revision"], **extra},
    )


def test_model_opens_notepad_and_draft_survives_reload(client, coding_model):
    session_id, task = opened(client, coding_model)
    assert task["code"].startswith("def unique")
    saved = draft(client, session_id, task)
    assert saved.status_code == 200
    restored = client.get(f"/interviews/{session_id}").json()["tasks"][0]
    assert restored["code"] == saved.json()["code"]
    assert restored["revision"] == 1
    assert restored["status"] == "active"


def test_hint_sees_saved_code_and_is_logged_as_assistance(client, coding_model):
    session_id, task = opened(client, coding_model)
    task = draft(client, session_id, task, "def unique(values):\n    seen = set()\n").json()
    coding_model.reply = {
        "speech": "Try tracking values you have already seen.",
        "action": "hint",
        "notes": "Use a set to check membership before appending.",
        "task": None,
    }
    result = action(client, session_id, task, "hint")
    assert result.status_code == 200
    assert "seen = set()" in coding_model.calls[-1][0]["content"]
    messages = result.json()["messages"]
    assert messages[-1]["assistance"] and messages[-2]["assistance"]
    assert messages[-1]["notes"].startswith("Use a set")
    assert messages[-2]["code_snapshot"] == task["code"]


def test_stale_drafts_cannot_overwrite_newer_code(client, coding_model):
    session_id, task = opened(client, coding_model)
    assert draft(client, session_id, task, "first = True").status_code == 200
    assert draft(client, session_id, task, "stale = True").status_code == 409
    assert client.get(f"/interviews/{session_id}").json()["tasks"][0]["code"] == "first = True"


def test_submission_is_immutable_and_retry_does_not_duplicate(client, coding_model):
    session_id, task = opened(client, coding_model)
    task = draft(client, session_id, task).json()
    coding_model.reply = {
        "speech": "Your approach preserves order. What is its complexity?",
        "action": "review_code",
        "code_evidence": "def unique(values):",
        "task": None,
        "notes": "Consider hash table costs.",
    }
    body = {"request_id": str(uuid4()), "kind": "submit", "revision": task["revision"]}
    url = f"/interviews/{session_id}/coding/{task['id']}/actions"
    first = client.post(url, json=body)
    assert first.status_code == 200
    assert client.post(url, json=body).json() == first.json()
    submitted = first.json()["tasks"][0]
    assert submitted["status"] == "submitted"
    assert submitted["submissions"][0]["code"] == task["code"]
    assert draft(client, session_id, task).status_code == 409


def test_failed_review_preserves_submitted_code(client, coding_model):
    session_id, task = opened(client, coding_model)
    coding_model.fail = True
    response = action(client, session_id, task, "submit")
    assert response.status_code == 502
    stored = client.get(f"/interviews/{session_id}").json()
    assert stored["tasks"][0]["status"] == "submitted"
    assert stored["messages"][-1]["coding_action"] == "submit"


def test_hint_permissions_are_enforced_for_buttons_and_model_actions(client, coding_model):
    session_id, task = opened(client, coding_model, hints=False)
    assert action(client, session_id, task, "hint").status_code == 403
    assert (
        action(client, session_id, task, "help", question="Explain the solution").status_code == 403
    )


def test_cross_interview_task_access_is_rejected(client, coding_model):
    session_id, task = opened(client, coding_model)
    other = client.post("/interviews", json={}).json()["id"]
    assert draft(client, other, task).status_code == 404
    assert action(client, other, task, "hint").status_code == 404


def test_model_cannot_replace_an_active_notepad(client, coding_model):
    session_id, task = opened(client, coding_model)
    # Explicit assistance must not create another task even if the model requests it.
    result = action(client, session_id, task, "hint")
    assert result.status_code == 502
    restored = client.get(f"/interviews/{session_id}").json()
    assert len(restored["tasks"]) == 1
    assert restored["tasks"][0]["id"] == task["id"]


def test_empty_submission_and_oversized_code_are_rejected(client, coding_model):
    session_id, task = opened(client, coding_model)
    empty = draft(client, session_id, task, "").json()
    assert action(client, session_id, empty, "submit").status_code == 422
    assert draft(client, session_id, empty, "x" * 50001).status_code == 422


def test_missing_task_action_is_recoverable(client, coding_model):
    coding_model.reply = {
        "speech": "Please code a function.",
        "action": "open_coding",
        "task": None,
    }
    session_id = client.post("/interviews", json={}).json()["id"]
    assert client.post(f"/interviews/{session_id}/reply").status_code == 502
    assert client.get(f"/interviews/{session_id}").json()["tasks"] == []


def test_coding_evidence_and_assistance_are_sent_to_evaluation(client, coding_model):
    session_id, task = opened(client, coding_model)
    task = draft(client, session_id, task).json()
    coding_model.reply = {
        "speech": "Check the values you have already seen.",
        "action": "hint",
        "notes": "Use a set.",
        "task": None,
    }
    assert action(client, session_id, task, "hint").status_code == 200
    coding_model.reply = {
        "summary": "Review of the code and assisted reasoning.",
        "strengths": [],
        "improvements": [],
        "criteria": [],
    }
    result = client.post(f"/interviews/{session_id}/finish")
    assert result.status_code == 200
    prompt = coding_model.calls[-1]
    assert "not executed" in prompt[-1]["content"]
    assert "dict.fromkeys" in prompt[-1]["content"]
    assert "ASSISTANCE EVENTS" in prompt[-1]["content"]
    assert "Use a set" in prompt[-1]["content"]


def add_turn(session_id, text, role="user"):
    from sqlalchemy.orm import Session

    from vouch import main
    from vouch.database import Interview
    from vouch.interviews import message

    with Session(main.engine) as db:
        interview = db.get(Interview, session_id)
        interview.messages = [*interview.messages, message(role, text)]
        db.commit()


def test_dsa_request_requires_a_notepad_action(client, coding_model):
    session_id = client.post("/interviews", json={}).json()["id"]
    add_turn(session_id, "Shall we have some DSA?")
    coding_model.reply = {"speech": "Ready for a quick DSA question?", "action": "speak"}
    # A spoken-only answer is rejected instead of silently failing to open a task.
    assert client.post(f"/interviews/{session_id}/reply").status_code == 502
    coding_model.reply = CodingLLM().reply
    response = client.post(f"/interviews/{session_id}/reply")
    assert response.status_code == 200
    assert len(response.json()["tasks"]) == 1


def test_spoken_assignment_is_converted_before_delivery(client, coding_model):
    source = "Reverse a linked list in-place using O(1) extra space and O(n) time."
    calls = []

    async def chat(messages, schema=None):
        calls.append(messages)
        if "title" in schema["properties"]:
            assert source in messages[-1]["content"]
            return json.dumps(
                {
                    "title": "Reverse a linked list",
                    "prompt": source,
                    "language": "python",
                    "starter_code": "def reverse(head):\n    pass\n",
                }
            )
        return json.dumps({"speech": source, "action": "speak", "task": None})

    coding_model.chat = chat
    session_id = client.post("/interviews", json={}).json()["id"]
    response = client.post(f"/interviews/{session_id}/reply")
    assert response.status_code == 200
    assert len(calls) == 2
    assert response.json()["tasks"][0]["prompt"] == source
    assert response.json()["messages"][-1]["kind"] == "open_coding"


def test_manual_open_restores_problem_and_is_idempotent(client, coding_model):
    session_id = client.post("/interviews", json={}).json()["id"]
    source = "Reverse a linked list in-place using O(1) extra space and O(n) time."
    add_turn(session_id, source, "assistant")
    body = {"request_id": str(uuid4())}
    url = f"/interviews/{session_id}/coding/open"
    first = client.post(url, json=body)
    assert first.status_code == 200
    assert source in coding_model.calls[-1][0]["content"]
    assert client.post(url, json=body).json() == first.json()
    assert len(coding_model.calls) == 1


@pytest.mark.parametrize(
    "text",
    [
        "Shall we have some DSA?",
        "Where I have to code?",
        "Open the notepad",
        "Let's practice data structures and algorithms",
    ],
)
def test_coding_requests(text):
    from vouch.coding_intent import requests_coding

    assert requests_coding(text)


@pytest.mark.parametrize(
    "text",
    [
        "What is DSA?",
        "Explain algorithms",
        "No coding please",
        "Tell me about yourself",
    ],
)
def test_conceptual_questions_do_not_force_coding(text):
    from vouch.coding_intent import requests_coding

    assert not requests_coding(text)


def test_review_receives_submitted_code_as_recent_attachment(client, coding_model):
    session_id, task = opened(client, coding_model)
    task = draft(
        client, session_id, task, "def unique(values):\n    return sorted(set(values))"
    ).json()
    coding_model.reply = {
        "speech": "Sorting changes the original order. How could you preserve it?",
        "action": "review_code",
        "task": None,
        "notes": "sorted(set(values)) removes duplicates but sorts the output.",
        "code_evidence": "return sorted(set(values))",
    }
    response = action(client, session_id, task, "submit")
    assert response.status_code == 200
    prompt = coding_model.calls[-1]
    attachment = prompt[-2]
    assert attachment["role"] == "user"
    assert "return sorted(set(values))" in attachment["content"]
    assert '"status": "submitted"' in attachment["content"]
    assert "review_code" in prompt[-1]["content"]
    assert response.json()["messages"][-1]["coding_task_id"] == task["id"]
    # A subsequent spoken follow-up still receives the same submitted code.
    add_turn(session_id, "I submitted this approach. Can you see my code?")
    assert client.post(f"/interviews/{session_id}/reply").status_code == 200
    assert "return sorted(set(values))" in coding_model.calls[-1][-2]["content"]


def test_review_cannot_claim_to_read_different_code(client, coding_model):
    session_id, task = opened(client, coding_model)
    coding_model.reply = {
        "speech": "Your implementation looks correct.",
        "action": "review_code",
        "task": None,
        "notes": "Review.",
        "code_evidence": "this code does not exist in the submission",
    }
    response = action(client, session_id, task, "submit")
    assert response.status_code == 502
    saved = client.get(f"/interviews/{session_id}").json()
    assert saved["tasks"][0]["status"] == "submitted"
    assert saved["messages"][-1]["role"] == "user"
