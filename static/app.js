/* ═══════════════════════════════════════
   PrintForge — Browser UI JavaScript
   ═══════════════════════════════════════ */

"use strict";

// ── State ──────────────────────────────────────────────────────────────────────
const state = {
  formats: [],
  files: [],
  selectedFile: null,
  selectedFormat: "Standard Report",
  sections: [],
  currentTab: "files",
  editingFormat: null,
};

// ── API helpers ────────────────────────────────────────────────────────────────
async function api(url, opts = {}) {
  try {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...opts,
    });
    if (opts.raw) return res;
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || res.statusText);
    }
    return await res.json();
  } catch (e) {
    throw e;
  }
}

// ── Toast ──────────────────────────────────────────────────────────────────────
let _toastTimer;
function toast(msg, type = "info") {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = `toast ${type} show`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove("show"), 3500);
}

// ── Status ─────────────────────────────────────────────────────────────────────
function setStatus(text, type = "ok") {
  document.getElementById("statusText").textContent = text;
  const dot = document.getElementById("statusDot");
  dot.className = "status-dot" + (type !== "ok" ? ` ${type}` : "");
}

// ══════════════════════════════════════════════════════════════════════════════
// FORMATS
// ══════════════════════════════════════════════════════════════════════════════
async function loadFormats() {
  try {
    state.formats = await api("/api/formats");
    renderFormatSelect();
    renderFormatsGrid();
  } catch (e) {
    toast("Could not load formats: " + e.message, "error");
  }
}

function renderFormatSelect() {
  const sel = document.getElementById("activeFormat");
  sel.innerHTML = state.formats
    .map((f) => `<option${f.name === state.selectedFormat ? " selected" : ""}>${f.name}</option>`)
    .join("");
}

function renderFormatsGrid() {
  const grid = document.getElementById("formatsGrid");
  if (!state.formats.length) {
    grid.innerHTML = `<div class="empty-state"><p>No formats found.</p></div>`;
    return;
  }
  grid.innerHTML = state.formats
    .map((f) => {
      const s = f.settings || {};
      return `
      <div class="format-card">
        <div class="format-card__name">${esc(f.name)}</div>
        <div class="format-card__template">${esc(f.template || "(inline)")}</div>
        <div class="format-card__pills">
          <span class="pill">${esc(s.font || "Inter")}</span>
          <span class="pill">${s.font_size || 13}pt</span>
          <span class="pill">${esc(s.page_size || "A4")}</span>
          <span class="pill">${esc(s.orientation || "portrait")}</span>
          <span class="pill">pg# ${esc(s.page_number || "Hide")}</span>
        </div>
        <div class="format-card__actions">
          <button class="btn btn--ghost btn--sm" onclick="openFormatModal('${esc(f.name)}')">⚙ Edit</button>
          <button class="btn btn--ghost btn--sm" onclick="previewFormat('${esc(f.name)}')">👁 Preview</button>
        </div>
      </div>`;
    })
    .join("");
}

