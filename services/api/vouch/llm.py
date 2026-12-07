"""Local Ollama interviewer. Reasoning output is never treated as spoken text."""

import os
import re

import httpx
from fastapi import HTTPException


class OllamaInterviewer:
    def __init__(self, base_url=None, model=None, transport=None):
        self.base_url = (base_url or os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434")).rstrip(
            "/"
        )
        self.model = model or os.getenv("OLLAMA_MODEL", "lfm3:latest")
        self.transport = transport

    async def chat(self, messages: list[dict], schema: dict | None = None) -> str:
        payload = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "think": False,
            "keep_alive": "15m",
            "options": {
                "temperature": 0.2 if schema else 0.45,
                "num_predict": 1200 if schema else 180,
                "num_ctx": 16384,
            },
        }
        if schema:
            payload["format"] = schema
        try:
            async with httpx.AsyncClient(timeout=120, transport=self.transport) as client:
                response = await client.post(f"{self.base_url}/api/chat", json=payload)
                response.raise_for_status()
            body = response.json()
            text = body.get("message", {}).get("content", "")
            if not isinstance(text, str) or not text.strip():
                raise ValueError("No spoken content")
            # Some locally imported models still emit inline thinking tags.
            text = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
            if not text:
                raise ValueError("No spoken content")
            return text if schema else text.replace("**", "").replace("`", "")[:1200]
        except httpx.TimeoutException as exc:
            raise HTTPException(
                504, "LFM3 took too long. Your interview is saved; retry the question."
            ) from exc
        except (httpx.HTTPError, ValueError, AttributeError) as exc:
            raise HTTPException(
                502, "Ollama could not produce an interview reply. Check that lfm3 is running."
            ) from exc


def get_interviewer() -> OllamaInterviewer:
    return OllamaInterviewer()
