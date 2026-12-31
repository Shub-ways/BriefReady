import json

from app.errors import ServiceError


class FakeProvider:
    """Plays back scripted outputs, in order. A third call always fails the test."""

    def __init__(self, *outputs: dict | str | ServiceError) -> None:
        self.outputs = list(outputs)
        self.calls: list[dict] = []

    async def generate_json(self, **kwargs) -> str:
        self.calls.append(kwargs)
        assert len(self.calls) <= 2, "call budget exceeded"
        output = self.outputs.pop(0)
        if isinstance(output, Exception):
            raise output
        return output if isinstance(output, str) else json.dumps(output)


def candidate(quote: str | None = None, status: str = "confirmed", **changes) -> dict:
    return {
        "status": status,
        "category": "functional",
        "modality": "undetermined" if status == "missing" else "required",
        "condition": "",
        "claim": f"Claim about {quote}",
        "reason": "A reason.",
        "evidence": [evidence(quote)] if quote is not None else [],
        "question": None,
    } | changes


def evidence(quote: str, before: str = "", after: str = "") -> dict:
    return {"quote": quote, "context_before": before, "context_after": after}


def question(text: str = "Which one?", priority: str = "P2") -> dict:
    return {"text": text, "priority": priority}


def decision(id_: str, verdict: str = "supported", **changes) -> dict:
    return {
        "id": id_,
        "verdict": verdict,
        "modality": "required",
        "conflicts_with": [],
        "reason": "A review reason.",
        "question_is_redundant": False,
        "question": None,
    } | changes


def extraction(*candidates) -> dict:
    return {"candidates": list(candidates)}


def review(*decisions) -> dict:
    return {"decisions": list(decisions)}
