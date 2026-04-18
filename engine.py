"""
PrintForge Engine
-----------------
Standalone PDF generation engine inspired by Frappe's print_format system.
Uses Chrome headless (like frappe's chrome_pdf_generator.py) + Jinja2 templates.
"""

import json
import os
import platform
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from dataclasses import dataclass, field
from typing import Optional
import jinja2

# One Chrome process at a time — prevents race conditions on concurrent export requests
_chrome_lock = threading.Lock()


# ──────────────────────────────────────────────
# Print Format Settings  (mirrors Frappe schema)
# ──────────────────────────────────────────────
@dataclass
class PrintSettings:
    font: str = "Inter"
    font_size: int = 13
    margin_top: float = 15
    margin_bottom: float = 15
    margin_left: float = 15
    margin_right: float = 15
    page_number: str = "Bottom Center"   # Hide | Top/Bottom Left/Center/Right
    show_section_headings: bool = True
    align_labels_right: bool = False
    line_breaks: bool = True
    absolute_value: bool = False
    letter_head: str = ""
    custom_css: str = ""
    page_size: str = "A4"                # A4 | Letter | Legal
    orientation: str = "portrait"        # portrait | landscape

    def to_dict(self):
        return self.__dict__.copy()

    @staticmethod
    def from_dict(d: dict) -> "PrintSettings":
        s = PrintSettings()
        for k, v in d.items():
            if hasattr(s, k):
                setattr(s, k, v)
        return s


# ──────────────────────────────────────────────
# Jinja2 template environment
# ──────────────────────────────────────────────
TEMPLATES_DIR = Path(__file__).parent / "templates"

_jinja_env = jinja2.Environment(
    loader=jinja2.FileSystemLoader(str(TEMPLATES_DIR)),
    autoescape=jinja2.select_autoescape(["html", "xml"]),
)


def _build_dynamic_css(s: "PrintSettings") -> str:
    """
    Build all runtime CSS overrides for a PrintSettings instance.

    This includes:
      • CSS custom-property overrides on :root  (font, size, label-align)
      • The @page rule for page numbers / page size / orientation

    By generating this as a Python string (not Jinja expressions), we can
    store it in an HTML <meta content="…"> attribute and inject it via a
    plain JS snippet — keeping every <style> and <script> block in the
    template free of Jinja, which eliminates IDE lint errors.
    """
    font = s.font or "Inter"
    label_align = "right" if s.align_labels_right else "left"

    css_parts = [
        ":root {",
        f"  --font-family: '{font}', system-ui, sans-serif;",
        f"  --font-size: {s.font_size}pt;",
        f"  --label-align: {label_align};",
        "}",
    ]

    if s.page_number and s.page_number != "Hide":
        parts = s.page_number.split()
        position  = parts[0].lower()
        alignment = parts[1].lower() if len(parts) > 1 else "center"
        margin_rule = f"@{position}-{alignment}"

        css_parts += [
            "@page {",
            f"  size: {s.page_size} {s.orientation};",
            f"  {margin_rule} {{",
            f'    content: "Page " counter(page) " of " counter(pages);',
            "    font-size: 8pt;",
            "    color: #888;",
            f"    font-family: '{font}', system-ui, sans-serif;",
            "  }",
            "}",
        ]

    return "\n".join(css_parts)


def render_html(template_name: str, context: dict) -> str:
    """Render a Jinja2 template with given context."""
    tmpl = _jinja_env.get_template(template_name)
    return tmpl.render(**context)


def render_html_string(html_source: str, context: dict) -> str:
    """Render an arbitrary Jinja2 HTML string."""
    tmpl = _jinja_env.from_string(html_source)
    return tmpl.render(**context)


# ──────────────────────────────────────────────
# Chrome headless PDF generator
# (mirrors frappe/utils/pdf_generator/chrome_pdf_generator.py)
# ──────────────────────────────────────────────
def _find_chrome() -> str:
    candidates = {
        "darwin": [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ],
        "linux": ["google-chrome", "chromium-browser", "chromium"],
        "windows": [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ],
    }
    system = platform.system().lower()
    for path in candidates.get(system, []):
        if Path(path).exists():
            return path
        try:
            result = subprocess.run(["which", path], capture_output=True, text=True)
            if result.returncode == 0:
                return result.stdout.strip()
        except Exception:
            pass
    raise RuntimeError(
        "Chrome/Chromium not found. Install Google Chrome or set CHROME_BIN env var."
    )


CHROME_BIN = os.environ.get("CHROME_BIN") or _find_chrome()


