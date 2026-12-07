import asyncio
import io
import json
import wave
from datetime import datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException

from vouch.llm import OllamaInterviewer, get_interviewer
from vouch.main import app
from vouch.speech import Transcript, get_transcriber


def audio():
    output = io.BytesIO()
    with wave.open(output, "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(16000)
        stream.writeframes(b"\x00\x00" * 16000)
    return output.getvalue()


class FakeLLM:
    def __init__(self):
        self.calls = []
        self.fail = False

    async def chat(self, messages, schema=None):
        self.calls.append(messages)
        if self.fail:
            raise HTTPException(502, "Model unavailable")
        if schema and "speech" in schema.get("properties", {}):
            return json.dumps(
                {
                    "speech": "What tradeoff did you make in your project?",
                    "action": "speak",
                    "task": None,
                    "notes": "",
                }
            )
        if schema:
            return json.dumps(
                {
                    "summary": "You explained the project clearly.",
                    "strengths": ["Concrete example"],
                    "improvements": ["Discuss tradeoffs"],
                    "criteria": [
                        {"name": name, "score": score, "evidence": "Described an API project."}
                        for name, score in [
                            ("Technical knowledge", 7),
                            ("Problem-solving", 6),
                            ("Communication", 8),
                        ]
                    ],
                }
            )
        return "What tradeoff did you make in your project?"


@pytest.fixture
def models():
    llm = FakeLLM()

    class FakeSTT:
        async def transcribe(self, payload, duration):
            return Transcript(
                text="I built a Python API with PostgreSQL.",
                model="Cohere Nano",
                duration_seconds=duration,
            )

    app.dependency_overrides[get_interviewer] = lambda: llm
    app.dependency_overrides[get_transcriber] = lambda: FakeSTT()
    return llm


def start(client):
    response = client.post("/interviews", json={"role": "Backend Engineer", "level": "Senior"})
    assert response.status_code == 201
    return response.json()["id"]


def answer(client, session_id):
    chunk = str(uuid4())
    response = client.post(
        f"/interviews/{session_id}/chunks/{chunk}",
        content=audio(),
        headers={"Content-Type": "audio/wav"},
    )
    assert response.status_code == 200
    turn = {"turn_id": str(uuid4()), "chunk_ids": [chunk]}
    return chunk, turn


def test_live_session_persists_answers_and_retries_without_duplicate_turns(client, models):
    session_id = start(client)
    assert client.post(f"/interviews/{session_id}/reply").status_code == 200
    assert client.post(f"/interviews/{session_id}/reply").status_code == 200
    assert len(models.calls) == 1
    chunk, turn = answer(client, session_id)
    first = client.post(f"/interviews/{session_id}/turns", json=turn)
    assert first.status_code == 200
    assert [item["role"] for item in first.json()["messages"]] == ["assistant", "user", "assistant"]
    assert client.post(f"/interviews/{session_id}/turns", json=turn).json() == first.json()
    assert len(models.calls) == 2
    assert client.get(f"/interviews/{session_id}/recordings/{chunk}").content == audio()
    assert client.get("/interviews").json()[0]["message_count"] == 3
    assert client.get(f"/interviews/{session_id}").json()["agent"]["language"] == "en"


def test_model_failure_keeps_the_answer_and_audio_for_recovery(client, models):
    session_id = start(client)
    client.post(f"/interviews/{session_id}/reply")
    chunk, turn = answer(client, session_id)
    models.fail = True
    assert client.post(f"/interviews/{session_id}/turns", json=turn).status_code == 502
    stored = client.get(f"/interviews/{session_id}").json()
    assert stored["messages"][-1]["role"] == "user"
    assert client.get(f"/interviews/{session_id}/recordings/{chunk}").status_code == 200
    models.fail = False
    result = client.post(f"/interviews/{session_id}/turns", json=turn)
    assert len(result.json()["messages"]) == 3


def test_audio_cannot_be_reused_or_borrowed_from_another_session(client, models):
    one, two = start(client), start(client)
    chunk, turn = answer(client, one)
    assert client.post(f"/interviews/{two}/turns", json=turn).status_code == 422
    assert client.post(f"/interviews/{one}/turns", json=turn).status_code == 200
    assert (
        client.post(f"/interviews/{one}/turns", json={**turn, "turn_id": str(uuid4())}).status_code
        == 409
    )
    assert client.get(f"/interviews/{two}/recordings/{chunk}").status_code == 404


def test_finish_computes_weighted_scores_and_locks_the_interview(client, models):
    session_id = start(client)
    client.post(f"/interviews/{session_id}/reply")
    _, turn = answer(client, session_id)
    client.post(f"/interviews/{session_id}/turns", json=turn)
    result = client.post(f"/interviews/{session_id}/finish")
    assert result.status_code == 200
    assert result.json()["evaluation"]["overall_score"] == 68.0
    assert result.json()["status"] == "completed"
    assert client.post(f"/interviews/{session_id}/turns", json=turn).status_code == 409
    assert client.post(f"/interviews/{session_id}/reply").status_code == 409
    assert client.post(f"/interviews/{session_id}/finish").json() == result.json()


def test_empty_interview_has_no_invented_rating(client, models):
    session_id = start(client)
    result = client.post(f"/interviews/{session_id}/finish").json()
    assert result["evaluation"]["overall_score"] is None
    assert models.calls == []


def test_invalid_agent_and_audio_are_rejected(client, models):
    assert client.post("/interviews", json={"agent_id": str(uuid4())}).status_code == 404
    session_id = start(client)
    assert (
        client.post(
            f"/interviews/{session_id}/chunks/{uuid4()}",
            content=b"not audio",
            headers={"Content-Type": "audio/wav"},
        ).status_code
        == 422
    )


def test_ollama_disables_thinking_and_uses_lfm3():
    def handler(request):
        payload = json.loads(request.read())
        assert payload["model"] == "lfm3:latest"
        assert payload["think"] is False
        assert payload["stream"] is False
        return httpx.Response(200, json={"message": {"content": "What did you build?"}})

    llm = OllamaInterviewer(transport=httpx.MockTransport(handler))
    assert asyncio.run(llm.chat([{"role": "user", "content": "Begin"}])) == "What did you build?"


def test_ollama_does_not_speak_reasoning_only():
    llm = OllamaInterviewer(
        transport=httpx.MockTransport(
            lambda request: httpx.Response(
                200, json={"message": {"thinking": "private", "content": ""}}
            )
        )
    )
    with pytest.raises(HTTPException) as failure:
        asyncio.run(llm.chat([]))
    assert failure.value.status_code == 502


def test_disabled_audio_recording_keeps_transcript_without_audio_bytes(client, models):
    initial = client.post("/interviews", json={}).json()
    config = {**initial["agent"], "record_audio": False}
    agent = client.post("/agents", json=config).json()
    session_id = client.post("/interviews", json={"agent_id": agent["id"]}).json()["id"]
    chunk, turn = answer(client, session_id)
    result = client.post(f"/interviews/{session_id}/turns", json=turn)
    assert result.status_code == 200
    assert result.json()["messages"][0]["text"] == "I built a Python API with PostgreSQL."
    assert client.get(f"/interviews/{session_id}/recordings/{chunk}").status_code == 404
    assert client.get(f"/interviews/{session_id}/recordings").json()[0]["saved"] is False


def test_saved_interview_dates_include_utc_timezone(client):
    session_id = start(client)
    detail = client.get(f"/interviews/{session_id}").json()
    listed = client.get("/interviews").json()[0]
    assert datetime.fromisoformat(detail["created_at"]).utcoffset() == timedelta(0)
    assert datetime.fromisoformat(listed["created_at"]).utcoffset() == timedelta(0)
