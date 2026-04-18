#!/usr/bin/env python3
"""
PrintForge Web Server
---------------------
Flask-based REST API + embedded browser UI.
Mirrors Frappe's print_format API surface without needing Frappe.
"""

import datetime
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import webbrowser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from flask import Flask, jsonify, request, send_file, send_from_directory, Response
from flask_cors import CORS
from werkzeug.utils import secure_filename

from engine import PrintFormat, PrintSettings, html_to_pdf, save_formats, load_formats

app = Flask(__name__, static_folder=str(Path(__file__).parent / "static"))
CORS(app)

PDFS_DIR = Path(__file__).parent.parent  # /Users/bluephoenix/pdfs
SUPPORTED_EXTS = {".html", ".htm", ".docx", ".rtf", ".doc", ".pages"}

DOCUMENTS_DIR = PDFS_DIR / "documents"
UPLOAD_EXTS = {".html", ".htm", ".docx", ".doc", ".rtf", ".pages", ".pdf", ".txt", ".md"}


def _make_slug(title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:50]
    return slug or "document"


def _doc_folder(slug: str) -> Path:
    return DOCUMENTS_DIR / slug


# ── Static / Index ─────────────────────────────────────────────────────────────
@app.route("/")
def index():
    return send_from_directory(str(Path(__file__).parent / "static"), "index.html")


@app.route("/static/<path:filename>")
def static_files(filename):
    return send_from_directory(str(Path(__file__).parent / "static"), filename)


# ── Print Formats API ──────────────────────────────────────────────────────────
@app.route("/api/formats", methods=["GET"])
def list_formats():
    result = []
    for name, fmt in PrintFormat.REGISTRY.items():
        result.append({
            "name": name,
            "template": fmt.template_name or "(inline)",
            "settings": fmt.settings.to_dict(),
        })
    return jsonify(result)


@app.route("/api/formats/<name>", methods=["GET"])
def get_format(name):
    fmt = PrintFormat.REGISTRY.get(name)
    if not fmt:
        return jsonify({"error": "Format not found"}), 404
    return jsonify(fmt.to_dict())


@app.route("/api/formats/<name>", methods=["PUT"])
def update_format(name):
    fmt = PrintFormat.REGISTRY.get(name)
    if not fmt:
        return jsonify({"error": "Format not found"}), 404
    data = request.get_json()
    if "settings" in data:
        fmt.settings = PrintSettings.from_dict(data["settings"])
    if "html" in data:
        fmt.html = data["html"]
    save_formats()
    return jsonify({"ok": True})


@app.route("/api/formats", methods=["POST"])
def create_format():
    data = request.get_json()
    name = data.get("name", "").strip()
    if not name:
        return jsonify({"error": "name required"}), 400
    if name in PrintFormat.REGISTRY:
        return jsonify({"error": "Format already exists"}), 409
    fmt = PrintFormat(
        name=name,
        template_name=data.get("template_name", ""),
        html=data.get("html", ""),
        settings=PrintSettings.from_dict(data.get("settings", {})),
    )
    save_formats()
    return jsonify(fmt.to_dict()), 201


# ── File listing ───────────────────────────────────────────────────────────────
@app.route("/api/files", methods=["GET"])
def list_files():
    folder = request.args.get("folder", str(PDFS_DIR))
    try:
        files = []
        base = Path(folder)

        # Files directly in the base folder (skip sub-directories we manage)
        skip_dirs = {"printforge", "documents"}
        for p in sorted(base.iterdir()):
            if p.is_file() and p.suffix.lower() in SUPPORTED_EXTS:
                files.append({
                    "name": p.name,
                    "path": str(p),
                    "size": p.stat().st_size,
                    "ext": p.suffix.lower(),
                    "doc_folder": None,
                    "doc_title": None,
                })

        # Files inside every document sub-folder (one level deep, skip doc.json)
        if base == PDFS_DIR and DOCUMENTS_DIR.exists():
            for doc_dir in sorted(DOCUMENTS_DIR.iterdir()):
                if not doc_dir.is_dir():
                    continue
                doc_title = doc_dir.name
                doc_json = doc_dir / "doc.json"
                if doc_json.exists():
                    try:
                        doc_title = json.loads(doc_json.read_text()).get("title", doc_dir.name)
                    except Exception:
                        pass
                for p in sorted(doc_dir.iterdir()):
                    if p.is_file() and p.name != "doc.json" and p.suffix.lower() in SUPPORTED_EXTS:
                        files.append({
                            "name": p.name,
                            "path": str(p),
                            "size": p.stat().st_size,
                            "ext": p.suffix.lower(),
                            "doc_folder": doc_dir.name,
                            "doc_title": doc_title,
                        })

        return jsonify(files)
    except Exception as e:
        return jsonify({"error": str(e)}), 400


