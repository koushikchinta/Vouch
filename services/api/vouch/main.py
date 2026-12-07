import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from vouch.coding import router as coding_router
from vouch.database import Agent, Base, engine, get_session
from vouch.interviews import router as interview_router
from vouch.schemas import AgentConfig, AgentOut, StatusUpdate
from vouch.speech import router as speech_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.getenv("VOUCH_MODE", "development") != "development":
        raise RuntimeError(
            "This foundation only supports local development; authentication is pending"
        )
    Base.metadata.create_all(engine)
    yield


app = FastAPI(title="Vouch API", version="0.1.0", lifespan=lifespan)
app.include_router(speech_router)
app.include_router(interview_router)
app.include_router(coding_router)
Database = Annotated[Session, Depends(get_session)]


def serialize(agent: Agent) -> dict:
    return {
        **agent.config,
        "id": agent.id,
        "status": agent.status,
        "version": agent.version,
        "created_at": agent.created_at.isoformat(),
        "updated_at": agent.updated_at.isoformat(),
    }


def find_agent(agent_id: str, session: Session) -> Agent:
    agent = session.get(Agent, agent_id)
    if agent is None:
        raise HTTPException(404, "Agent not found")
    return agent


@app.get("/health")
def health(session: Database):
    session.execute(text("SELECT 1"))
    return {"status": "ok", "mode": "development"}


@app.get("/agents", response_model=list[AgentOut])
def list_agents(session: Database):
    return [
        serialize(agent)
        for agent in session.scalars(select(Agent).order_by(Agent.created_at.desc()))
    ]


@app.post("/agents", response_model=AgentOut, status_code=201)
def create_agent(config: AgentConfig, session: Database):
    agent = Agent(config=config.model_dump())
    session.add(agent)
    session.commit()
    session.refresh(agent)
    return serialize(agent)


@app.get("/agents/{agent_id}", response_model=AgentOut)
def get_agent(agent_id: str, session: Database):
    return serialize(find_agent(agent_id, session))


@app.put("/agents/{agent_id}", response_model=AgentOut)
def update_agent(agent_id: str, config: AgentConfig, session: Database):
    agent = find_agent(agent_id, session)
    if agent.status != "draft":
        raise HTTPException(
            409, "Only drafts can be edited. Duplicate this agent to create a new version."
        )
    agent.config = config.model_dump()
    agent.updated_at = datetime.now(UTC)
    session.commit()
    session.refresh(agent)
    return serialize(agent)


@app.patch("/agents/{agent_id}/status", response_model=AgentOut)
def change_status(agent_id: str, update: StatusUpdate, session: Database):
    agent = find_agent(agent_id, session)
    if update.status == agent.status:
        return serialize(agent)
    allowed = {"draft": {"published", "archived"}, "published": {"archived"}, "archived": set()}
    if update.status not in allowed[agent.status]:
        raise HTTPException(409, "This status transition is not allowed")
    agent.status = update.status
    agent.updated_at = datetime.now(UTC)
    session.commit()
    session.refresh(agent)
    return serialize(agent)


@app.post("/agents/{agent_id}/duplicate", response_model=AgentOut, status_code=201)
def duplicate_agent(agent_id: str, session: Database):
    source = find_agent(agent_id, session)
    config = {**source.config, "name": f"{source.config['name'][:93]} (copy)"}
    agent = Agent(config=config, version=source.version + 1)
    session.add(agent)
    session.commit()
    session.refresh(agent)
    return serialize(agent)