def html_to_pdf(
    html: str,
    output_path: str,
    settings: Optional[PrintSettings] = None,
) -> str:
    """
    Convert HTML string to PDF using Chrome headless.
    Returns the output_path on success.
    """
    if settings is None:
        settings = PrintSettings()

    # Write HTML to a temp file
    with tempfile.NamedTemporaryFile(
        suffix=".html", delete=False, mode="w", encoding="utf-8"
    ) as f:
        f.write(html)
        tmp_html = f.name

    try:
        # Page size in inches  (Chrome uses inches for --paper-width/height)
        page_size_map = {
            "a4":     (8.27, 11.69),
            "letter": (8.5,  11.0),
            "legal":  (8.5,  14.0),
        }
        pw, ph = page_size_map.get(settings.page_size.lower(), (8.27, 11.69))
        if settings.orientation == "landscape":
            pw, ph = ph, pw

        # Margins: Chrome uses inches internally; we convert mm → in
        def mm_to_in(mm): return round(mm / 25.4, 4)

        cmd = [
            CHROME_BIN,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--no-first-run",
            "--disable-extensions",
            "--print-to-pdf-no-header",
            f"--paper-width={pw}",
            f"--paper-height={ph}",
            f"--margin-top={mm_to_in(settings.margin_top)}",
            f"--margin-bottom={mm_to_in(settings.margin_bottom)}",
            f"--margin-left={mm_to_in(settings.margin_left)}",
            f"--margin-right={mm_to_in(settings.margin_right)}",
            f"--print-to-pdf={output_path}",
            f"file://{tmp_html}",
        ]

        with _chrome_lock:
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=90)

        if result.returncode != 0:
            raise RuntimeError(f"Chrome failed (exit {result.returncode}):\n{result.stderr[-800:]}")

        if not Path(output_path).exists():
            raise RuntimeError("Chrome ran but no PDF was created.")

        return output_path
    finally:
        try:
            os.unlink(tmp_html)
        except Exception:
            pass


# ──────────────────────────────────────────────
# PrintFormat  – Frappe-style wrapper
# ──────────────────────────────────────────────
class PrintFormat:
    """
    Represents a named print format (like Frappe's Print Format doctype).
    Has a Jinja2 HTML template and PrintSettings.
    """

    REGISTRY: dict[str, "PrintFormat"] = {}

    def __init__(
        self,
        name: str,
        template_name: str = "",
        html: str = "",
        settings: Optional[PrintSettings] = None,
    ):
        self.name = name
        self.template_name = template_name  # file under templates/
        self.html = html                    # inline HTML/Jinja2 string
        self.settings = settings or PrintSettings()
        PrintFormat.REGISTRY[name] = self

    def get_html(self, doc: dict) -> str:
        """Renders this format with the given document dict."""
        s = self.settings
        font = s.font or "Inter"
        sections = doc.get("sections", [])
        context = {
            "doc": doc,
            "settings": s.to_dict(),
            # All runtime CSS (root vars + @page) pre-built in Python.
            "dynamic_css": _build_dynamic_css(s),
            # Flags consumed by child templates for conditional includes
            "has_diagram": any(sec.get("type") == "diagram" for sec in sections),
            "has_image":   any(sec.get("type") == "image"   for sec in sections),
        }
        if self.template_name:
            return render_html(self.template_name, context)
        if self.html:
            return render_html_string(self.html, context)
        raise ValueError(f"PrintFormat '{self.name}' has no template or html.")

    def download_pdf(self, doc: dict, output_path: str) -> str:
        """Renders + exports PDF. Returns output path."""
        rendered = self.get_html(doc)
        return html_to_pdf(rendered, output_path, self.settings)

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "template_name": self.template_name,
            "html": self.html,
            "settings": self.settings.to_dict(),
        }

    @staticmethod
    def from_dict(d: dict) -> "PrintFormat":
        return PrintFormat(
            name=d["name"],
            template_name=d.get("template_name", ""),
            html=d.get("html", ""),
            settings=PrintSettings.from_dict(d.get("settings", {})),
        )

    @staticmethod
    def list_all() -> list[str]:
        return list(PrintFormat.REGISTRY.keys())


# ──────────────────────────────────────────────
# Persistence – save/load formats as JSON
# ──────────────────────────────────────────────
FORMATS_FILE = Path(__file__).parent / "data" / "print_formats.json"


def save_formats():
    FORMATS_FILE.parent.mkdir(parents=True, exist_ok=True)
    data = [pf.to_dict() for pf in PrintFormat.REGISTRY.values()]
    FORMATS_FILE.write_text(json.dumps(data, indent=2))


def load_formats():
    if FORMATS_FILE.exists():
        data = json.loads(FORMATS_FILE.read_text())
        for d in data:
            PrintFormat.from_dict(d)


# ──────────────────────────────────────────────
# Bootstrap built-in formats (like Frappe standard formats)
# ──────────────────────────────────────────────
def _bootstrap_default_formats():
    """Register built-in formats if none exist."""
    if PrintFormat.REGISTRY:
        return

    # Standard report template
    PrintFormat(
        name="Standard Report",
        template_name="standard_report.html",
        settings=PrintSettings(
            font="Inter",
            font_size=13,
            show_section_headings=True,
            page_number="Bottom Center",
        ),
    )

    # Minimal clean template
    PrintFormat(
        name="Minimal Clean",
        template_name="minimal.html",
        settings=PrintSettings(
            font="Georgia",
            font_size=12,
            margin_top=20,
            margin_bottom=20,
            margin_left=25,
            margin_right=25,
            page_number="Hide",
            show_section_headings=False,
        ),
    )

    # Academic style
    PrintFormat(
        name="Academic Paper",
        template_name="academic.html",
        settings=PrintSettings(
            font="Times New Roman",
            font_size=12,
            margin_top=25,
            margin_bottom=25,
            margin_left=30,
            margin_right=25,
            page_number="Bottom Center",
            show_section_headings=True,
            line_breaks=True,
        ),
    )

    save_formats()


# Initialise on import
load_formats()
_bootstrap_default_formats()
