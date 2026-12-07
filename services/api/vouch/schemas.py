from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Criterion(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=80)
    weight: int = Field(ge=1, le=100)
    guidance: str = Field(default="", max_length=2000)


class AgentConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=100)
    role: str = Field(min_length=2, max_length=120)
    language: Literal["en"] = "en"
    level: Literal["Intern", "Junior", "Mid-level", "Senior", "Staff"] = "Mid-level"
    description: str = Field(default="", max_length=500)
    tech_stack: list[str] = Field(default_factory=list, max_length=30)
    interviewer_prompt: str = Field(min_length=20, max_length=20000)
    evaluator_prompt: str = Field(min_length=20, max_length=20000)
    duration_minutes: int = Field(default=30, ge=10, le=180)
    activities: list[Literal["Technical", "Coding", "Behavioral", "Puzzles"]] = Field(min_length=1)
    criteria: list[Criterion] = Field(min_length=1, max_length=15)
    resume_required: bool = True
    personalize_from_resume: bool = True
    camera_required: bool = True
    microphone_required: bool = True
    proctor_audio: bool = True
    proctor_video: bool = True
    track_workspace_activity: bool = False
    record_audio: bool = True
    record_video: bool = True
    allow_hints: bool = False

    @field_validator("tech_stack")
    @classmethod
    def clean_stack(cls, values: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(value.strip() for value in values if value.strip()))
        if any(len(value) > 80 for value in cleaned):
            raise ValueError("Technology names must be at most 80 characters")
        return cleaned

    @field_validator("activities")
    @classmethod
    def unique_activities(cls, values: list[str]) -> list[str]:
        return list(dict.fromkeys(values))

    @model_validator(mode="after")
    def validate_configuration(self):
        if sum(item.weight for item in self.criteria) != 100:
            raise ValueError("Evaluation weights must total 100%")
        if len({item.name.strip().casefold() for item in self.criteria}) != len(self.criteria):
            raise ValueError("Evaluation criteria must have unique names")
        if self.proctor_video and not self.camera_required:
            raise ValueError("Video proctoring requires the camera")
        if self.proctor_audio and not self.microphone_required:
            raise ValueError("Audio proctoring requires the microphone")
        return self


class AgentOut(AgentConfig):
    id: str
    status: Literal["draft", "published", "archived"]
    version: int
    created_at: str
    updated_at: str


class StatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["draft", "published", "archived"]