# ── General file upload (saves to ~/pdfs root) ─────────────────────────────────
@app.route("/api/upload", methods=["POST"])
def upload_file():
    if "file" not in request.files:
        return jsonify({"error": "No file in request"}), 400
    f = request.files["file"]
    if not f.filename:
        return jsonify({"error": "No filename"}), 400
    filename = secure_filename(f.filename)
    if Path(filename).suffix.lower() not in (SUPPORTED_EXTS | UPLOAD_EXTS):
        return jsonify({"error": "Unsupported file type"}), 400
    save_path = PDFS_DIR / filename
    if save_path.exists():
        stem, ext, i = save_path.stem, save_path.suffix, 1
        while save_path.exists():
            save_path = PDFS_DIR / f"{stem}_{i}{ext}"
            i += 1
    f.save(str(save_path))
    return jsonify({
        "name": save_path.name,
        "path": str(save_path),
        "size": save_path.stat().st_size,
        "ext": save_path.suffix.lower(),
    }), 201


# ── File content (for "Open in editor/compose") ───────────────────────────────
@app.route("/api/file-content", methods=["GET"])
def file_content():
    path = request.args.get("path", "")
    p = Path(path)
    if not p.exists() or not p.is_file():
        return jsonify({"error": "File not found"}), 404
    ext = p.suffix.lower()
    if ext in (".html", ".htm"):
        return Response(p.read_text(encoding="utf-8", errors="replace"), mimetype="text/plain")
    # For DOCX/RTF/DOC/Pages — extract plain text via textutil (macOS) or fallback
    import subprocess
    result = subprocess.run(
        ["textutil", "-convert", "txt", "-stdout", str(p)],
        capture_output=True, text=True,
    )
    text = result.stdout if result.returncode == 0 else f"[Content of {p.name}]"
    return Response(text, mimetype="text/plain")


# ── Preview HTML (rendered) ────────────────────────────────────────────────────
@app.route("/api/preview", methods=["POST"])
def preview_html():
    """Return rendered HTML for live preview in iframe.
    Accepts either:
      {doc, format}          – render via a PrintFormat template
      {raw_html}             – return the raw HTML as-is (HTML Editor tab)
    """
    data = request.get_json()

    raw_html = data.get("raw_html")
    if raw_html is not None:
        return Response(raw_html, mimetype="text/html")

    doc = data.get("doc", {})
    format_name = data.get("format", "Standard Report")
    fmt = PrintFormat.REGISTRY.get(format_name)
    if not fmt:
        return Response("<h1>Format not found</h1>", mimetype="text/html"), 404
    try:
        html = fmt.get_html(doc)
        return Response(html, mimetype="text/html")
    except Exception as e:
        return Response(f"<h1>Error</h1><pre>{e}</pre>", mimetype="text/html"), 500


