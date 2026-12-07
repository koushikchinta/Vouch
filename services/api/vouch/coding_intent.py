"""Recognize requests and prevent spoken coding assignments without a notepad."""

import re


def requests_coding(text: str) -> bool:
    text = text.lower().replace("’", "'")
    if re.search(
        r"\b(no coding|without coding|skip (?:the )?(?:coding|dsa)|don't want to code)\b", text
    ):
        return False
    if re.search(
        r"\b(coding (?:task|question|exercise|challenge|problem)|let'?s code|start coding)\b", text
    ):
        return True
    if re.search(r"\bwhere\b.{0,60}\b(code|write|type)\b", text):
        return True
    if re.search(r"\b(open|show|bring up)\b.{0,35}\b(notepad|editor)\b", text):
        return True
    topic = re.search(r"\b(dsa|data structures?(?: and algorithms?)?|algorithms?)\b", text)
    if topic and re.search(r"\b(what is|what does|what do you mean|define|explain)\b", text):
        return False
    request = re.search(r"\b(shall|can|could|let'?s|give|try|practice|some|have|do|want)\b", text)
    return bool(topic and request)


def is_coding_assignment(text: str) -> bool:
    """Detect concrete implementation tasks, not general discussion of past work."""
    text = text.lower()
    if re.search(r"\b(how|when|why)\s+(did|have)\s+you\b", text):
        return False
    if re.search(
        r"\b(write|implement|code)\s+(?:(?:a|an|the|this)\s+)?"
        r"(?:\w+\s+){0,4}(function|method|algorithm|program|solution)\b",
        text,
    ):
        return True
    if re.search(
        r"\b(reverse|sort|merge|find|detect|remove)\b.{0,85}"
        r"\b(linked list|array|integers?|list|cycle|tree|graph|duplicates|substring|pairs?)\b",
        text,
    ):
        return True
    return bool(re.search(r"\bgiven\b.{0,60}\b(array|list|string|integers?|tree|graph)\b", text))
