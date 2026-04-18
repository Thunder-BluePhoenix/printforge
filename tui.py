#!/usr/bin/env python3
"""
PrintForge TUI
--------------
Terminal User Interface for selecting files, print formats, and exporting PDFs.
Inspired by Frappe's print_format system but fully standalone.
"""

import os
import sys
import json
from pathlib import Path

# Add parent directory so we can import engine
sys.path.insert(0, str(Path(__file__).parent))

from engine import PrintFormat, PrintSettings, html_to_pdf, save_formats, load_formats

# ── ANSI Codes ─────────────────────────────────────────────────────────────────
RESET   = "\033[0m"
BOLD    = "\033[1m"
DIM     = "\033[2m"
RED     = "\033[91m"
GREEN   = "\033[92m"
YELLOW  = "\033[93m"
BLUE    = "\033[94m"
MAGENTA = "\033[95m"
CYAN    = "\033[96m"
WHITE   = "\033[97m"
BG_DARK = "\033[48;5;236m"
BG_ACCENT = "\033[48;5;57m"


def clear():
    os.system("clear" if os.name != "nt" else "cls")


def banner():
    lines = [
        "",
        f"  {BG_ACCENT}{BOLD}{WHITE}   PrintForge PDF Studio   {RESET}",
        f"  {DIM}Frappe-style print engine — standalone{RESET}",
        "",
    ]
    for l in lines:
        print(l)


def rule(char="─", width=52):
    print(f"  {DIM}{char * width}{RESET}")


def print_section(title: str):
    print()
    print(f"  {BOLD}{CYAN}{title}{RESET}")
    rule()


def prompt(msg: str, default: str = "") -> str:
    dflt = f" {DIM}[{default}]{RESET}" if default else ""
    try:
        val = input(f"  {YELLOW}▶{RESET} {msg}{dflt}: ").strip()
        return val if val else default
    except (EOFError, KeyboardInterrupt):
        print()
        return default


def pick_from_list(items: list, title: str) -> int:
    """Show a numbered menu, return 0-based index."""
    print_section(title)
    for i, item in enumerate(items, 1):
        print(f"    {DIM}{i:>2}.{RESET}  {item}")
    print()
    while True:
        raw = prompt("Enter number", "1")
        try:
            idx = int(raw) - 1
            if 0 <= idx < len(items):
                return idx
        except ValueError:
            pass
        print(f"  {RED}✗ Invalid choice, try again.{RESET}")


def collect_source_files(folder: str) -> list[Path]:
    exts = {".html", ".htm", ".docx", ".rtf", ".doc", ".pages"}
    return sorted(
        [p for p in Path(folder).iterdir() if p.suffix.lower() in exts and p.is_file()]
    )


# ══════════════════════════════════════════════
# Flow 1 — Export existing HTML/DOCX file to PDF
# (like the original export_report_pdf.sh but smarter)
# ══════════════════════════════════════════════
def flow_export_file():
    clear(); banner()
    print_section("Export File → PDF")
    print(f"  This converts an existing HTML / DOCX / RTF file to a PDF,")
    print(f"  applying a PrintForge print format for styling.")
    print()

    folder = prompt("Source folder", str(Path.home() / "pdfs"))
    files = collect_source_files(folder)

    if not files:
        print(f"\n  {RED}No supported files found in {folder}{RESET}")
        return

    idx = pick_from_list([str(f.name) for f in files], "Source Files")
    src = files[idx]

    # Choose print format
    formats = PrintFormat.list_all()
    fmt_idx = pick_from_list(formats, "Print Format")
    fmt = PrintFormat.REGISTRY[formats[fmt_idx]]

    # Output path
    default_out = str(src.with_suffix(".pdf"))
    out = prompt("Output PDF path", default_out)
    if not out.endswith(".pdf"):
        out += ".pdf"
    out = str(Path(out).expanduser().resolve())

    print()
    print(f"  {DIM}Format  : {RESET}{fmt.name}")
    print(f"  {DIM}Input   : {RESET}{src}")
    print(f"  {DIM}Output  : {RESET}{out}")
    print()

    # Build a doc dict from the HTML file
    if src.suffix.lower() in (".html", ".htm"):
        html_content = src.read_text(encoding="utf-8", errors="replace")
        doc = {
            "title": src.stem.replace("_", " ").title(),
            "sections": [{"type": "html", "content": html_content}],
        }
    else:
        # For non-HTML use macOS textutil to get plain text, wrap in a text section
        import subprocess
        result = subprocess.run(
            ["textutil", "-convert", "txt", "-stdout", str(src)],
            capture_output=True, text=True
        )
        text = result.stdout if result.returncode == 0 else f"[Could not read {src.name}]"
        doc = {
            "title": src.stem.replace("_", " ").title(),
            "sections": [{"type": "text", "content": text}],
        }

    print(f"  {BLUE}⟳ Generating PDF...{RESET}", end="", flush=True)
    try:
        fmt.download_pdf(doc, out)
        print(f"\r  {GREEN}✓ PDF saved to: {out}{RESET}")
    except Exception as e:
        print(f"\r  {RED}✗ Error: {e}{RESET}")

    input(f"\n  {DIM}Press Enter to return to menu...{RESET}")