// ── Format Edit Modal ──────────────────────────────────────────────────────────
function openFormatModal(name) {
  const fmt = state.formats.find((f) => f.name === name);
  if (!fmt) return;
  state.editingFormat = fmt;
  document.getElementById("formatModalTitle").textContent = `Edit: ${name}`;
  const s = fmt.settings || {};

  document.getElementById("formatModalBody").innerHTML = `
    <div class="form-group">
      <label class="form-label">Font Family</label>
      <input id="fmtFont" class="input" value="${esc(s.font || "Inter")}" placeholder="Inter, Georgia, Times…" />
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Font Size (pt)</label>
        <input id="fmtFontSize" class="input" type="number" value="${s.font_size || 13}" />
      </div>
      <div class="form-group">
        <label class="form-label">Page Size</label>
        <select id="fmtPageSize" class="select">
          ${["A4","Letter","Legal"].map(o=>`<option${o===s.page_size?" selected":""}>${o}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Orientation</label>
        <select id="fmtOrientation" class="select">
          <option${s.orientation==="portrait"?" selected":""}>portrait</option>
          <option${s.orientation==="landscape"?" selected":""}>landscape</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Page Numbers</label>
        <select id="fmtPageNumber" class="select">
          ${["Hide","Top Left","Top Center","Top Right","Bottom Left","Bottom Center","Bottom Right"]
            .map(o=>`<option${o===s.page_number?" selected":""}>${o}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Margin Top (mm)</label>
        <input id="fmtMarginTop" class="input" type="number" value="${s.margin_top || 15}" />
      </div>
      <div class="form-group">
        <label class="form-label">Margin Bottom (mm)</label>
        <input id="fmtMarginBottom" class="input" type="number" value="${s.margin_bottom || 15}" />
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Margin Left (mm)</label>
        <input id="fmtMarginLeft" class="input" type="number" value="${s.margin_left || 15}" />
      </div>
      <div class="form-group">
        <label class="form-label">Margin Right (mm)</label>
        <input id="fmtMarginRight" class="input" type="number" value="${s.margin_right || 15}" />
      </div>
    </div>
    <div class="form-group">
      <label class="form-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
        <input type="checkbox" id="fmtSectionHeadings" ${s.show_section_headings ? "checked":""} />
        Show Section Headings
      </label>
    </div>
    <div class="form-group">
      <label class="form-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
        <input type="checkbox" id="fmtLineBreaks" ${s.line_breaks ? "checked":""} />
        Show Line Breaks between Sections
      </label>
    </div>
    <div class="form-group">
      <label class="form-label">Custom CSS</label>
      <textarea id="fmtCustomCSS" class="input" style="height:80px;font-family:var(--font-mono);font-size:12px;" placeholder="/* Custom CSS for this format */">${esc(s.custom_css || "")}</textarea>
    </div>
  `;
  openModal("formatModal");
}

async function saveFormatModal() {
  if (!state.editingFormat) return;
  const settings = {
    font: document.getElementById("fmtFont").value,
    font_size: parseInt(document.getElementById("fmtFontSize").value),
    page_size: document.getElementById("fmtPageSize").value,
    orientation: document.getElementById("fmtOrientation").value,
    page_number: document.getElementById("fmtPageNumber").value,
    margin_top: parseFloat(document.getElementById("fmtMarginTop").value),
    margin_bottom: parseFloat(document.getElementById("fmtMarginBottom").value),
    margin_left: parseFloat(document.getElementById("fmtMarginLeft").value),
    margin_right: parseFloat(document.getElementById("fmtMarginRight").value),
    show_section_headings: document.getElementById("fmtSectionHeadings").checked,
    line_breaks: document.getElementById("fmtLineBreaks").checked,
    custom_css: document.getElementById("fmtCustomCSS").value,
  };
  setStatus("Saving…", "busy");
  try {
    await api(`/api/formats/${encodeURIComponent(state.editingFormat.name)}`, {
      method: "PUT",
      body: JSON.stringify({ settings }),
    });
    await loadFormats();
    closeModal("formatModal");
    toast("Format saved!", "success");
    setStatus("Ready");
  } catch (e) {
    toast("Save failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// CREATE FORMAT
// ══════════════════════════════════════════════════════════════════════════════
async function createFormat() {
  const name = document.getElementById("newFmtName").value.trim();
  if (!name) { toast("Format name is required", "error"); return; }

  const payload = {
    name,
    template_name: document.getElementById("newFmtTemplate").value,
    settings: {
      font: document.getElementById("newFmtFont").value,
      font_size: parseInt(document.getElementById("newFmtFontSize").value) || 13,
      page_size: document.getElementById("newFmtPageSize").value,
      orientation: document.getElementById("newFmtOrientation").value,
      page_number: document.getElementById("newFmtPageNumber").value,
      margin_top: 15, margin_bottom: 15, margin_left: 15, margin_right: 15,
      show_section_headings: true, line_breaks: true,
    },
  };

  setStatus("Creating…", "busy");
  try {
    await api("/api/formats", { method: "POST", body: JSON.stringify(payload) });
    await loadFormats();
    closeModal("createFormatModal");
    document.getElementById("newFmtName").value = "";
    toast(`Format "${name}" created!`, "success");
    setStatus("Ready");
    switchTab("formats");
  } catch (e) {
    toast("Create failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// FILES
// ══════════════════════════════════════════════════════════════════════════════
async function loadFiles() {
  document.getElementById("fileGrid").innerHTML =
    `<div class="loading-state"><div class="spinner"></div><span>Scanning…</span></div>`;
  try {
    state.files = await api("/api/files");
    renderFileGrid(state.files);
  } catch (e) {
    toast("Could not load files: " + e.message, "error");
    document.getElementById("fileGrid").innerHTML =
      `<div class="empty-state"><p>Error loading files.</p></div>`;
  }
}

const EXT_ICONS = { ".html": "🌐", ".htm": "🌐", ".docx": "📄", ".doc": "📄", ".rtf": "📝", ".pages": "📃" };
const EXT_CLASS = { ".html": "html", ".htm": "html", ".docx": "docx", ".doc": "docx", ".rtf": "rtf", ".pages": "rtf" };

function renderFileGrid(files) {
  const grid = document.getElementById("fileGrid");
  if (!files.length) {
    grid.innerHTML = `<div class="empty-state">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:.3;margin-bottom:12px;">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
      </svg>
      <p>No supported files found.<br>Upload a file above, or place HTML/DOCX/RTF files in ~/pdfs</p>
    </div>`;
    return;
  }
  grid.innerHTML = files
    .map((f) => {
      const icon = EXT_ICONS[f.ext] || "📄";
      const cls = EXT_CLASS[f.ext] || "docx";
      const size = f.size < 1024 ? f.size + " B" : (f.size / 1024).toFixed(1) + " KB";
      const sel = state.selectedFile?.path === f.path ? " selected" : "";
      const folderBadge = f.doc_title
        ? `<span class="file-folder-badge" title="From document: ${esc(f.doc_title)}">&#128193; ${esc(f.doc_title)}</span>`
        : "";
      return `
      <div class="file-card${sel}" data-path="${esc(f.path)}" onclick="selectFile(this, ${JSON.stringify(f)})">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="file-card__icon file-card__icon--${cls}">${icon}</div>
          <div style="flex:1;min-width:0;">
            <div class="file-card__name">${esc(f.name)}</div>
            <div class="file-card__meta">${size}${folderBadge ? " &bull; " + folderBadge : ""}</div>
          </div>
        </div>
        <div class="file-card__actions">
          <button class="btn btn--ghost btn--sm" onclick="event.stopPropagation(); openFileInCompose('${esc(f.path)}','${esc(f.name)}')">&#9998; Compose</button>
          <button class="btn btn--ghost btn--sm" onclick="event.stopPropagation(); openFileInHtmlEditor('${esc(f.path)}')">&#60;/&#62; HTML</button>
          <button class="btn btn--ghost btn--sm" onclick="event.stopPropagation(); previewFile('${esc(f.path)}')">&#128065; Preview</button>
          <button class="btn btn--primary btn--sm" onclick="event.stopPropagation(); exportFile('${esc(f.path)}')">&#8681; PDF</button>
        </div>
      </div>`;
    })
    .join("");
}

async function openFileInHtmlEditor(path) {
  setStatus("Loading…", "busy");
  try {
    const res = await fetch(`/api/file-content?path=${encodeURIComponent(path)}`);
    if (!res.ok) throw new Error(await res.text());
    const text = await res.text();
    document.getElementById("htmlEditorInput").value = text;
    switchTab("html");
    refreshHtmlPreview();
    toast("Opened in HTML Editor", "success");
    setStatus("Ready");
  } catch (e) {
    toast("Failed to open: " + e.message, "error");
    setStatus("Error", "error");
  }
}

async function openFileInCompose(path, name) {
  setStatus("Loading…", "busy");
  try {
    const res = await fetch(`/api/file-content?path=${encodeURIComponent(path)}`);
    if (!res.ok) throw new Error(await res.text());
    const text = await res.text();

    // Reset compose to a fresh state
    const title = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
    document.getElementById("docTitle").value = title;
    document.getElementById("docSubtitle").value = "";
    document.getElementById("docAuthor").value = "";
    document.getElementById("docDate").value = "";
    document.getElementById("docLetterHead").value = "";
    document.getElementById("sectionsList").innerHTML = "";
    sectionCounter = 0;
    state.activeDocSlug = null;
    _updateSaveDocBar();

    // HTML files → html section so markup renders; others → text section
    const ext = path.split(".").pop().toLowerCase();
    const secType = ["html", "htm"].includes(ext) ? "html" : "text";
    addSection(secType);
    const card = document.getElementById(`sec_${sectionCounter}`);
    const ta = card.querySelector(secType === "html" ? ".sec-html-source" : ".sec-content");
    if (ta) ta.value = text;

    switchTab("compose");
    refreshComposePreview();
    toast(`Opened in Compose: ${title}`, "success");
    setStatus("Ready");
  } catch (e) {
    toast("Failed to open: " + e.message, "error");
    setStatus("Error", "error");
  }
}

async function uploadToFiles(input) {
  const file = input.files?.[0];
  if (!file) return;
  const fd = new FormData();
  fd.append("file", file);
  setStatus("Uploading…", "busy");
  toast("Uploading " + file.name + "…", "info");
  try {
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    if (!res.ok) throw new Error((await res.json()).error || res.statusText);
    input.value = "";
    await loadFiles();
    toast("✓ " + file.name + " uploaded", "success");
    setStatus("Ready");
  } catch (e) {
    toast("Upload failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

function selectFile(el, file) {
  document.querySelectorAll(".file-card").forEach((c) => c.classList.remove("selected"));
  el.classList.add("selected");
  state.selectedFile = file;
}

async function previewFile(path) {
  const fmt = state.selectedFormat;
  setStatus("Rendering preview…", "busy");
  openModal("previewModal");
  try {
    const res = await fetch("/api/export/file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: path, format: fmt }),
    });
    if (!res.ok) throw new Error(await res.text());
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    document.getElementById("modalFrame").src = url;
    document.getElementById("modalExportBtn").onclick = () => {
      const a = document.createElement("a");
      a.href = url; a.download = path.split("/").pop().replace(/\.[^.]+$/, "") + ".pdf";
      a.click();
    };
    setStatus("Ready");
  } catch (e) {
    toast("Preview failed: " + e.message, "error");
    setStatus("Error", "error");
    closeModal("previewModal");
  }
}

async function exportFile(path) {
  const fmt = state.selectedFormat;
  setStatus("Exporting PDF…", "busy");
  toast("Generating PDF…", "info");
  try {
    const res = await fetch("/api/export/file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: path, format: fmt }),
    });
    if (!res.ok) throw new Error(await res.json().then(d=>d.error).catch(()=>res.statusText));
    const blob = await res.blob();
    const name = path.split("/").pop().replace(/\.[^.]+$/, "") + ".pdf";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = name;
    a.click(); URL.revokeObjectURL(url);
    toast(`✓ ${name} exported!`, "success");
    setStatus("Ready");
  } catch (e) {
    toast("Export failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// COMPOSE
// ══════════════════════════════════════════════════════════════════════════════
let sectionCounter = 0;

// Build the inline CSS string from a section's style controls
function readSectionStyle(card) {
  const parts = [];
  const get = (sel) => card.querySelector(sel);
  const fs = get(".style-fontsize")?.value;
  const color = get(".style-color")?.value;
  const bg = get(".style-bg")?.value;
  const bold = get(".style-bold")?.checked;
  const italic = get(".style-italic")?.checked;
  const align = card.querySelector(".align-btn.active")?.dataset.align;

  if (fs && fs !== "inherit") parts.push(`font-size:${fs}`);
  if (color && color !== "#000000") parts.push(`color:${color}`);
  if (bg && bg !== "#ffffff") parts.push(`background:${bg}; padding:6px; border-radius:4px`);
  if (bold) parts.push("font-weight:bold");
  if (italic) parts.push("font-style:italic");
  if (align) parts.push(`text-align:${align}`);
  return parts.join(";");
}

function stylePanel(id) {
  return `
    <div class="section-style-panel" id="style-${id}">
      <div class="style-control">
        <label>Size</label>
        <select class="select select--sm style-fontsize" onchange="refreshComposePreview()">
          <option value="inherit">inherit</option>
          <option value="9pt">9pt</option>
          <option value="10pt">10pt</option>
          <option value="11pt">11pt</option>
          <option value="12pt">12pt</option>
          <option value="13pt">13pt</option>
          <option value="14pt">14pt</option>
          <option value="16pt">16pt</option>
          <option value="18pt">18pt</option>
          <option value="24pt">24pt</option>
        </select>
      </div>
      <div class="style-control">
        <label>Color</label>
        <input type="color" class="style-color" value="#000000" onchange="refreshComposePreview()" />
      </div>
      <div class="style-control">
        <label>BG</label>
        <input type="color" class="style-bg" value="#ffffff" onchange="refreshComposePreview()" />
      </div>
      <div class="style-control">
        <div class="align-btns">
          <button class="align-btn" data-align="left"    onclick="setAlign(this)" title="Left">≡</button>
          <button class="align-btn" data-align="center"  onclick="setAlign(this)" title="Center">☰</button>
          <button class="align-btn" data-align="right"   onclick="setAlign(this)" title="Right">≣</button>
          <button class="align-btn" data-align="justify" onclick="setAlign(this)" title="Justify">⁼</button>
        </div>
      </div>
      <div class="style-control">
        <label><input type="checkbox" class="style-bold" onchange="refreshComposePreview()" /> <b>B</b></label>
      </div>
      <div class="style-control">
        <label><input type="checkbox" class="style-italic" onchange="refreshComposePreview()" /> <i>I</i></label>
      </div>
    </div>`;
}

function setAlign(btn) {
  const panel = btn.closest(".section-style-panel");
  panel.querySelectorAll(".align-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  refreshComposePreview();
}

function toggleStylePanel(id) {
  const panel = document.getElementById(`style-${id}`);
  panel.classList.toggle("open");
}

function buildDoc() {
  const meta = {};
  const author = document.getElementById("docAuthor").value.trim();
  const date = document.getElementById("docDate").value.trim();
  const letterHead = document.getElementById("docLetterHead").value.trim();
  if (author) meta["Author"] = author;
  if (date)   meta["Date"] = date;

  const sections = [];
  document.querySelectorAll(".section-card").forEach((card) => {
    const type = card.dataset.type;
    const heading = card.querySelector(".sec-heading")?.value || "";
    const styleCss = readSectionStyle(card);
    const styleObj = styleCss ? { css: styleCss } : {};
    const caption = card.querySelector(".sec-caption")?.value || "";

    if (type === "text") {
      sections.push({ type: "text", heading, content: card.querySelector(".sec-content")?.value || "", style: styleObj });
    } else if (type === "table") {
      const cols = (card.querySelector(".sec-cols")?.value || "")
        .split(",").map((s) => s.trim()).filter(Boolean);
      const rows = (card.querySelector(".sec-rows")?.value || "")
        .split("\n")
        .map((r) => r.split(",").map((c) => c.trim()))
        .filter((r) => r.some(Boolean));
      sections.push({ type: "table", heading, columns: cols, rows, style: styleObj });
    } else if (type === "fields") {
      const raw = card.querySelector(".sec-fields")?.value || "";
      const fields = raw.split("\n").map((line) => {
        const [label, ...rest] = line.split(":"); return { label: label.trim(), value: rest.join(":").trim() };
      }).filter((f) => f.label);
      sections.push({ type: "fields", heading, fields, style: styleObj });
    } else if (type === "image") {
      const src = card.querySelector(".sec-img-src")?.value || "";
      const width = card.querySelector(".sec-img-width")?.value || "100%";
      const align = card.querySelector(".sec-img-align")?.value || "center";
      if (src) sections.push({ type: "image", heading, src, width, align, caption });
    } else if (type === "html") {
      const content = card.querySelector(".sec-html-source")?.value || "";
      if (content.trim()) sections.push({ type: "html", heading, content });
    } else if (type === "diagram") {
      const content = card.querySelector(".sec-diagram")?.value || "";
      if (content.trim()) sections.push({ type: "diagram", heading, content, caption });
    } else if (type === "pagebreak") {
      sections.push({ type: "pagebreak" });
    }
  });

  return {
    title: document.getElementById("docTitle").value || "Untitled",
    subtitle: document.getElementById("docSubtitle").value,
    meta,
    letter_head: letterHead,
    sections,
  };
}

function addSection(type) {
  const id = `sec_${++sectionCounter}`;
  const list = document.getElementById("sectionsList");
  const el = document.createElement("div");
  el.className = "section-card";
  el.dataset.type = type;
  el.id = id;

  const hasStyle = ["text", "table", "fields"].includes(type);
  const styleToggle = hasStyle
    ? `<button class="section-card__style-toggle" onclick="toggleStylePanel('${id}')" title="Style options">🎨 Style</button>`
    : "";

  let body = "";
  if (type === "text") {
    body = `
      <input class="input sec-heading" placeholder="Section heading (optional)" style="margin-bottom:8px;" oninput="refreshComposePreview()" />
      <textarea class="input sec-content" style="height:90px;" placeholder="Section text content…" oninput="refreshComposePreview()"></textarea>
      ${stylePanel(id)}`;
  } else if (type === "table") {
    body = `
      <input class="input sec-heading" placeholder="Table heading" style="margin-bottom:8px;" oninput="refreshComposePreview()" />
      <input class="input sec-cols" placeholder="Columns (comma-separated): Name, Value, Notes" style="margin-bottom:8px;" oninput="refreshComposePreview()" />
      <textarea class="input sec-rows" style="height:90px;" placeholder="Rows (one per line, comma-separated):\nRow 1 Col1, Col2\nRow 2 Col1, Col2" oninput="refreshComposePreview()"></textarea>
      ${stylePanel(id)}`;
  } else if (type === "fields") {
    body = `
      <input class="input sec-heading" placeholder="Section heading" style="margin-bottom:8px;" oninput="refreshComposePreview()" />
      <textarea class="input sec-fields" style="height:90px;" placeholder="Field Name: Value\nAnother Field: Another Value" oninput="refreshComposePreview()"></textarea>
      ${stylePanel(id)}`;
  } else if (type === "image") {
    body = `
      <input class="input sec-heading" placeholder="Figure heading (optional)" style="margin-bottom:8px;" oninput="refreshComposePreview()" />
      <div class="image-drop-zone" id="dropzone-${id}" onclick="document.getElementById('file-${id}').click()">
        <input type="file" id="file-${id}" accept="image/*" style="display:none" onchange="loadImageFile(this,'${id}')" />
        <div id="drop-hint-${id}">📎 Click or drag an image here<br><small>PNG, JPG, SVG, GIF, WebP</small></div>
        <img class="image-preview-thumb" id="thumb-${id}" style="display:none" alt="preview" />
      </div>
      <input type="hidden" class="sec-img-src" id="imgsrc-${id}" />
      <div class="image-controls">
        <div class="style-control">
          <label>Width</label>
          <select class="select select--sm sec-img-width" onchange="refreshComposePreview()">
            <option value="100%">100%</option>
            <option value="75%">75%</option>
            <option value="50%">50%</option>
            <option value="33%">33%</option>
            <option value="200px">200px</option>
            <option value="400px">400px</option>
          </select>
        </div>
        <div class="style-control">
          <label>Align</label>
          <select class="select select--sm sec-img-align" onchange="refreshComposePreview()">
            <option value="center">Center</option>
            <option value="left">Left</option>
            <option value="right">Right</option>
          </select>
        </div>
      </div>
      <input class="input sec-caption" placeholder="Caption (optional)" style="margin-top:8px;" oninput="refreshComposePreview()" />`;
  } else if (type === "html") {
    body = `
      <input class="input sec-heading" placeholder="Section heading (optional)" style="margin-bottom:8px;" oninput="refreshComposePreview()" />
      <textarea class="input sec-html-source diagram-editor" style="height:140px;" placeholder="&lt;h2&gt;Title&lt;/h2&gt;&#10;&lt;p&gt;Your HTML content here…&lt;/p&gt;" oninput="refreshComposePreview()"></textarea>`;
  } else if (type === "diagram") {
    body = `
      <input class="input sec-heading" placeholder="Diagram heading (optional)" style="margin-bottom:8px;" oninput="refreshComposePreview()" />
      <textarea class="input sec-diagram diagram-editor" placeholder="flowchart LR&#10;  A[Start] --&gt; B{Decision}&#10;  B --&gt;|Yes| C[Action]&#10;  B --&gt;|No| D[End]" oninput="refreshComposePreview(); queueDiagramPreview('${id}')"></textarea>
      <div class="diagram-preview-box" id="diag-preview-${id}">
        <small style="color:#999;">Diagram preview will appear here…</small>
      </div>
      <input class="input sec-caption" placeholder="Caption (optional)" style="margin-top:8px;" oninput="refreshComposePreview()" />`;
  } else if (type === "pagebreak") {
    body = `<div style="text-align:center;color:var(--c-text3);font-size:12px;padding:4px;">── Page Break ──</div>`;
  }

  el.innerHTML = `
    <div class="section-card__header">
      <span class="section-card__type">${type}</span>
      <span class="section-card__label">${type === "pagebreak" ? "Page Break" : type.charAt(0).toUpperCase() + type.slice(1) + " Section"}</span>
      ${styleToggle}
      <button class="section-card__del" onclick="removeSection('${id}')" title="Remove">×</button>
    </div>
    <div class="section-card__body">${body}</div>`;
  list.appendChild(el);

  // Wire up drag-and-drop for image sections
  if (type === "image") {
    const dz = document.getElementById(`dropzone-${id}`);
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type.startsWith("image/")) loadImageFileObj(file, id);
    });
  }

  refreshComposePreview();
}

function loadImageFile(input, id) {
  const file = input.files?.[0];
  if (file) loadImageFileObj(file, id);
}

function loadImageFileObj(file, id) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const dataUrl = e.target.result;
    document.getElementById(`imgsrc-${id}`).value = dataUrl;
    const thumb = document.getElementById(`thumb-${id}`);
    thumb.src = dataUrl;
    thumb.style.display = "block";
    document.getElementById(`drop-hint-${id}`).style.display = "none";
    refreshComposePreview();
  };
  reader.readAsDataURL(file);
}

let _diagramRenderSeq = 0;
const _diagramDebounces = {};

// Debounced entry point — called on every keystroke
function queueDiagramPreview(id) {
  clearTimeout(_diagramDebounces[id]);
  _diagramDebounces[id] = setTimeout(() => renderDiagramPreview(id), 650);
}

async function renderDiagramPreview(id) {
  const textarea = document.querySelector(`#${id} .sec-diagram`);
  const box = document.getElementById(`diag-preview-${id}`);
  if (!textarea || !box) return;
  const src = textarea.value.trim();
  if (!src) {
    box.innerHTML = '<small style="color:#999;">Diagram preview will appear here…</small>';
    return;
  }
  const mermaid = window._mermaid;
  if (!mermaid) { box.innerHTML = '<small style="color:#f90;">Mermaid loading…</small>'; return; }

  // mermaid v11 requires a real DOM container; always use a unique ID to avoid
  // "element already exists" errors on repeated renders of the same section.
  const uid = `mermaid-render-${++_diagramRenderSeq}`;
  const tmp = document.createElement("div");
  tmp.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;left:-9999px;top:0;";
  document.body.appendChild(tmp);
  try {
    const { svg } = await mermaid.render(uid, src, tmp);
    box.innerHTML = svg;
  } catch (e) {
    const msg = String(e?.message || e).split("\n")[0].substring(0, 160);
    box.innerHTML = `<small style="color:var(--c-danger);">&#9888; ${esc(msg)}</small>`;
  } finally {
    tmp.remove();
    document.getElementById(uid)?.remove(); // clean up ghost element mermaid leaves in <body>
  }
}

function removeSection(id) {
  document.getElementById(id)?.remove();
  refreshComposePreview();
}

let _previewDebounce;
function refreshComposePreview() {
  clearTimeout(_previewDebounce);
  _previewDebounce = setTimeout(_doRefreshPreview, 600);
}

async function _doRefreshPreview() {
  const fmt = document.getElementById("activeFormat").value;
  const doc = buildDoc();
  try {
    const res = await fetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doc, format: fmt }),
    });
    const html = await res.text();
    const frame = document.getElementById("previewFrame");
    frame.srcdoc = html;
  } catch (e) {
    console.warn("Preview refresh failed:", e);
  }
}

async function exportComposed() {
  const fmt = document.getElementById("activeFormat").value;
  const doc = buildDoc();
  const filename = (doc.title || "export").replace(/\s+/g, "_") + ".pdf";
  setStatus("Exporting PDF…", "busy");
  toast("Generating PDF…", "info");
  try {
    const res = await fetch("/api/export/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doc, format: fmt, filename }),
    });
    if (!res.ok) throw new Error(await res.json().then(d=>d.error).catch(()=>res.statusText));
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = filename;
    a.click(); URL.revokeObjectURL(url);
    toast(`✓ ${filename} exported!`, "success");
    setStatus("Ready");
  } catch (e) {
    toast("Export failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

async function previewComposed() {
  const fmt = document.getElementById("activeFormat").value;
  const doc = buildDoc();
  const filename = (doc.title || "preview").replace(/\s+/g, "_") + ".pdf";
  setStatus("Rendering preview…", "busy");
  openModal("previewModal");
  try {
    const res = await fetch("/api/export/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doc, format: fmt, filename }),
    });
    if (!res.ok) throw new Error(await res.json().then(d=>d.error).catch(()=>res.statusText));
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    document.getElementById("modalFrame").src = url;
    document.getElementById("modalExportBtn").onclick = () => {
      const a = document.createElement("a"); a.href = url; a.download = filename;
      a.click();
    };
    setStatus("Ready");
  } catch (e) {
    toast("Preview failed: " + e.message, "error");
    setStatus("Error", "error");
    closeModal("previewModal");
  }
}

function previewFormat(name) {
  const doc = {
    title: "Sample: " + name,
    subtitle: "Print format preview document",
    meta: { Author: "PrintForge", Date: new Date().toISOString().split("T")[0] },
    sections: [
      { type: "text", heading: "Introduction", content: "This is a sample text section. Lorem ipsum dolor sit amet, consectetur adipiscing elit. Quisque vehicula turpis at eros viverra, nec tincidunt nisi fermentum." },
      { type: "table", heading: "Sample Data", columns: ["Item", "Quantity", "Price"], rows: [["Widget A","10","$25.00"],["Widget B","5","$40.00"],["Widget C","20","$12.00"]] },
      { type: "fields", heading: "Details", fields: [{ label: "Status", value: "Active" }, { label: "Category", value: "Report" }] },
    ],
  };
  openModal("previewModal");
  setStatus("Rendering…", "busy");
  fetch("/api/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ doc, format: name }),
  }).then(r=>r.text()).then(html=>{
    document.getElementById("modalFrame").srcdoc = html;
    document.getElementById("modalExportBtn").onclick = () => {
      fetch("/api/export/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc, format: name, filename: "preview.pdf" }),
      }).then(r=>r.blob()).then(blob=>{
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href=url; a.download="preview.pdf"; a.click();
      });
    };
    setStatus("Ready");
  }).catch(e => {
    toast("Preview error: " + e.message, "error");
    setStatus("Error", "error");
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// HTML EDITOR
// ══════════════════════════════════════════════════════════════════════════════
let _htmlPreviewDebounce;

function refreshHtmlPreview() {
  const html = document.getElementById("htmlEditorInput").value;
  const frame = document.getElementById("htmlPreviewFrame");
  frame.srcdoc = html || "<body style='color:#888;padding:20px;font-family:sans-serif'>Start typing HTML…</body>";
}

function scheduleHtmlPreview() {
  clearTimeout(_htmlPreviewDebounce);
  _htmlPreviewDebounce = setTimeout(refreshHtmlPreview, 400);
}

function wrapHtmlInFormat() {
  const raw = document.getElementById("htmlEditorInput").value.trim();
  if (!raw) { toast("Editor is empty", "error"); return; }
  // Wrap raw HTML as a doc section so it goes through the PrintFormat template
  const doc = {
    title: "HTML Document",
    sections: [{ type: "html", content: raw }],
  };
  // Switch to compose tab with it pre-loaded? No — just export directly.
  const fmt = document.getElementById("activeFormat").value;
  const filename = "html_export.pdf";
  setStatus("Exporting…", "busy");
  toast("Generating PDF…", "info");
  fetch("/api/export/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ doc, format: fmt, filename }),
  }).then(r => {
    if (!r.ok) return r.json().then(d => { throw new Error(d.error || "Export failed"); });
    return r.blob();
  }).then(blob => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    toast("✓ Exported with format!", "success");
    setStatus("Ready");
  }).catch(e => {
    toast("Export failed: " + e.message, "error");
    setStatus("Error", "error");
  });
}

async function exportHtmlRaw() {
  const html = document.getElementById("htmlEditorInput").value.trim();
  if (!html) { toast("Editor is empty", "error"); return; }
  const fmt = document.getElementById("activeFormat").value;
  setStatus("Exporting PDF…", "busy");
  toast("Generating PDF…", "info");
  try {
    const res = await fetch("/api/export/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw_html: html, format: fmt, filename: "html_export.pdf" }),
    });
    if (!res.ok) throw new Error(await res.json().then(d=>d.error).catch(()=>res.statusText));
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "html_export.pdf";
    a.click(); URL.revokeObjectURL(url);
    toast("✓ PDF exported!", "success");
    setStatus("Ready");
  } catch (e) {
    toast("Export failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// DOCUMENTS
// ══════════════════════════════════════════════════════════════════════════════
// Track which saved document is currently loaded in Compose (null = unsaved)
state.activeDocSlug = null;

async function loadDocuments() {
  const grid = document.getElementById("docsGrid");
  grid.innerHTML = `<div class="loading-state"><div class="spinner"></div><span>Loading…</span></div>`;
  try {
    const docs = await api("/api/documents");
    renderDocsGrid(docs);
  } catch (e) {
    grid.innerHTML = `<div class="empty-state"><p>Error: ${esc(e.message)}</p></div>`;
  }
}

async function createEmptyDocument() {
  const name = document.getElementById("newDocName").value.trim();
  if (!name) { toast("Document name is required", "error"); return; }
  const subtitle = document.getElementById("newDocSubtitle").value.trim();
  setStatus("Creating…", "busy");
  try {
    const doc = await api("/api/documents", {
      method: "POST",
      body: JSON.stringify({ title: name, subtitle, sections: [], format: document.getElementById("activeFormat").value }),
    });
    closeModal("newDocModal");
    document.getElementById("newDocName").value = "";
    document.getElementById("newDocSubtitle").value = "";
    toast(`Document "${doc.title}" created`, "success");
    setStatus("Ready");
    await loadDocuments();
    // Auto-expand the new card so the user can upload immediately
    setTimeout(() => toggleDocCard(doc.slug), 200);
  } catch (e) {
    toast("Create failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

function renderDocsGrid(docs) {
  const grid = document.getElementById("docsGrid");
  if (!docs.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:.3;margin-bottom:12px;">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
        </svg>
        <p>No documents yet.</p>
        <p style="margin-top:8px;">
          <button class="btn btn--primary btn--sm" onclick="openModal('newDocModal')">
            + New Document
          </button>
          &nbsp; or use <b>Save to Documents</b> in the Compose tab.
        </p>
      </div>`;
    return;
  }
  grid.innerHTML = docs.map((d) => {
    const dateStr = d.updated_at ? d.updated_at.split("T")[0] : "";
    const files = d.file_count || 0;
    return `
    <div class="doc-card" id="dcard-${esc(d.slug)}">
      <div class="doc-card__header" onclick="toggleDocCard('${esc(d.slug)}')">
        <div class="doc-card__icon">📋</div>
        <div class="doc-card__info">
          <div class="doc-card__title">${esc(d.title)}</div>
          <div class="doc-card__meta">${esc(d.format || "Standard Report")} &bull; ${dateStr} &bull; ${files} file${files !== 1 ? "s" : ""}</div>
        </div>
        <div class="doc-card__chevron">&#9658;</div>
      </div>
      <div class="doc-card__actions">
        <button class="btn btn--ghost btn--sm" onclick="openDocInCompose('${esc(d.slug)}')">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          Open in Compose
        </button>
        <button class="btn btn--ghost btn--sm" onclick="exportDocPdf('${esc(d.slug)}')">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          Export PDF
        </button>
        <label class="btn btn--ghost btn--sm" style="cursor:pointer;" title="Upload HTML, DOCX, PDF, or other files to this document folder">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          Upload File
          <input type="file" style="display:none" accept=".html,.htm,.docx,.doc,.rtf,.pages,.pdf,.txt,.md"
            onchange="uploadDocFile('${esc(d.slug)}', this)" />
        </label>
        <button class="btn btn--ghost btn--sm" onclick="toggleDocCard('${esc(d.slug)}')" title="Show attached files">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
          Files${d.file_count ? ` (${d.file_count})` : ""}
        </button>
        <button class="btn btn--ghost btn--sm" onclick="deleteDoc('${esc(d.slug)}')" style="color:var(--c-danger);">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          Delete
        </button>
      </div>
      <div class="doc-card__files" id="dcfiles-${esc(d.slug)}" style="display:none">
        <div class="doc-files-header">
          <span class="doc-files-title">Attached Files</span>
        </div>
        <div class="doc-file-list" id="dcfilelist-${esc(d.slug)}">
          <div class="doc-files-empty">Loading…</div>
        </div>
      </div>
    </div>`;
  }).join("");
}

async function toggleDocCard(slug) {
  const card = document.getElementById(`dcard-${slug}`);
  const filesPanel = document.getElementById(`dcfiles-${slug}`);
  const expanded = card.classList.toggle("expanded");
  filesPanel.style.display = expanded ? "block" : "none";
  if (expanded) await refreshDocFiles(slug);
}

async function refreshDocFiles(slug) {
  const listEl = document.getElementById(`dcfilelist-${slug}`);
  try {
    const files = await api(`/api/documents/${encodeURIComponent(slug)}/files`);
    if (!files.length) {
      listEl.innerHTML = `<div class="doc-files-empty">No files attached yet. Upload HTML, DOCX, or other files.</div>`;
      return;
    }
    listEl.innerHTML = files.map((f) => {
      const size = f.size < 1024 ? f.size + " B" : (f.size / 1024).toFixed(1) + " KB";
      return `
      <div class="doc-file-item">
        <span class="doc-file-item__name">${esc(f.name)}</span>
        <span class="doc-file-item__size">${size}</span>
        <div class="doc-file-item__actions">
          <button class="btn btn--ghost btn--xs" onclick="downloadDocFile('${esc(slug)}','${esc(f.name)}')">&#8681; Download</button>
          <button class="btn btn--ghost btn--xs" style="color:var(--c-danger);" onclick="deleteDocFile('${esc(slug)}','${esc(f.name)}')">&#10005;</button>
        </div>
      </div>`;
    }).join("");
  } catch (e) {
    listEl.innerHTML = `<div class="doc-files-empty" style="color:var(--c-danger);">Error: ${esc(e.message)}</div>`;
  }
}

async function uploadDocFile(slug, input) {
  const file = input.files?.[0];
  if (!file) return;
  const fd = new FormData();
  fd.append("file", file);
  setStatus("Uploading…", "busy");
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(slug)}/files`, { method: "POST", body: fd });
    if (!res.ok) throw new Error((await res.json()).error || res.statusText);
    input.value = "";
    await refreshDocFiles(slug);
    // Update file count in meta line
    await loadDocuments();
    toast("File uploaded!", "success");
    // Re-expand the card that was open
    const card = document.getElementById(`dcard-${slug}`);
    const filesPanel = document.getElementById(`dcfiles-${slug}`);
    if (!card.classList.contains("expanded")) {
      card.classList.add("expanded");
      filesPanel.style.display = "block";
    }
    setStatus("Ready");
  } catch (e) {
    toast("Upload failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

function downloadDocFile(slug, filename) {
  const a = document.createElement("a");
  a.href = `/api/documents/${encodeURIComponent(slug)}/files/${encodeURIComponent(filename)}`;
  a.download = filename;
  a.click();
}

async function deleteDocFile(slug, filename) {
  if (!confirm(`Delete "${filename}"?`)) return;
  try {
    await api(`/api/documents/${encodeURIComponent(slug)}/files/${encodeURIComponent(filename)}`, { method: "DELETE" });
    await refreshDocFiles(slug);
    toast("File deleted", "success");
  } catch (e) {
    toast("Delete failed: " + e.message, "error");
  }
}

async function exportDocPdf(slug) {
  setStatus("Exporting PDF…", "busy");
  toast("Generating PDF…", "info");
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(slug)}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: document.getElementById("activeFormat").value }),
    });
    if (!res.ok) throw new Error((await res.json()).error || res.statusText);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = slug + ".pdf"; a.click();
    URL.revokeObjectURL(url);
    toast("✓ PDF exported!", "success");
    setStatus("Ready");
  } catch (e) {
    toast("Export failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

async function deleteDoc(slug) {
  if (!confirm("Delete this document and all its files?")) return;
  try {
    await api(`/api/documents/${encodeURIComponent(slug)}`, { method: "DELETE" });
    if (state.activeDocSlug === slug) resetCompose();
    await loadDocuments();
    toast("Document deleted", "success");
  } catch (e) {
    toast("Delete failed: " + e.message, "error");
  }
}

async function openDocInCompose(slug) {
  try {
    const doc = await api(`/api/documents/${encodeURIComponent(slug)}`);
    // Populate metadata fields
    document.getElementById("docTitle").value = doc.title || "";
    document.getElementById("docSubtitle").value = doc.subtitle || "";
    document.getElementById("docAuthor").value = doc.author || "";
    document.getElementById("docDate").value = doc.date || "";
    document.getElementById("docLetterHead").value = doc.letter_head || "";
    // Sync format select
    const fmtSel = document.getElementById("activeFormat");
    if (doc.format) {
      for (const opt of fmtSel.options) {
        if (opt.value === doc.format) { fmtSel.value = doc.format; state.selectedFormat = doc.format; break; }
      }
    }
    // Rebuild sections list
    document.getElementById("sectionsList").innerHTML = "";
    sectionCounter = 0;
    for (const sec of (doc.sections || [])) {
      _addSectionFromData(sec);
    }
    // Track which doc we're editing
    state.activeDocSlug = slug;
    _updateSaveDocBar();
    switchTab("compose");
    refreshComposePreview();
    toast(`Opened: ${doc.title}`, "success");
  } catch (e) {
    toast("Could not load document: " + e.message, "error");
  }
}

function _addSectionFromData(sec) {
  addSection(sec.type);
  const id = `sec_${sectionCounter}`;
  const card = document.getElementById(id);
  if (!card) return;
  if (sec.heading) { const h = card.querySelector(".sec-heading"); if (h) h.value = sec.heading; }
  if (sec.caption) { const c = card.querySelector(".sec-caption"); if (c) c.value = sec.caption; }

  if (sec.type === "text") {
    const ta = card.querySelector(".sec-content"); if (ta) ta.value = sec.content || "";
  } else if (sec.type === "table") {
    const cols = card.querySelector(".sec-cols"); if (cols) cols.value = (sec.columns || []).join(", ");
    const rows = card.querySelector(".sec-rows"); if (rows) rows.value = (sec.rows || []).map(r => r.join(", ")).join("\n");
  } else if (sec.type === "fields") {
    const ta = card.querySelector(".sec-fields");
    if (ta) ta.value = (sec.fields || []).map(f => `${f.label}: ${f.value}`).join("\n");
  } else if (sec.type === "image") {
    if (sec.src) {
      document.getElementById(`imgsrc-${id}`).value = sec.src;
      const thumb = document.getElementById(`thumb-${id}`);
      if (thumb) { thumb.src = sec.src; thumb.style.display = "block"; }
      const hint = document.getElementById(`drop-hint-${id}`);
      if (hint) hint.style.display = "none";
    }
    const w = card.querySelector(".sec-img-width"); if (w && sec.width) w.value = sec.width;
    const a = card.querySelector(".sec-img-align"); if (a && sec.align) a.value = sec.align;
  } else if (sec.type === "html") {
    const ta = card.querySelector(".sec-html-source"); if (ta) ta.value = sec.content || "";
  } else if (sec.type === "diagram") {
    const ta = card.querySelector(".sec-diagram"); if (ta) ta.value = sec.content || "";
  }
  // Restore inline style if any
  if (sec.style?.css) {
    _applySectionStyle(card, sec.style.css);
  }
}

function _applySectionStyle(card, css) {
  // Parse simple CSS string back into controls
  const parts = css.split(";").map(s => s.trim()).filter(Boolean);
  for (const part of parts) {
    const [prop, val] = part.split(":").map(s => s.trim());
    if (prop === "font-size") {
      const sel = card.querySelector(".style-fontsize"); if (sel) sel.value = val;
    } else if (prop === "color") {
      const inp = card.querySelector(".style-color"); if (inp) inp.value = val;
    } else if (prop === "background") {
      const inp = card.querySelector(".style-bg"); if (inp) inp.value = val;
    } else if (prop === "font-weight" && val === "bold") {
      const cb = card.querySelector(".style-bold"); if (cb) cb.checked = true;
    } else if (prop === "font-style" && val === "italic") {
      const cb = card.querySelector(".style-italic"); if (cb) cb.checked = true;
    } else if (prop === "text-align") {
      card.querySelectorAll(".align-btn").forEach(b => {
        if (b.dataset.align === val) b.classList.add("active");
      });
    }
  }
}

async function saveToDocuments() {
  const doc = buildDoc();
  const fmt = document.getElementById("activeFormat").value;
  const payload = {
    title: doc.title,
    subtitle: doc.subtitle || "",
    author: doc.meta?.Author || "",
    date: doc.meta?.Date || "",
    letter_head: doc.letter_head || "",
    format: fmt,
    sections: doc.sections,
  };
  setStatus("Saving…", "busy");
  try {
    let saved;
    if (state.activeDocSlug) {
      saved = await api(`/api/documents/${encodeURIComponent(state.activeDocSlug)}`, {
        method: "PUT", body: JSON.stringify(payload),
      });
    } else {
      saved = await api("/api/documents", { method: "POST", body: JSON.stringify(payload) });
      state.activeDocSlug = saved.slug;
    }
    _updateSaveDocBar();
    toast(`✓ Saved: ${saved.title}`, "success");
    setStatus("Ready");
  } catch (e) {
    toast("Save failed: " + e.message, "error");
    setStatus("Error", "error");
  }
}

function resetCompose() {
  state.activeDocSlug = null;
  document.getElementById("docTitle").value = "My Report";
  document.getElementById("docSubtitle").value = "";
  document.getElementById("docAuthor").value = "";
  document.getElementById("docDate").value = "";
  document.getElementById("docLetterHead").value = "";
  document.getElementById("sectionsList").innerHTML = "";
  sectionCounter = 0;
  _updateSaveDocBar();
  refreshComposePreview();
}

function _updateSaveDocBar() {
  const label = document.getElementById("activeDocLabel");
  const btn = document.getElementById("saveDocBtn");
  if (state.activeDocSlug) {
    const title = document.getElementById("docTitle").value || state.activeDocSlug;
    label.textContent = `Editing: ${title}`;
    label.classList.add("saved");
    btn.textContent = "Update Document";
  } else {
    label.textContent = "Unsaved document";
    label.classList.remove("saved");
    btn.textContent = "Save to Documents";
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// MODALS
// ══════════════════════════════════════════════════════════════════════════════
function openModal(id) { document.getElementById(id).classList.add("open"); }
function closeModal(id) { document.getElementById(id).classList.remove("open"); }

// ══════════════════════════════════════════════════════════════════════════════
// TABS
// ══════════════════════════════════════════════════════════════════════════════
function switchTab(tab) {
  state.currentTab = tab;
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach((n) => n.classList.remove("active"));
  document.getElementById(`tab-${tab}`).classList.add("active");
  document.getElementById(`nav-${tab}`).classList.add("active");
  const titles = { files: "File Export", compose: "Compose Document", html: "HTML Editor", docs: "Documents", formats: "Print Formats" };
  document.getElementById("pageTitle").textContent = titles[tab] || tab;

  if (tab === "html") refreshHtmlPreview();
  if (tab === "docs") loadDocuments();
}

// ══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════════════════════
function esc(s) {
  return String(s)
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}

// ══════════════════════════════════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════════════════════════════════
document.addEventListener("DOMContentLoaded", async () => {
  // Sidebar toggle
  document.getElementById("sidebarToggle").addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("collapsed");
  });

  // Nav
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Format select sync
  document.getElementById("activeFormat").addEventListener("change", (e) => {
    state.selectedFormat = e.target.value;
  });

  // Export / Preview buttons — context-aware
  document.getElementById("exportBtn").addEventListener("click", () => {
    if (state.currentTab === "compose") exportComposed();
    else if (state.currentTab === "html") exportHtmlRaw();
    else if (state.selectedFile) exportFile(state.selectedFile.path);
    else toast("Select a file first", "error");
  });
  document.getElementById("previewBtn").addEventListener("click", () => {
    if (state.currentTab === "compose") previewComposed();
    else if (state.currentTab === "html") {
      openModal("previewModal");
      const html = document.getElementById("htmlEditorInput").value;
      document.getElementById("modalFrame").srcdoc = html;
      document.getElementById("modalExportBtn").onclick = exportHtmlRaw;
    }
    else if (state.selectedFile) previewFile(state.selectedFile.path);
    else toast("Select a file first", "error");
  });

  // Modals
  document.getElementById("closeModal").addEventListener("click", () => closeModal("previewModal"));
  document.getElementById("closeFormatModal").addEventListener("click", () => closeModal("formatModal"));
  document.getElementById("cancelFormatModal").addEventListener("click", () => closeModal("formatModal"));
  document.getElementById("saveFormatModal").addEventListener("click", saveFormatModal);
  document.querySelectorAll(".modal-overlay").forEach((o) => {
    o.addEventListener("click", (e) => { if (e.target === o) closeModal(o.id); });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".modal-overlay.open").forEach(m => closeModal(m.id));
  });

  // Create format modal
  document.getElementById("createFormatBtn").addEventListener("click", () => openModal("createFormatModal"));
  document.getElementById("closeCreateFormatModal").addEventListener("click", () => closeModal("createFormatModal"));
  document.getElementById("cancelCreateFormatModal").addEventListener("click", () => closeModal("createFormatModal"));
  document.getElementById("saveCreateFormatModal").addEventListener("click", createFormat);

  // File search
  document.getElementById("fileSearch").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase();
    const filtered = state.files.filter((f) => f.name.toLowerCase().includes(q));
    renderFileGrid(filtered);
  });
  document.getElementById("refreshFiles").addEventListener("click", loadFiles);

  // Save / Reset document in Compose
  document.getElementById("saveDocBtn").addEventListener("click", saveToDocuments);
  document.getElementById("resetComposeBtn").addEventListener("click", () => {
    if (state.activeDocSlug && !confirm("Discard changes and start a new document?")) return;
    resetCompose();
  });
  document.getElementById("docTitle").addEventListener("input", _updateSaveDocBar);

  // Documents tab
  document.getElementById("refreshDocsBtn").addEventListener("click", loadDocuments);
  document.getElementById("newDocBtn").addEventListener("click", () => openModal("newDocModal"));
  document.getElementById("closeNewDocModal").addEventListener("click", () => closeModal("newDocModal"));
  document.getElementById("cancelNewDocModal").addEventListener("click", () => closeModal("newDocModal"));
  document.getElementById("saveNewDocModal").addEventListener("click", createEmptyDocument);
  document.getElementById("newDocName").addEventListener("keydown", (e) => {
    if (e.key === "Enter") createEmptyDocument();
  });

  // Compose preview auto-refresh
  document.getElementById("activeFormat").addEventListener("change", () => {
    if (state.currentTab === "compose") refreshComposePreview();
    if (state.currentTab === "html") refreshHtmlPreview();
  });
  document.getElementById("refreshPreview").addEventListener("click", _doRefreshPreview);
  ["settingPageSize","settingOrientation","settingPageNumber"].forEach(id => {
    document.getElementById(id)?.addEventListener("change", refreshComposePreview);
  });

  // HTML editor
  document.getElementById("htmlEditorInput").addEventListener("input", scheduleHtmlPreview);
  document.getElementById("refreshHtmlPreview").addEventListener("click", refreshHtmlPreview);
  document.getElementById("htmlWrapFormatBtn").addEventListener("click", wrapHtmlInFormat);
  document.getElementById("clearHtmlBtn").addEventListener("click", () => {
    if (confirm("Clear the editor?")) {
      document.getElementById("htmlEditorInput").value = "";
      refreshHtmlPreview();
    }
  });

  // Bootstrap data
  await loadFormats();
  await loadFiles();
  setTimeout(refreshComposePreview, 400);
  setStatus("Ready");
});
