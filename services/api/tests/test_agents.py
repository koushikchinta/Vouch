from copy import deepcopy

import pytest
from sqlalchemy.orm import Session

import vouch.main as main
from vouch.database import Agent


@pytest.fixture
def config():
    return {
        "name": "Backend interviewer",
        "role": "Backend Engineer",
        "activities": ["Coding"],
        "interviewer_prompt": "Ask one question at a time and probe the candidate's reasoning.",
        "evaluator_prompt": "Rate demonstrated skills with supporting evidence from the interview.",
        "criteria": [{"name": "Correctness", "weight": 70}, {"name": "Reasoning", "weight": 30}],
    }


def test_agent_lifecycle_and_immutable_publication(client, config):
    created = client.post("/agents", json=config)
    assert created.status_code == 201
    agent = created.json()
    assert agent["language"] == "en"
    assert agent["record_audio"] and agent["record_video"] and agent["resume_required"]
    agent_id = agent["id"]
    assert client.get("/agents").json()[0]["id"] == agent_id
    assert client.put(f"/agents/{agent_id}", json={**config, "name": "Revised"}).status_code == 200
    assert (
        client.patch(f"/agents/{agent_id}/status", json={"status": "published"}).status_code == 200
    )
    assert client.put(f"/agents/{agent_id}", json=config).status_code == 409
    assert client.patch(f"/agents/{agent_id}/status", json={"status": "draft"}).status_code == 409
    assert (
        client.patch(f"/agents/{agent_id}/status", json={"status": "archived"}).status_code == 200
    )
    assert (
        client.patch(f"/agents/{agent_id}/status", json={"status": "published"}).status_code == 409
    )


def test_duplicate_is_an_independent_draft(client, config):
    original = client.post("/agents", json=config).json()
    client.patch(f"/agents/{original['id']}/status", json={"status": "published"})
    copied = client.post(f"/agents/{original['id']}/duplicate").json()
    assert copied["status"] == "draft"
    assert copied["id"] != original["id"]
    assert copied["version"] == 2
    client.put(f"/agents/{copied['id']}", json={**config, "name": "Changed copy"})
    assert client.get(f"/agents/{original['id']}").json()["name"] == config["name"]


@pytest.mark.parametrize(
    "change",
    [
        {"criteria": [{"name": "Correctness", "weight": 60}]},
        {"criteria": [{"name": "Same", "weight": 50}, {"name": "same", "weight": 50}]},
        {"camera_required": False, "proctor_video": True},
        {"microphone_required": False, "proctor_audio": True},
        {"criteria": [{"name": "  ", "weight": 100}]},
        {"language": "hi"},
        {"language": "auto"},
        {"activities": []},
        {"duration_minutes": 0},
        {"interviewer_prompt": "short"},
        {"role": "  "},
        {"unexpected": "must not be silently accepted"},
    ],
)
def test_invalid_configuration_is_not_persisted(client, config, change):
    body = deepcopy(config)
    body.update(change)
    assert client.post("/agents", json=body).status_code == 422
    assert client.get("/agents").json() == []


def test_unknown_agent_and_status(client, config):
    assert client.get("/agents/missing").status_code == 404
    agent = client.post("/agents", json=config).json()
    assert (
        client.patch(f"/agents/{agent['id']}/status", json={"status": "invalid"}).status_code == 422
    )


def test_stack_is_normalized_and_health_works(client, config):
    agent = client.post("/agents", json={**config, "tech_stack": [" Python ", "", "Python"]}).json()
    assert agent["tech_stack"] == ["Python"]
    assert client.get("/health").json()["status"] == "ok"


def test_legacy_agent_defaults_to_english_without_mutating_stored_config(client, config):
    with Session(main.engine) as session:
        legacy = Agent(config=config, status="published")
        session.add(legacy)
        session.commit()
        agent_id = legacy.id
        assert "language" not in legacy.config
    response = client.get(f"/agents/{agent_id}")
    assert response.status_code == 200
    assert response.json()["language"] == "en"