# ══════════════════════════════════════════════
# Flow 2 — Create a quick document and export
# ══════════════════════════════════════════════
def flow_create_doc():
    clear(); banner()
    print_section("Create Document → PDF")

    title = prompt("Document title", "My Report")
    subtitle = prompt("Subtitle (optional)", "")
    author = prompt("Author", "")
    date = prompt("Date", "")

    meta = {}
    if author: meta["Author"] = author
    if date:   meta["Date"] = date

    doc = {
        "title": title,
        "subtitle": subtitle,
        "meta": meta,
        "sections": [],
    }

    while True:
        print()
        print(f"  {BOLD}Sections ({len(doc['sections'])} added){RESET}")
        rule()
        options = ["Add text section", "Add table section", "Add page break", "Done — export PDF"]
        choice = pick_from_list(options, "What to add?")

        if choice == 0:  # text
            heading = prompt("Section heading (optional)", "")
            print(f"  {DIM}Enter section text (type . on a blank line to finish):{RESET}")
            lines = []
            while True:
                try:
                    line = input("    ")
                    if line.strip() == ".":
                        break
                    lines.append(line)
                except EOFError:
                    break
            doc["sections"].append({
                "type": "text",
                "heading": heading,
                "content": "\n".join(lines),
            })
            print(f"  {GREEN}✓ Text section added.{RESET}")

        elif choice == 1:  # table
            heading = prompt("Table heading", "Data Table")
            cols_raw = prompt("Column names (comma separated)", "Name,Value")
            columns = [c.strip() for c in cols_raw.split(",")]
            rows = []
            print(f"  {DIM}Enter rows (comma-separated values, . to stop):{RESET}")
            while True:
                row_raw = input("    ").strip()
                if row_raw == ".":
                    break
                rows.append([c.strip() for c in row_raw.split(",")])
            doc["sections"].append({
                "type": "table",
                "heading": heading,
                "columns": columns,
                "rows": rows,
            })
            print(f"  {GREEN}✓ Table section added.{RESET}")

        elif choice == 2:  # page break
            doc["sections"].append({"type": "pagebreak"})
            print(f"  {GREEN}✓ Page break added.{RESET}")

        elif choice == 3:  # done
            break

    # Pick format
    formats = PrintFormat.list_all()
    fmt_idx = pick_from_list(formats, "Print Format")
    fmt = PrintFormat.REGISTRY[formats[fmt_idx]]

    default_out = str(Path.home() / "pdfs" / (title.replace(" ", "_") + ".pdf"))
    out = prompt("Output PDF path", default_out)
    if not out.endswith(".pdf"):
        out += ".pdf"
    out = str(Path(out).expanduser().resolve())

    print(f"\n  {BLUE}⟳ Generating PDF...{RESET}", end="", flush=True)
    try:
        fmt.download_pdf(doc, out)
        print(f"\r  {GREEN}✓ PDF saved to: {out}{RESET}")
    except Exception as e:
        print(f"\r  {RED}✗ Error: {e}{RESET}")

    input(f"\n  {DIM}Press Enter to return...{RESET}")


# ══════════════════════════════════════════════
# Flow 3 — Manage Print Formats
# ══════════════════════════════════════════════
def flow_manage_formats():
    while True:
        clear(); banner()
        print_section("Print Format Manager")

        formats = PrintFormat.list_all()
        for i, name in enumerate(formats, 1):
            fmt = PrintFormat.REGISTRY[name]
            tpl = fmt.template_name or "(inline HTML)"
            print(f"    {DIM}{i:>2}.{RESET}  {BOLD}{name}{RESET}  {DIM}→ {tpl}{RESET}")

        print()
        options = ["View / Edit settings", "Preview format (console)", "← Back"]
        choice = pick_from_list(options, "Action")

        if choice == 0:
            fmt_names = PrintFormat.list_all()
            fmt_idx = pick_from_list(fmt_names, "Select Format")
            fmt = PrintFormat.REGISTRY[fmt_names[fmt_idx]]
            _edit_format_settings(fmt)

        elif choice == 1:
            fmt_names = PrintFormat.list_all()
            fmt_idx = pick_from_list(fmt_names, "Select Format")
            fmt = PrintFormat.REGISTRY[fmt_names[fmt_idx]]
            clear()
            print(f"\n  {BOLD}{fmt.name}{RESET}")
            rule()
            s = fmt.settings
            rows = [
                ("Font",            s.font),
                ("Font Size",       f"{s.font_size}pt"),
                ("Margins",         f"T:{s.margin_top} B:{s.margin_bottom} L:{s.margin_left} R:{s.margin_right} mm"),
                ("Page Number",     s.page_number),
                ("Section Headings",str(s.show_section_headings)),
                ("Line Breaks",     str(s.line_breaks)),
                ("Page Size",       s.page_size),
                ("Orientation",     s.orientation),
            ]
            for label, val in rows:
                print(f"    {DIM}{label:<22}{RESET}{val}")
            input(f"\n  {DIM}Press Enter...{RESET}")

        elif choice == 2:
            break


