"""Compares BriefReady with a single-call baseline. Read evaluation/PROTOCOL.md first."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))  # The evaluation runs the product's own code.
