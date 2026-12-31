"""Write contracts/schema.json from the Pydantic models. Run from backend/."""

import json
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from pydantic.json_schema import GenerateJsonSchema, models_json_schema  # noqa: E402

from app.contracts import (  # noqa: E402
    AnalysisRequest,
    AnalysisResponse,
    ErrorResponse,
    HealthResponse,
)

SCHEMA_PATH = BACKEND.parent / "contracts" / "schema.json"


class _Generator(GenerateJsonSchema):
    def field_title_should_be_set(self, schema) -> bool:
        return False  # Field titles would become noise aliases in TypeScript.


def build_schema() -> dict:
    refs, definitions = models_json_schema(
        [
            (AnalysisRequest, "validation"),
            (AnalysisResponse, "serialization"),
            (ErrorResponse, "serialization"),
            (HealthResponse, "serialization"),
        ],
        schema_generator=_Generator,
    )
    properties = {model.__name__: ref for (model, _), ref in refs.items()}
    return {
        "title": "BriefReadyContracts",
        "description": "Index of the top-level contracts. Not itself an API payload.",
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
        **definitions,
    }


if __name__ == "__main__":
    text = json.dumps(build_schema(), indent=2) + "\n"
    SCHEMA_PATH.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {SCHEMA_PATH}")