def _edit_format_settings(fmt: PrintFormat):
    clear(); banner()
    print_section(f"Edit: {fmt.name}")
    s = fmt.settings

    s.font       = prompt("Font", s.font)
    s.font_size  = int(prompt("Font size (pt)", str(s.font_size)) or s.font_size)
    s.margin_top = float(prompt("Margin top (mm)", str(s.margin_top)) or s.margin_top)
    s.margin_bottom = float(prompt("Margin bottom (mm)", str(s.margin_bottom)) or s.margin_bottom)
    s.margin_left   = float(prompt("Margin left (mm)", str(s.margin_left)) or s.margin_left)
    s.margin_right  = float(prompt("Margin right (mm)", str(s.margin_right)) or s.margin_right)
    pg_opts = ["Hide", "Top Left", "Top Center", "Top Right", "Bottom Left", "Bottom Center", "Bottom Right"]
    pg_idx = pick_from_list(pg_opts, "Page number position")
    s.page_number = pg_opts[pg_idx]
    size_opts = ["A4", "Letter", "Legal"]
    sz_idx = pick_from_list(size_opts, "Page size")
    s.page_size = size_opts[sz_idx]
    orient_opts = ["portrait", "landscape"]
    or_idx = pick_from_list(orient_opts, "Orientation")
    s.orientation = orient_opts[or_idx]

    fmt.settings = s
    save_formats()
    print(f"\n  {GREEN}✓ Settings saved.{RESET}")
    input(f"  {DIM}Press Enter...{RESET}")


# ══════════════════════════════════════════════
# Flow 4 — Launch Web UI
# ══════════════════════════════════════════════
def flow_launch_web():
    clear(); banner()
    print_section("Launch Browser UI")
    print(f"  Starting PrintForge web server on http://localhost:5678")
    print(f"  {DIM}Press Ctrl+C to stop.{RESET}")
    print()
    os.execlp(sys.executable, sys.executable,
              str(Path(__file__).parent / "web_server.py"))


# ══════════════════════════════════════════════
# Main menu
# ══════════════════════════════════════════════
def main():
    import argparse
    parser = argparse.ArgumentParser(
        prog="printforge",
        description="PrintForge — standalone PDF studio inspired by Frappe print_format",
    )
    parser.add_argument("--web", action="store_true", help="Start the browser GUI immediately")
    parser.add_argument("input", nargs="?", help="Input file to convert (direct mode)")
    parser.add_argument("output", nargs="?", help="Output PDF path (direct mode)")
    parser.add_argument("--format", default="Standard Report", help="Print format name")
    args = parser.parse_args()

    # Direct mode: printforge input.html output.pdf
    if args.input and args.output:
        src = Path(args.input).expanduser().resolve()
        out = str(Path(args.output).expanduser().resolve())
        if not src.exists():
            print(f"✗ Input not found: {src}", file=sys.stderr)
            sys.exit(1)
        html = src.read_text(encoding="utf-8", errors="replace")
        doc = {"title": src.stem, "sections": [{"type": "html", "content": html}]}
        fmt = PrintFormat.REGISTRY.get(args.format, next(iter(PrintFormat.REGISTRY.values())))
        print(f"⟳ Exporting {src.name}…")
        fmt.download_pdf(doc, out)
        print(f"✓ PDF → {out}")
        return

    if args.web:
        flow_launch_web()
        return

    while True:
        clear()
        banner()
        options = [
            "Export existing file (HTML/DOCX/RTF) → PDF",
            "Create new document → PDF",
            "Manage print formats",
            "Launch Browser UI",
            "Quit",
        ]
        choice = pick_from_list(options, "Main Menu")

        if choice == 0:
            flow_export_file()
        elif choice == 1:
            flow_create_doc()
        elif choice == 2:
            flow_manage_formats()
        elif choice == 3:
            flow_launch_web()
        elif choice == 4:
            clear()
            print(f"\n  {GREEN}Goodbye!{RESET}\n")
            sys.exit(0)


if __name__ == "__main__":
    main()