# ── Export PDF ─────────────────────────────────────────────────────────────────
@app.route("/api/export/pdf", methods=["POST"])
def export_pdf():
    """Export a doc dict (or raw HTML) to PDF and return the file for download.
    Accepts:
      {doc, format, filename}            – standard composed export
      {raw_html, format, filename}       – wrap raw HTML in a PrintFormat and export
    """
    data = request.get_json()
    format_name = data.get("format", "Standard Report")
    filename = data.get("filename", "export.pdf")

    fmt = PrintFormat.REGISTRY.get(format_name)
    if not fmt:
        return jsonify({"error": "Format not found"}), 404

    raw_html = data.get("raw_html")
    if raw_html is not None:
        doc = {
            "title": filename.replace(".pdf", "").replace("_", " "),
            "sections": [{"type": "html", "content": raw_html}],
        }
    else:
        doc = data.get("doc", {})

    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as f:
        tmp_pdf = f.name

    try:
        fmt.download_pdf(doc, tmp_pdf)
        return send_file(
            tmp_pdf,
            as_attachment=True,
            download_name=filename,
            mimetype="application/pdf",
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/export/file", methods=["POST"])
def export_file():
    """Convert an uploaded / referenced HTML file + format → PDF download."""
    data = request.get_json()
    file_path = data.get("file_path", "")
    format_name = data.get("format", "Standard Report")
    fmt = PrintFormat.REGISTRY.get(format_name)
    if not fmt:
        return jsonify({"error": "Format not found"}), 404

    p = Path(file_path)
    if not p.exists():
        return jsonify({"error": f"File not found: {file_path}"}), 404

    if p.suffix.lower() in (".html", ".htm"):
        html_content = p.read_text(encoding="utf-8", errors="replace")
        doc = {
            "title": p.stem.replace("_", " ").title(),
            "sections": [{"type": "html", "content": html_content}],
        }
    else:
        import subprocess
        result = subprocess.run(
            ["textutil", "-convert", "txt", "-stdout", str(p)],
            capture_output=True, text=True
        )
        text = result.stdout if result.returncode == 0 else f"[Content of {p.name}]"
        doc = {
            "title": p.stem.replace("_", " ").title(),
            "sections": [{"type": "text", "content": text}],
        }

    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as f:
        tmp_pdf = f.name

    try:
        fmt.download_pdf(doc, tmp_pdf)
        return send_file(
            tmp_pdf,
            as_attachment=True,
            download_name=p.stem + ".pdf",
            mimetype="application/pdf",
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ── Documents API ─────────────────────────────────────────────────────────────
@app.route("/api/documents", methods=["GET"])
def list_documents():
    DOCUMENTS_DIR.mkdir(parents=True, exist_ok=True)
    docs = []
    for folder in sorted(DOCUMENTS_DIR.iterdir()):
        if not folder.is_dir():
            continue
        doc_file = folder / "doc.json"
        if not doc_file.exists():
            continue
        data = json.loads(doc_file.read_text())
        file_count = sum(1 for f in folder.iterdir() if f.is_file() and f.name != "doc.json")
        data["file_count"] = file_count
        docs.append(data)
    return jsonify(docs)


@app.route("/api/documents", methods=["POST"])
def create_document():
    data = request.get_json()
    title = (data.get("title") or "Untitled").strip()
    base_slug = _make_slug(title)
    slug = base_slug
    if (_doc_folder(slug) / "doc.json").exists():
        slug = f"{base_slug}-{datetime.datetime.now().strftime('%Y%m%d%H%M%S')}"
    folder = _doc_folder(slug)
    folder.mkdir(parents=True, exist_ok=True)
    now = datetime.datetime.now().isoformat()
    doc_data = {
        "slug": slug,
        "title": title,
        "subtitle": data.get("subtitle", ""),
        "author": data.get("author", ""),
        "date": data.get("date", ""),
        "letter_head": data.get("letter_head", ""),
        "format": data.get("format", "Standard Report"),
        "sections": data.get("sections", []),
        "created_at": now,
        "updated_at": now,
    }
    (folder / "doc.json").write_text(json.dumps(doc_data, indent=2))
    return jsonify(doc_data), 201


@app.route("/api/documents/<slug>", methods=["GET"])
def get_document(slug):
    doc_file = _doc_folder(slug) / "doc.json"
    if not doc_file.exists():
        return jsonify({"error": "Document not found"}), 404
    return jsonify(json.loads(doc_file.read_text()))


@app.route("/api/documents/<slug>", methods=["PUT"])
def update_document(slug):
    doc_file = _doc_folder(slug) / "doc.json"
    if not doc_file.exists():
        return jsonify({"error": "Document not found"}), 404
    existing = json.loads(doc_file.read_text())
    data = request.get_json()
    for k in ("title", "subtitle", "author", "date", "letter_head", "format", "sections"):
        if k in data:
            existing[k] = data[k]
    existing["updated_at"] = datetime.datetime.now().isoformat()
    doc_file.write_text(json.dumps(existing, indent=2))
    return jsonify(existing)


@app.route("/api/documents/<slug>", methods=["DELETE"])
def delete_document(slug):
    folder = _doc_folder(slug)
    if not folder.exists():
        return jsonify({"error": "Document not found"}), 404
    shutil.rmtree(folder)
    return jsonify({"ok": True})


@app.route("/api/documents/<slug>/files", methods=["GET"])
def list_document_files(slug):
    folder = _doc_folder(slug)
    if not folder.exists():
        return jsonify({"error": "Document not found"}), 404
    files = []
    for p in sorted(folder.iterdir()):
        if p.is_file() and p.name != "doc.json":
            files.append({"name": p.name, "size": p.stat().st_size, "ext": p.suffix.lower()})
    return jsonify(files)


@app.route("/api/documents/<slug>/files", methods=["POST"])
def upload_document_file(slug):
    folder = _doc_folder(slug)
    if not folder.exists():
        return jsonify({"error": "Document not found"}), 404
    if "file" not in request.files:
        return jsonify({"error": "No file in request"}), 400
    f = request.files["file"]
    if not f.filename:
        return jsonify({"error": "No file selected"}), 400
    filename = secure_filename(f.filename)
    if Path(filename).suffix.lower() not in UPLOAD_EXTS:
        return jsonify({"error": "Unsupported file type"}), 400
    save_path = folder / filename
    if save_path.exists():
        stem, ext, i = save_path.stem, save_path.suffix, 1
        while save_path.exists():
            save_path = folder / f"{stem}_{i}{ext}"
            i += 1
    f.save(str(save_path))
    return jsonify({"name": save_path.name, "size": save_path.stat().st_size, "ext": save_path.suffix.lower()}), 201


@app.route("/api/documents/<slug>/files/<filename>", methods=["GET"])
def download_document_file(slug, filename):
    folder = _doc_folder(slug)
    safe = secure_filename(filename)
    p = folder / safe
    if not p.exists():
        return jsonify({"error": "File not found"}), 404
    return send_file(str(p), as_attachment=True, download_name=safe)


@app.route("/api/documents/<slug>/files/<filename>", methods=["DELETE"])
def delete_document_file(slug, filename):
    folder = _doc_folder(slug)
    p = folder / secure_filename(filename)
    if not p.exists():
        return jsonify({"error": "File not found"}), 404
    p.unlink()
    return jsonify({"ok": True})


@app.route("/api/documents/<slug>/export", methods=["POST"])
def export_document_pdf(slug):
    doc_file = _doc_folder(slug) / "doc.json"
    if not doc_file.exists():
        return jsonify({"error": "Document not found"}), 404
    doc_data = json.loads(doc_file.read_text())
    body = request.get_json(silent=True) or {}
    format_name = body.get("format") or doc_data.get("format", "Standard Report")
    fmt = PrintFormat.REGISTRY.get(format_name)
    if not fmt:
        return jsonify({"error": "Format not found"}), 404
    meta = {}
    if doc_data.get("author"):
        meta["Author"] = doc_data["author"]
    if doc_data.get("date"):
        meta["Date"] = doc_data["date"]
    doc = {
        "title": doc_data.get("title", ""),
        "subtitle": doc_data.get("subtitle", ""),
        "letter_head": doc_data.get("letter_head", ""),
        "meta": meta,
        "sections": doc_data.get("sections", []),
    }
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as f:
        tmp_pdf = f.name
    try:
        fmt.download_pdf(doc, tmp_pdf)
        return send_file(tmp_pdf, as_attachment=True, download_name=slug + ".pdf", mimetype="application/pdf")
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ── Frappe-compatible PDF endpoint ────────────────────────────────────────────
@app.route("/api/method/frappe.utils.print_format.download_pdf", methods=["GET", "POST"])
def frappe_download_pdf():
    """
    Drop-in replacement for Frappe's download_pdf URL.

    Accepts the same query-string parameters Frappe uses:
      doctype, name, format, no_letterhead, letterhead, settings, _lang, pdf_generator

    'name' is mapped to a PrintForge document slug (exact match first, then
    a slug-normalised lookup).  If no saved document is found the endpoint
    still renders a minimal placeholder so callers always get a PDF back.

    Example:
      GET /api/method/frappe.utils.print_format.download_pdf
          ?doctype=Employee&name=25158&format=Target+Letter&settings={}
    """
    params = request.args if request.method == "GET" else request.form

    name        = params.get("name", "")
    format_name = params.get("format", "Standard Report")
    doctype     = params.get("doctype", "Document")
    settings_raw = params.get("settings", "{}")

    # Parse optional settings override ({"page_size":"Letter"} etc.)
    try:
        settings_override = json.loads(settings_raw) if settings_raw.strip() not in ("", "{}") else {}
    except Exception:
        settings_override = {}

    # Locate the print format (exact name, then first available)
    fmt = PrintFormat.REGISTRY.get(format_name)
    if not fmt and PrintFormat.REGISTRY:
        fmt = next(iter(PrintFormat.REGISTRY.values()))
    if not fmt:
        return jsonify({"error": "No print format available"}), 404

    # Apply settings overrides on a shallow copy so the registry entry is unchanged
    if settings_override:
        import copy
        fmt_copy     = copy.copy(fmt)
        merged       = fmt.settings.to_dict()
        merged.update({k: v for k, v in settings_override.items() if hasattr(fmt.settings, k)})
        fmt_copy.settings = PrintSettings.from_dict(merged)
        fmt = fmt_copy

    # Try to load a saved PrintForge document that matches 'name'
    doc_data = None
    for candidate in (name, _make_slug(name)):
        candidate_file = _doc_folder(candidate) / "doc.json"
        if candidate_file.exists():
            doc_data = json.loads(candidate_file.read_text())
            break

    if doc_data:
        meta = {}
        if doc_data.get("author"): meta["Author"] = doc_data["author"]
        if doc_data.get("date"):   meta["Date"]   = doc_data["date"]
        doc = {
            "title":      doc_data.get("title", name),
            "subtitle":   doc_data.get("subtitle", ""),
            "letter_head": doc_data.get("letter_head", ""),
            "meta":       meta,
            "sections":   doc_data.get("sections", []),
        }
    else:
        # Minimal placeholder when no saved document exists for this name
        doc = {
            "title": f"{doctype}: {name}",
            "meta":  {"Name": name, "Type": doctype},
            "sections": [{"type": "text", "content": f"Document '{name}' of type '{doctype}'."}],
        }

    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as f:
        tmp_pdf = f.name
    try:
        fmt.download_pdf(doc, tmp_pdf)
        dl_name = (name or "document") + ".pdf"
        return send_file(tmp_pdf, as_attachment=True, download_name=dl_name, mimetype="application/pdf")
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ── Health ──────────────────────────────────────────────────────────────────────
@app.route("/api/health")
def health():
    return jsonify({"status": "ok", "formats": len(PrintFormat.REGISTRY)})


# ── Main ────────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    PORT = int(os.environ.get("PRINTFORGE_PORT", 5678))
    print(f"\n  ✦ PrintForge Web UI → http://localhost:{PORT}")
    print(f"  Press Ctrl+C to stop.\n")

    def open_browser():
        import time
        time.sleep(1.2)
        webbrowser.open(f"http://localhost:{PORT}")

    threading.Thread(target=open_browser, daemon=True).start()
    app.run(host="0.0.0.0", port=PORT, debug=False)
