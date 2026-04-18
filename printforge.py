#!/usr/bin/env python3
"""
PrintForge — Unified Launcher
Usage:
  python3 printforge.py           # TUI
  python3 printforge.py --web     # Browser UI
  python3 printforge.py input.html output.pdf   # Direct export
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from tui import main

if __name__ == "__main__":
    main()
