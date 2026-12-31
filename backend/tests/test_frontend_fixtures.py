"""The frontend tests use these responses, so they must satisfy the real contract."""

from pathlib import Path

import pytest

from app.contracts import AnalysisResponse

FIXTURES = Path(__file__).resolve().parents[2] / "frontend" / "src" / "test"


@pytest.mark.parametrize("name", ["complete", "partial"])
def test_frontend_fixture_is_a_valid_response(name):
    text = (FIXTURES / f"{name}.fixture.json").read_text(encoding="utf-8")
    assert AnalysisResponse.model_validate_json(text).state == name
