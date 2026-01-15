(() => {
  const CHANNEL = "LLM_ATS_OVERLAY_CHANNEL";
  const API_BASE = "http://127.0.0.1:8000";
  const BACKEND_TIMEOUT = 1200;
  const TRUST_MODE = "trust";
  const ATS_MODE = "ats";
  const conversionOptions = [
    "Simpler explanation",
    "Professional email",
    "Resume bullet points",
    "Short summary",
    "Action items",
    "LinkedIn post",
    "Clean rewrite (same format)",
    "Other (type below)",
  ];

  if (window.__LLM_ATS_OVERLAY__) {
    return;
  }

  const state = {
    mode: TRUST_MODE,
    root: null,
    shadow: null,
    panel: null,
    body: null,
    headerTitle: null,
    trust: {
      useSelection: true,
      manualEdited: false,
      textareaValue: "",
      selectionStatus: "Waiting for highlighted text…",
      analysisStatus: "",
      lastResult: null,
      conversionTarget: "Simpler explanation",
      conversionCustom: "",
      conversionOutput: "",
    },
    ats: {
      resumeText: "",
      jobText: "",
      uploadStatus: "No file uploaded.",
      jobStatus: "Waiting for job description.",
      analysisStatus: "",
      lastResult: null,
    },
  };

  const initOverlay = () => {
    state.root = document.createElement("div");
    state.root.id = "llm-ats-overlay-root";
    state.root.setAttribute("aria-hidden", "true");
    state.root.style.position = "fixed";
    state.root.style.top = "0";
    state.root.style.right = "0";
    state.root.style.width = "0";
    state.root.style.height = "0";
    state.root.style.zIndex = "2147483647";
    state.shadow = state.root.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = getOverlayStyles();
    state.shadow.appendChild(style);

    const container = document.createElement("div");
    container.className = "overlay";
    container.innerHTML = `
      <div class="overlay__backdrop" part="backdrop"></div>
      <section class="overlay__panel" role="dialog" aria-modal="true" tabindex="-1">
        <header class="overlay__header">
          <div class="overlay__title">
            <span class="overlay__icon">🔍</span>
            <span id="llm-overlay-title">Trust Lens</span>
          </div>
          <div class="overlay__actions">
            <button class="overlay__action overlay__action--close" aria-label="Close panel">✕</button>
          </div>
        </header>
        <main class="overlay__body" tabindex="0"></main>
      </section>
    `;

    state.shadow.appendChild(container);
    state.panel = container.querySelector(".overlay__panel");
    state.body = container.querySelector(".overlay__body");
    state.headerTitle = state.shadow.getElementById("llm-overlay-title");

    const closeButton = container.querySelector(".overlay__action--close");
    closeButton.addEventListener("click", closeOverlay);
    document.addEventListener("keydown", handleGlobalKeydown, true);
    state.panel.addEventListener("keydown", trapFocus);

    document.body.appendChild(state.root);
  };

  const openOverlay = (mode) => {
    if (!state.root) {
      initOverlay();
    }
    state.mode = mode === ATS_MODE ? ATS_MODE : TRUST_MODE;
    if (state.mode === TRUST_MODE) {
      const selection = getSelectedText();
      if (selection) {
        state.trust.selectionStatus = "Using highlighted text from the page.";
        if (!state.trust.manualEdited) {
          state.trust.textareaValue = selection;
        }
      } else {
        state.trust.selectionStatus = "No text selected — paste text below.";
      }
    } else {
      const selection = getSelectedText();
      if (selection) {
        state.ats.jobText = selection;
        state.ats.jobStatus = "Using highlighted text from the page.";
      } else if (!state.ats.jobText) {
        state.ats.jobStatus = "Waiting for job description.";
      }
    }
    state.root.setAttribute("aria-hidden", "false");
    state.shadow.querySelector(".overlay").classList.add("overlay--visible");
    state.panel.focus();
    render();
  };

  const closeOverlay = () => {
    if (!state.root) return;
    state.shadow.querySelector(".overlay").classList.remove("overlay--visible");
    state.root.setAttribute("aria-hidden", "true");
  };

  const render = () => {
    if (!state.body) return;
    if (state.mode === TRUST_MODE) {
      state.headerTitle.textContent = "Trust Lens";
      state.headerTitle.previousElementSibling.textContent = "🔍";
      renderTrustView();
    } else {
      state.headerTitle.textContent = "ATS Resume Checker";
      state.headerTitle.previousElementSibling.textContent = "📄";
      renderAtsView();
    }
  };

  // ---------- TRUST LENS ----------
  const renderTrustView = () => {
    const trust = state.trust;
    const selectionStatus = trust.selectionStatus || (trust.useSelection ? "Waiting for highlighted text…" : "");
    const analysisStatus = trust.analysisStatus || "";
    const textareaValue = trust.textareaValue || "";
    const highlightContent = trust.lastResult
      ? buildHighlightHTML(trust.lastResult.originalText, trust.lastResult.highlights)
      : "<p>Select or paste text, then run Trust Lens.</p>";
    const suggestionsList = (trust.lastResult?.suggestions || []).map((s) => `<li>${escapeHtml(s)}</li>`).join("") ||
      "<li>Suggestions will appear here after running the analysis.</li>";
    const rewriteText = trust.lastResult?.rewrite_optional || "";
    const score = trust.lastResult?.score ?? "--";
    const summary = trust.lastResult?.summary || "Run Trust Lens to see a concise explanation.";
    const textNature =
      trust.lastResult?.text_nature ||
      (trust.lastResult?.originalText ? detectTextNature(trust.lastResult.originalText) : detectTextNature(textareaValue));
    const laymanExplanation =
      trust.lastResult?.layman_explanation ||
      (trust.lastResult?.originalText ? toLaymanExplanation(trust.lastResult.originalText) : toLaymanExplanation(textareaValue));
    const conversionOutput = trust.conversionOutput || trust.lastResult?.conversion?.output || "";
    const conversionTarget = trust.conversionTarget || conversionOptions[0];
    const conversionCustom = trust.conversionCustom || "";

    state.body.innerHTML = `
      <section class="card">
        <label class="toggle">
          <input type="checkbox" id="trustUseSelection" ${trust.useSelection ? "checked" : ""} />
          <span class="toggle__track"><span class="toggle__thumb"></span></span>
          <span>Use selected text</span>
        </label>
        <p class="status-text">${selectionStatus || ""}</p>
        <label class="input-label" for="trustTextarea">Paste text</label>
        <textarea id="trustTextarea" rows="8" placeholder="Paste copy if no text is selected.">${escapeHtmlForTextarea(textareaValue)}</textarea>
        <button class="primary-button" id="trustRunButton">Run Trust Lens</button>
        <p class="status-text">${analysisStatus}</p>
      </section>
      <section class="card">
        <div class="score-ring" data-score="${score === "--" ? 0 : score}">
          <div class="score-ring__value">${score}<small>/100</small></div>
        </div>
        <p>${escapeHtml(summary)}</p>
      </section>
      <section class="card">
        <h3>Highlighted view</h3>
        <div class="highlight-container">${highlightContent}</div>
      </section>
      <section class="card">
        <h3>Suggestions</h3>
        <ul>${suggestionsList}</ul>
      </section>
      <section class="card">
        <div class="rewrite-header">
          <h3>Optional rewrite</h3>
          <button class="ghost-button" id="trustCopyRewrite">Copy</button>
        </div>
        <textarea id="trustRewrite" readonly>${escapeHtmlForTextarea(rewriteText)}</textarea>
      </section>
      <section class="card">
        <div class="card__title">
          <h3>🧠 Understand & Convert</h3>
        </div>
        <div class="understand-grid">
          <div class="understand-card">
            <h4>Nature of this text</h4>
            <div class="chip chip--nature">${escapeHtml(textNature.label)}</div>
            <p>${escapeHtml(textNature.reason)}</p>
            <label class="input-label" for="trustConversionSelect">What do you want to convert this into?</label>
            <select id="trustConversionSelect">
              ${conversionOptions
                .map(
                  (option) =>
                    `<option value="${option}" ${option === conversionTarget ? "selected" : ""}>${option}</option>`
                )
                .join("")}
            </select>
            <input
              type="text"
              id="trustConversionCustom"
              class="${conversionTarget === "Other (type below)" ? "" : "hidden"}"
              placeholder="Describe the format..."
              value="${escapeHtmlForTextarea(conversionCustom)}"
            />
            <button class="primary-button" id="trustConvertButton">Convert</button>
            <div class="conversion-output">
              <div class="rewrite-header">
                <h4>Conversion output</h4>
                <button class="ghost-button" id="trustCopyConversion">Copy</button>
              </div>
              <textarea id="trustConversionResult" readonly>${escapeHtmlForTextarea(conversionOutput)}</textarea>
            </div>
          </div>
          <div class="understand-card">
            <div class="rewrite-header">
              <h4>Layman explanation</h4>
              <button class="ghost-button" id="trustCopyLayman">Copy</button>
            </div>
            <textarea id="trustLayman" readonly>${escapeHtmlForTextarea(laymanExplanation)}</textarea>
          </div>
        </div>
      </section>
    `;

    const toggle = state.body.querySelector("#trustUseSelection");
    const textarea = state.body.querySelector("#trustTextarea");
    const runButton = state.body.querySelector("#trustRunButton");
    const copyButton = state.body.querySelector("#trustCopyRewrite");
    const conversionSelect = state.body.querySelector("#trustConversionSelect");
    const conversionCustomInput = state.body.querySelector("#trustConversionCustom");
    const convertButton = state.body.querySelector("#trustConvertButton");
    const conversionCopyBtn = state.body.querySelector("#trustCopyConversion");
    const conversionTextarea = state.body.querySelector("#trustConversionResult");
    const laymanCopyBtn = state.body.querySelector("#trustCopyLayman");
    const laymanTextarea = state.body.querySelector("#trustLayman");

    toggle.addEventListener("change", () => {
      trust.useSelection = toggle.checked;
      trust.selectionStatus = toggle.checked ? "Waiting for highlighted text…" : "";
      renderTrustView();
    });

    textarea.addEventListener("input", () => {
      trust.textareaValue = textarea.value;
      trust.manualEdited = true;
    });

    if (conversionSelect) {
      conversionSelect.addEventListener("change", () => {
        trust.conversionTarget = conversionSelect.value;
        if (conversionSelect.value !== "Other (type below)") {
          trust.conversionCustom = "";
        }
        trust.conversionOutput = "";
        renderTrustView();
      });
    }

    if (conversionCustomInput) {
      conversionCustomInput.addEventListener("input", () => {
        trust.conversionCustom = conversionCustomInput.value;
      });
    }

    runButton.addEventListener("click", () => handleTrustAnalysis(textarea));
    copyButton.addEventListener("click", () => copyToClipboard(state.body.querySelector("#trustRewrite")));
    convertButton?.addEventListener("click", () => handleTrustConversion(conversionTextarea));
    conversionCopyBtn?.addEventListener("click", () => copyToClipboard(conversionTextarea));
    laymanCopyBtn?.addEventListener("click", () => copyToClipboard(laymanTextarea));
    refreshScoreRing(state.body.querySelector(".score-ring"));
  };

  const handleTrustAnalysis = async (textarea) => {
    const trust = state.trust;
    const selectionText = trust.useSelection ? getSelectedText() : "";
    const baseText = selectionText || textarea.value || "";
    if (!baseText.trim()) {
      trust.analysisStatus = "No text provided. Select or paste text first.";
      renderTrustView();
      return;
    }

    trust.conversionOutput = "";
    trust.analysisStatus = "Running Trust Lens analysis…";
    renderTrustView();

    let result;
    try {
      result = await callBackend("/trust/analyze", { text: baseText });
    } catch (error) {
      console.warn("Trust backend error:", error);
      result = runTrustLensAnalysis(baseText);
    }

    if (!result.text_nature) {
      result.text_nature = detectTextNature(baseText);
    }
    if (!result.layman_explanation) {
      result.layman_explanation = toLaymanExplanation(baseText);
    }
    if (!result.conversion) {
      result.conversion = { target_format: "", output: "" };
    }
    trust.lastResult = { ...result, originalText: baseText };
    trust.conversionOutput = result.conversion.output || "";
    trust.conversionTarget = conversionOptions.includes(result.conversion.target_format)
      ? result.conversion.target_format
      : trust.conversionTarget || conversionOptions[0];
    trust.conversionCustom = trust.conversionTarget === "Other (type below)" ? trust.conversionCustom : "";
    trust.analysisStatus = "Analysis complete.";
    renderTrustView();
  };

  const handleTrustConversion = async (outputTextarea) => {
    const trust = state.trust;
    const text = trust.lastResult?.originalText || trust.textareaValue || "";
    if (!text.trim()) {
      trust.analysisStatus = "Select or paste text, run Trust Lens, then convert.";
      renderTrustView();
      return;
    }
    const target = trust.conversionTarget || conversionOptions[0];
    const custom = trust.conversionCustom?.trim();
    const convertTo = target === "Other (type below)" ? custom || "custom format" : target;
    trust.analysisStatus = `Preparing ${convertTo}…`;
    renderTrustView();

    let output = "";
    try {
      const response = await callBackend("/trust/analyze", {
        text,
        convert_to: convertTo,
      });
      if (response?.conversion?.output) {
        output = response.conversion.output;
        trust.conversionTarget = response.conversion.target_format || target;
      } else {
        throw new Error("No conversion in response");
      }
    } catch (error) {
      console.warn("Conversion fallback:", error);
      output = convertTextLocally(text, convertTo);
    }
    trust.conversionOutput = output;
    trust.analysisStatus = "Conversion ready.";
    renderTrustView();
    const refreshedOutput = state.body.querySelector("#trustConversionResult");
    refreshedOutput?.focus();
  };

  // ---------- ATS ----------
  const renderAtsView = () => {
    const ats = state.ats;
    const result = ats.lastResult;
    const matchedChips = (result?.matched_skills || [])
      .map((skill) => `<span class="chip chip--matched">${escapeHtml(skill)}</span>`)
      .join("") || '<span class="chip chip--empty">No matches yet.</span>';
    const missingChips = (result?.missing_skills || [])
      .map((skill) => `<span class="chip chip--missing">${escapeHtml(skill)}</span>`)
      .join("") || '<span class="chip chip--empty">No missing skills yet.</span>';
    const formattingRisks = (result?.formatting_risks || [])
      .map((risk) => `<li><span class="risk-icon">⚠️</span>${escapeHtml(risk.message)}</li>`)
      .join("") || "<li><span class=\"risk-icon\">✅</span>No formatting hazards detected.</li>";
    const bulletFeedback = (result?.bullet_feedback || [])
      .map(
        (fb) =>
          `<li><strong>${escapeHtml(fb.issue)}:</strong> ${escapeHtml(fb.example)}<br/><span class="status-text">${escapeHtml(
            fb.fix
          )}</span></li>`
      )
      .join("") || "<li>Feedback will appear after analysis.</li>";
    const suggestions = (result?.suggestions || []).map((s) => `<li>${escapeHtml(s)}</li>`).join("") ||
      "<li>Suggestions will appear after analysis.</li>";
    const rewrites = (result?.rewritten_bullets_optional || [])
      .map(
        (entry) => `
        <div class="rewrite-item">
          <div class="rewrite-item__label">Original</div>
          <p>${escapeHtml(entry.original)}</p>
          <div class="rewrite-item__label">Rewrite</div>
          <p>${escapeHtml(entry.rewrite)}</p>
        </div>
      `
      )
      .join("") || "<p>No rewritten bullets yet. Add bullet formatting to see suggestions.</p>";
    const score = result?.score ?? "--";

    state.body.innerHTML = `
      <section class="card">
        <h3>Resume</h3>
        <textarea id="atsResume" rows="8" placeholder="Paste resume text here.">${escapeHtmlForTextarea(ats.resumeText)}</textarea>
        <div class="upload">
          <label class="ghost-button" for="atsResumeUpload">Upload .txt</label>
          <input id="atsResumeUpload" type="file" accept=".txt,.pdf,text/plain,application/pdf" hidden />
          <span class="status-text">${escapeHtml(ats.uploadStatus || "No file uploaded.")}</span>
        </div>
      </section>
      <section class="card">
        <div class="card__title">
          <h3>Job description</h3>
          <div class="card__actions">
            <button class="ghost-button" id="atsUseSelection">Use selected text</button>
            <button class="ghost-button" id="atsAutoExtract">Auto-extract</button>
          </div>
        </div>
        <textarea id="atsJob" rows="6" placeholder="Paste the JD or auto-extract.">${escapeHtmlForTextarea(ats.jobText)}</textarea>
        <p class="status-text">${escapeHtml(ats.jobStatus || "Waiting for job description.")}</p>
      </section>
      <section class="card">
        <button class="primary-button" id="atsRunButton">Check ATS Match</button>
        <p class="status-text">${escapeHtml(ats.analysisStatus || "")}</p>
      </section>
      <section class="card">
        <div class="score-ring" data-score="${score === "--" ? 0 : score}">
          <div class="score-ring__value">${score}<small>/100</small></div>
        </div>
      </section>
      <section class="card">
        <h3>Skill match summary</h3>
        <div class="chips-group">
          <div><h4>Matched</h4><div class="chips">${matchedChips}</div></div>
          <div><h4>Missing</h4><div class="chips">${missingChips}</div></div>
        </div>
      </section>
      <section class="card">
        <h3>Formatting risks</h3>
        <ul>${formattingRisks}</ul>
      </section>
      <section class="card">
        <h3>Bullet quality feedback</h3>
        <ul>${bulletFeedback}</ul>
      </section>
      <section class="card">
        <h3>Suggested improvements</h3>
        <ul>${suggestions}</ul>
      </section>
      <section class="card">
        <h3>Optional rewritten bullets</h3>
        <div>${rewrites}</div>
      </section>
    `;

    const resumeTextarea = state.body.querySelector("#atsResume");
    const jobTextarea = state.body.querySelector("#atsJob");
    const uploadInput = state.body.querySelector("#atsResumeUpload");
    const autoExtractBtn = state.body.querySelector("#atsAutoExtract");
    const useSelectionBtn = state.body.querySelector("#atsUseSelection");
    const runBtn = state.body.querySelector("#atsRunButton");

    resumeTextarea.addEventListener("input", () => {
      ats.resumeText = resumeTextarea.value;
    });
    jobTextarea.addEventListener("input", () => {
      ats.jobText = jobTextarea.value;
    });

    uploadInput.addEventListener("change", (event) => handleResumeUpload(event.target.files?.[0]));
    autoExtractBtn.addEventListener("click", handleAutoExtract);
    useSelectionBtn.addEventListener("click", handleAtsSelection);
    runBtn.addEventListener("click", () => handleAtsAnalysis(resumeTextarea.value, jobTextarea.value));
    refreshScoreRing(state.body.querySelector(".score-ring"));
  };

  const handleResumeUpload = (file) => {
    const ats = state.ats;
    if (!file) {
      ats.uploadStatus = "No file selected.";
      renderAtsView();
      return;
    }
    if (file.type.includes("pdf") || file.name.toLowerCase().endsWith(".pdf")) {
      ats.uploadStatus = "PDF support coming soon — please paste text.";
      renderAtsView();
      return;
    }
    if (!file.type.includes("text") && !file.name.toLowerCase().endsWith(".txt")) {
      ats.uploadStatus = "Only .txt files are supported right now.";
      renderAtsView();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      ats.resumeText = reader.result?.toString() ?? "";
      ats.uploadStatus = `Loaded ${file.name}`;
      renderAtsView();
    };
    reader.onerror = () => {
      ats.uploadStatus = "Unable to read file. Please paste instead.";
      renderAtsView();
    };
    reader.readAsText(file);
  };

  const handleAutoExtract = () => {
    const ats = state.ats;
    ats.jobStatus = "Scanning page for job description…";
    renderAtsView();
    const result = extractJobDescription();
    if (result.text) {
      ats.jobText = result.text;
      ats.jobStatus = result.confidence
        ? "Auto-extracted from page."
        : "Copied what looked like a job post—please skim for accuracy.";
    } else {
      ats.jobStatus = "Couldn't confidently detect the job description — please paste it.";
    }
    renderAtsView();
  };

  const handleAtsSelection = () => {
    const ats = state.ats;
    const selection = getSelectedText();
    if (selection) {
      ats.jobText = selection;
      ats.jobStatus = "Using highlighted text from the page.";
    } else {
      ats.jobStatus = "No text selected — please highlight the job description.";
    }
    renderAtsView();
  };

  const handleAtsAnalysis = async (resume, job) => {
    const ats = state.ats;
    if (!resume.trim() || !job.trim()) {
      ats.analysisStatus = "Paste both resume and job description first.";
      renderAtsView();
      return;
    }

    ats.analysisStatus = "Running ATS analysis…";
    renderAtsView();

    let result;
    try {
      result = await callBackend("/ats/analyze", { resume, job });
    } catch (error) {
      console.warn("ATS backend error:", error);
      result = runATSAnalysis(resume, job);
    }

    result.score = result.score ?? 0;
    ats.lastResult = result;
    ats.analysisStatus = "Analysis complete.";
    renderAtsView();
  };

  // ---------- HELPERS ----------
  const handleGlobalKeydown = (event) => {
    if (event.key === "Escape" && state.root && state.root.getAttribute("aria-hidden") === "false") {
      closeOverlay();
    }
  };

  const trapFocus = (event) => {
    if (event.key !== "Tab") return;
    const focusable = state.shadow.querySelectorAll(
      ".overlay__panel button, .overlay__panel textarea, .overlay__panel input, .overlay__panel select, .overlay__panel [tabindex]"
    );
    const items = Array.from(focusable).filter((el) => !el.hasAttribute("disabled"));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const refreshScoreRing = (ring) => {
    if (!ring) return;
    requestAnimationFrame(() => {
      const score = Number(ring.dataset.score || 0);
      ring.style.setProperty("--score", Math.max(0, Math.min(100, score)));
    });
  };

  const getSelectedText = () => {
    const selection = window.getSelection();
    const selectionText = selection?.toString();
    if (selectionText && selectionText.trim().length) {
      return selectionText.trim();
    }
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === "INPUT" || active.tagName === "TEXTAREA") &&
      typeof active.selectionStart === "number" &&
      typeof active.selectionEnd === "number"
    ) {
      const value = active.value ?? "";
      const selected = value.slice(active.selectionStart, active.selectionEnd);
      if (selected.trim().length) {
        return selected.trim();
      }
    }
    return "";
  };

  const extractJobDescription = () => {
    const selectors = [
      "[data-test='job-description']",
      "[id*='jobDescription']",
      "[class*='job-description']",
      "[class*='jobDescription']",
      ".jobs-description__content",
      ".jobsearch-JobComponent-description",
      ".description__text",
      "main",
      "article",
    ];
    let best = { text: "", confidence: false };
    selectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((element) => {
        const text = element.innerText?.trim() ?? "";
        if (text.length > best.text.length) {
          best = {
            text,
            confidence: selector !== "main" && selector !== "article" && text.length > 400,
          };
        }
      });
    });
    if (!best.text) {
      const blocks = (document.body.innerText || "")
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter((block) => block.split(" ").length > 30);
      const largest = blocks.sort((a, b) => b.length - a.length)[0];
      if (largest) {
        best = { text: largest, confidence: false };
      }
    }
    return best;
  };

  const callBackend = async (path, body) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), BACKEND_TIMEOUT);
    try {
      const response = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.json();
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const copyToClipboard = async (textarea) => {
    if (!textarea) return;
    try {
      await navigator.clipboard.writeText(textarea.value);
      textarea.closest(".card").querySelector(".ghost-button").textContent = "Copied!";
      setTimeout(() => {
        textarea.closest(".card").querySelector(".ghost-button").textContent = "Copy";
      }, 1500);
    } catch (error) {
      console.warn("Copy failed:", error);
    }
  };

  const buildHighlightHTML = (text, highlights) => {
    if (!text) return "<p>No text available.</p>";
    if (!highlights?.length) {
      return `<p>${escapeHtml(text)}</p><p class="status-text">No risky language detected.</p>`;
    }
    const ordered = [...highlights].sort((a, b) => a.start - b.start);
    const chunks = [];
    let cursor = 0;
    ordered.forEach((item) => {
      const start = Math.max(0, Math.min(item.start ?? 0, text.length));
      const end = Math.max(start, Math.min(item.end ?? start, text.length));
      if (cursor < start) {
        chunks.push(escapeHtml(text.slice(cursor, start)));
      }
      const snippet = text.slice(start, end);
      const reason = escapeHtml(item.reason || "Flagged");
      chunks.push(
        `<span class="highlight highlight--${escapeHtml(item.category || "general")}" title="${reason}">${escapeHtml(snippet)}</span>`
      );
      cursor = end;
    });
    if (cursor < text.length) {
      chunks.push(escapeHtml(text.slice(cursor)));
    }
    return chunks.join("");
  };

  const escapeHtml = (value) => {
    if (typeof value !== "string") return "";
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

  const escapeHtmlForTextarea = (value) => {
    if (!value) return "";
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  };

  const getOverlayStyles = () => `
    :host {
      all: initial;
    }
    .overlay {
      position: fixed;
      top: 0;
      right: 0;
      width: 100vw;
      height: 100vh;
      pointer-events: none;
      z-index: 2147483647;
      font-family: "Inter", "Segoe UI", sans-serif;
    }
    .overlay__backdrop {
      position: absolute;
      inset: 0;
      background: rgba(15, 23, 42, 0.35);
      opacity: 0;
      transition: opacity 0.3s ease;
      pointer-events: none;
    }
    .overlay__panel {
      position: absolute;
      top: 0;
      right: 0;
      width: min(480px, 85vw);
      height: 100%;
      background: #ffffff;
      box-shadow: -16px 0 40px rgba(15, 23, 42, 0.15);
      transform: translateX(100%);
      transition: transform 0.3s ease;
      display: flex;
      flex-direction: column;
      pointer-events: all;
    }
    .overlay--visible .overlay__backdrop {
      opacity: 1;
    }
    .overlay--visible .overlay__panel {
      transform: translateX(0);
    }
    .overlay__header {
      padding: 20px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(15, 23, 42, 0.08);
    }
    .overlay__title {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 18px;
      font-weight: 600;
    }
    .overlay__icon {
      font-size: 22px;
    }
    .overlay__actions {
      display: flex;
      gap: 6px;
    }
    .overlay__action {
      border: none;
      background: transparent;
      font-size: 18px;
      cursor: pointer;
      padding: 6px;
      border-radius: 8px;
    }
    .overlay__action:hover,
    .overlay__action:focus-visible {
      background: rgba(15, 23, 42, 0.08);
      outline: none;
    }
    .overlay__body {
      flex: 1;
      overflow-y: auto;
      padding: 20px 24px 32px;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .overlay__body .card__title {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .card__actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .card {
      background: #ffffff;
      border-radius: 18px;
      padding: 20px;
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.08);
      border: 1px solid rgba(148, 163, 184, 0.2);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .toggle {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
      font-weight: 600;
    }
    .toggle input {
      appearance: none;
      width: 0;
      height: 0;
      position: absolute;
    }
    .toggle__track {
      width: 48px;
      height: 26px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.2);
      padding: 4px;
      display: inline-flex;
      align-items: center;
      transition: background 0.2s ease;
    }
    .toggle__thumb {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: #ffffff;
      transition: transform 0.2s ease;
      box-shadow: 0 3px 8px rgba(15, 23, 42, 0.2);
    }
    .toggle input:checked + .toggle__track {
      background: #645cff;
    }
    .toggle input:checked + .toggle__track .toggle__thumb {
      transform: translateX(20px);
    }
    textarea {
      width: 100%;
      border-radius: 14px;
      border: 1px solid rgba(15, 23, 42, 0.2);
      padding: 12px 14px;
      font-family: inherit;
      resize: vertical;
      min-height: 120px;
    }
    textarea:focus-visible {
      outline: none;
      border-color: #645cff;
      box-shadow: 0 0 0 3px rgba(100, 92, 255, 0.2);
    }
    .primary-button {
      align-self: flex-start;
      background: linear-gradient(120deg, #645cff, #7f6bff);
      color: #fff;
      border: none;
      border-radius: 16px;
      padding: 12px 22px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 12px 30px rgba(100, 92, 255, 0.3);
    }
    .primary-button:hover {
      transform: translateY(-1px);
    }
    .ghost-button {
      border: 1px solid rgba(15, 23, 42, 0.2);
      border-radius: 14px;
      background: transparent;
      padding: 8px 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .ghost-button:hover {
      border-color: #645cff;
      color: #645cff;
    }
    select,
    input[type="text"] {
      border: 1px solid rgba(15, 23, 42, 0.2);
      border-radius: 12px;
      padding: 10px 12px;
      font-family: inherit;
      font-size: 14px;
      background: #fff;
    }
    select:focus-visible,
    input[type="text"]:focus-visible {
      outline: none;
      border-color: #645cff;
      box-shadow: 0 0 0 3px rgba(100, 92, 255, 0.2);
    }
    .status-text {
      font-size: 13px;
      color: #475569;
    }
    .highlight-container {
      min-height: 120px;
      border: 1px dashed rgba(15, 23, 42, 0.2);
      border-radius: 14px;
      padding: 12px;
      line-height: 1.6;
      background: rgba(248, 250, 252, 0.8);
    }
    .highlight {
      border-radius: 6px;
      padding: 0 3px;
    }
    .highlight--overconfident {
      background: rgba(248, 113, 113, 0.25);
    }
    .highlight--vague {
      background: rgba(251, 191, 36, 0.3);
    }
    .highlight--unsupported {
      background: rgba(248, 113, 166, 0.3);
    }
    .highlight--sensitive {
      background: rgba(129, 140, 248, 0.35);
    }
    .chips-group {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .chip {
      border-radius: 999px;
      padding: 6px 12px;
      border: 1px solid rgba(15, 23, 42, 0.12);
      font-size: 13px;
    }
    .chip--matched {
      background: rgba(34, 197, 94, 0.2);
      border-color: rgba(34, 197, 94, 0.4);
    }
    .chip--missing {
      background: rgba(248, 113, 113, 0.2);
      border-color: rgba(248, 113, 113, 0.4);
    }
    .chip--empty {
      background: rgba(148, 163, 184, 0.2);
    }
    .chip--nature {
      background: rgba(14, 165, 233, 0.2);
      border-color: rgba(14, 165, 233, 0.5);
    }
    ul {
      margin: 0;
      padding-left: 18px;
      line-height: 1.6;
    }
    .score-ring {
      --score: 0;
      width: 140px;
      height: 140px;
      border-radius: 50%;
      margin: 0 auto;
      background: conic-gradient(#645cff calc(var(--score) * 1%), #e2e8f0 0);
      position: relative;
      display: grid;
      place-items: center;
    }
    .score-ring::after {
      content: "";
      position: absolute;
      width: 100px;
      height: 100px;
      border-radius: 50%;
      background: #fff;
    }
    .score-ring__value {
      position: relative;
      font-size: 34px;
      font-weight: 700;
      color: #0f172a;
      text-align: center;
    }
    .score-ring__value small {
      display: block;
      font-size: 12px;
      color: #475569;
    }
    .rewrite-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .rewrite-item {
      border: 1px solid rgba(15, 23, 42, 0.15);
      border-radius: 16px;
      padding: 12px;
      margin-top: 8px;
    }
    .rewrite-item__label {
      font-size: 12px;
      font-weight: 600;
      color: #475569;
    }
    .upload {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .risk-icon {
      margin-right: 6px;
    }
    .understand-grid {
      display: grid;
      gap: 18px;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    }
    .understand-card {
      border: 1px solid rgba(15, 23, 42, 0.12);
      border-radius: 16px;
      padding: 14px;
      background: rgba(248, 250, 252, 0.95);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.6);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .conversion-output textarea {
      min-height: 120px;
    }
    .hidden {
      display: none !important;
    }
  `;

  // ---------- TRUST ANALYZER ----------
  const ABSOLUTE_WORDS = ["always", "guaranteed", "never", "proven"];
  const VAGUE_WORDS = ["some", "many", "stuff", "things", "etc"];
  const SENSITIVE_WORDS = ["medical", "legal", "financial", "diagnosis", "investment"];
  const SUPPORT_WORDS = ["source", "study", "report", "data"];
  const CATEGORY_DEDUCTIONS = {
    overconfident: 12,
    vague: 8,
    unsupported: 15,
    sensitive: 6,
  };

  const detectTextNature = (text) => {
    const value = (text || "").trim();
    if (!value) {
      return { label: "General Informational", reason: "No text provided to classify." };
    }
    const lower = value.toLowerCase();
    const tests = [
      {
        condition: /(whereas|hereby|pursuant|hereto|shall)/,
        label: "Policy/Legal",
        reason: "Contains formal legal language such as “whereas” and “shall,” which is common in contracts or policies.",
      },
      {
        condition: /(diagnosis|symptom|treatment|dose|therapy|clinical)/,
        label: "Medical/Health",
        reason: "Mentions medical terms, suggesting it discusses health guidance or clinical context.",
      },
      {
        condition: /(api|endpoint|deploy|bug|stack|server|json|sdk|repository)/,
        label: "Technical/Documentation",
        reason: "Uses engineering terms such as API, deploy, or JSON, indicating technical documentation.",
      },
      {
        condition: /(limited time|buy now|guaranteed|offer expires|best deal|exclusive)/,
        label: "Marketing/Ad Copy",
        reason: "Contains promotional phrases that resemble marketing or advertising copy.",
      },
      {
        condition: /(according to|reported by|breaking|press release|on monday|sources say)/,
        label: "News/Article",
        reason: "Reads like a report or article referencing sources or events.",
      },
      {
        condition: /(i think|in my opinion|personally believe|i feel)/,
        label: "Opinion",
        reason: "Includes first-person opinion statements, indicating subjective commentary.",
      },
      {
        condition: /(^|\n)\s*[-•*]\s*[a-z]/,
        label: "Resume Bullet",
        reason: "Uses bullet formatting similar to resume accomplishments.",
      },
      {
        condition: /(requirements|responsibilities|qualifications|ideal candidate)/,
        label: "Job Description",
        reason: "Lists requirements or qualifications typical of job postings.",
      },
      {
        condition: /(dear|hi [a-z]+|regards,|sincerely,)/,
        label: "Email/Message",
        reason: "Looks like a message or email with greetings or sign-offs.",
      },
      {
        condition: /(#\w+|@[\w-]+|share this|like and share)/,
        label: "Social Media Post",
        reason: "Contains social cues such as hashtags or @mentions.",
      },
      {
        condition: /(study|research|methodology|hypothesis|dataset)/,
        label: "Academic",
        reason: "Contains research terminology, implying academic or research content.",
      },
    ];
    for (const test of tests) {
      if (test.condition.test(lower)) {
        return { label: test.label, reason: test.reason };
      }
    }
    return {
      label: "General Informational",
      reason: "Reads like general informational text without a specific format.",
    };
  };

  const splitIntoSentences = (text) =>
    (text || "")
      .replace(/\s+/g, " ")
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length);

  const simplifySentence = (sentence) => {
    const replacements = {
      utilize: "use",
      leverage: "use",
      commence: "start",
      mitigate: "reduce",
      facilitate: "help",
      implement: "put in place",
      demonstrate: "show",
      endeavor: "try",
      expedite: "speed up",
      optimize: "improve",
      strategic: "planned",
      synergy: "cooperation",
    };
    let output = sentence;
    Object.entries(replacements).forEach(([complex, simple]) => {
      const regex = new RegExp(`\\b${complex}\\b`, "gi");
      output = output.replace(regex, simple);
    });
    return output.replace(/leading (?:edge|edge)/gi, "modern");
  };

  const toLaymanExplanation = (text) => {
    const value = (text || "").trim();
    if (!value) return "";
    const sentences = splitIntoSentences(value);
    if (!sentences.length) return value;
    const simplified = sentences
      .map((s) => simplifySentence(s))
      .map((s) => s.replace(/\b(however|therefore|furthermore|moreover)\b/gi, ""))
      .filter((s) => s.trim().length);
    const limited = simplified.slice(0, 6);
    return limited.join(" ").trim();
  };

  const extractKeySentences = (text, max = 4) => {
    const sentences = splitIntoSentences(text);
    return sentences.filter((s) => s.length > 25).slice(0, max);
  };

  const sentenceToBullet = (sentence) => {
    if (!sentence) return "";
    const trimmed = sentence.replace(/^[-•*]\s*/, "").trim();
    const firstWord = trimmed.split(/\s+/)[0];
    if (firstWord) {
      const capitalized = firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
      return trimmed.replace(firstWord, capitalized);
    }
    return trimmed;
  };

  const runTrustLensAnalysis = (text) => {
    const normalized = text.trim();
    const lower = normalized.toLowerCase();
    const highlights = [];
    const triggered = new Set();
    let score = 100;

    const add = (category, start, end, reason) => {
      highlights.push({ start, end, category, reason });
      triggered.add(category);
      score -= CATEGORY_DEDUCTIONS[category] ?? 5;
    };

    ABSOLUTE_WORDS.forEach((word) => {
      const regex = new RegExp(`\\b${word}\\b`, "gi");
      let match;
      while ((match = regex.exec(normalized))) {
        add("overconfident", match.index, match.index + match[0].length, `Uses "${match[0]}" which can feel overly certain.`);
      }
    });
    VAGUE_WORDS.forEach((word) => {
      const regex = new RegExp(`\\b${word}\\b`, "gi");
      let match;
      while ((match = regex.exec(normalized))) {
        add("vague", match.index, match.index + match[0].length, `"${match[0]}" reads as vague.`);
      }
    });
    SENSITIVE_WORDS.forEach((word) => {
      const regex = new RegExp(`\\b${word}\\b`, "gi");
      let match;
      while ((match = regex.exec(normalized))) {
        add("sensitive", match.index, match.index + match[0].length, `Sensitive topic detected ("${match[0]}").`);
      }
    });

    const unsupportedRanges = [];
    const numberRegex = /\b\d[\d,]*(?:\.\d+)?%?\b/g;
    let numberMatch;
    while ((numberMatch = numberRegex.exec(normalized))) {
      const start = numberMatch.index;
      const end = start + numberMatch[0].length;
      const contextStart = Math.max(0, start - 60);
      const contextEnd = Math.min(normalized.length, end + 60);
      const context = lower.slice(contextStart, contextEnd);
      if (!SUPPORT_WORDS.some((word) => context.includes(word))) {
        add("unsupported", start, end, `Numeric claim "${numberMatch[0]}" lacks a cited source nearby.`);
        unsupportedRanges.push({ start, end });
      }
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const suggestions = [];
    if (triggered.has("overconfident")) suggestions.push("Soften absolutes with probability-driven language.");
    if (triggered.has("vague")) suggestions.push("Replace vague terms with concrete specifics.");
    if (triggered.has("unsupported")) suggestions.push("Pair numeric claims with sources (study, report, or data).");
    if (triggered.has("sensitive")) suggestions.push("Encourage readers to consult qualified professionals for regulated topics.");
    if (!suggestions.length) suggestions.push("Language feels balanced—keep citing trustworthy data.");
    const summary = buildSummary(score, triggered);
    const rewrite = buildRewrite(normalized, highlights, unsupportedRanges);

    const textNature = detectTextNature(normalized);
    const laymanExplanation = toLaymanExplanation(normalized);
    return {
      score,
      summary,
      highlights,
      suggestions,
      rewrite_optional: rewrite,
      text_nature: textNature,
      layman_explanation: laymanExplanation,
      conversion: { target_format: "", output: "" },
    };
  };

  const buildSummary = (score, triggered) => {
    const sentences = [`Overall trust score is ${score}/100 based on quick heuristics.`];
    if (!triggered.size) {
      sentences.push("No major risk signals detected, but citing data builds credibility.");
      return sentences.join(" ");
    }
    if (triggered.has("overconfident")) sentences.push("Absolute phrasing may read as overconfident.");
    if (triggered.has("vague")) sentences.push("Vague language can leave readers guessing about specifics.");
    if (triggered.has("unsupported")) sentences.push("Numeric claims appear without nearby sources.");
    if (triggered.has("sensitive")) sentences.push("Sensitive topics benefit from disclaimers and advice.");
    return sentences.slice(0, 4).join(" ");
  };

  const buildRewrite = (text, highlights, unsupportedRanges) => {
    const replacements = {
      always: "often",
      guaranteed: "well-positioned to",
      never: "unlikely to",
      proven: "supported",
      some: "specific",
      many: "numerous",
      stuff: "details",
      things: "factors",
      etc: "for example",
    };
    let output = text;
    Object.entries(replacements).forEach(([target, replacement]) => {
      const regex = new RegExp(`\\b${target}\\b`, "gi");
      output = output.replace(regex, (match) => matchCase(match, replacement));
    });
    if (unsupportedRanges.length) {
      output += "\n\n(Consider citing the study, report, or dataset supporting these figures.)";
    }
    if (highlights.some((h) => h.category === "sensitive")) {
      output += "\n\n(Remind readers to consult qualified professionals for regulated topics.)";
    }
    return output.trim();
  };

  const matchCase = (source, replacement) => {
    if (!source) return replacement;
    if (source === source.toUpperCase()) return replacement.toUpperCase();
    if (source[0] === source[0].toUpperCase()) {
      return replacement.charAt(0).toUpperCase() + replacement.slice(1);
    }
    return replacement;
  };

  const convertTextLocally = (text, convertTo) => {
    const content = (text || "").trim();
    if (!content) {
      return "";
    }
    const target = (convertTo || "").toLowerCase();
    if (target.includes("professional email")) {
      const body = toLaymanExplanation(content);
      return `Hi there,\n\n${body}\n\nBest regards,\n[Your Name]`;
    }
    if (target.includes("resume bullet")) {
      const bullets = extractKeySentences(content, 4);
      return bullets.map((sentence) => `• ${sentenceToBullet(sentence)}`).join("\n");
    }
    if (target.includes("short summary")) {
      const highlights = extractKeySentences(content, 3);
      if (!highlights.length) {
        highlights.push(toLaymanExplanation(content));
      }
      return highlights.map((point, index) => `${index + 1}. ${sentenceToBullet(point)}`).join("\n");
    }
    if (target.includes("action item")) {
      const actions = extractKeySentences(content, 4);
      return actions
        .map((sentence) => sentenceToBullet(sentence))
        .map((item) => `- ${item.replace(/^I\s+/i, "").replace(/^We\s+/i, "")}`)
        .join("\n");
    }
    if (target.includes("linkedin")) {
      const ideas = extractKeySentences(content, 3);
      const intro = "Here’s the key takeaway:";
      const outro = "What stands out to you?";
      const bullets = ideas.map((idea) => `- ${sentenceToBullet(idea)}`).join("\n");
      return `${intro}\n${bullets}\n\n${outro}`;
    }
    if (target.includes("clean rewrite")) {
      return buildRewrite(content, [], []);
    }
    if (target.includes("simpler explanation")) {
      return toLaymanExplanation(content);
    }
    return toLaymanExplanation(content);
  };

  // ---------- ATS ANALYZER ----------
  const SKILL_DICTIONARY = [
    "sql",
    "python",
    "tableau",
    "power bi",
    "excel",
    "airflow",
    "dbt",
    "spark",
    "aws",
    "gcp",
    "azure",
    "fastapi",
    "docker",
    "kubernetes",
    "javascript",
    "react",
    "node",
    "java",
    "salesforce",
    "figma",
  ];
  const STOPWORDS = new Set([
    "the",
    "and",
    "with",
    "for",
    "that",
    "this",
    "from",
    "your",
    "our",
    "their",
    "will",
    "are",
    "you",
    "but",
    "about",
    "who",
    "what",
    "when",
    "where",
    "how",
    "they",
    "them",
    "into",
    "across",
    "able",
    "have",
    "has",
    "had",
    "can",
    "on",
    "in",
    "to",
    "of",
    "is",
    "be",
    "as",
    "or",
    "it",
    "an",
  ]);
  const VERB_STARTERS = [
    "built",
    "led",
    "developed",
    "created",
    "managed",
    "optimized",
    "improved",
    "reduced",
    "launched",
    "owned",
    "designed",
    "drove",
    "implemented",
    "coordinated",
    "delivered",
    "enhanced",
    "supported",
    "automated",
  ];
  const VERB_UPGRADES = {
    worked: "Delivered",
    responsible: "Owned",
    helped: "Supported",
    helpedto: "Supported",
    did: "Executed",
    manage: "Managed",
    managed: "Managed",
    organized: "Coordinated",
    created: "Created",
    assisted: "Supported",
    built: "Built",
    maintained: "Maintained",
  };

  const runATSAnalysis = (resume, job) => {
    const resumeLower = resume.toLowerCase();
    const jobLower = job.toLowerCase();
    const jdKeywords = getJobKeywords(jobLower);
    const matched = jdKeywords.filter((keyword) => resumeLower.includes(keyword));
    const missing = jdKeywords.filter((keyword) => !resumeLower.includes(keyword));
    const formatting = detectFormattingRisks(resume);
    const bullets = extractBullets(resume);
    const bulletFeedback = analyzeBullets(bullets);
    const suggestions = buildSuggestions(matched, missing, formatting, bulletFeedback);
    const rewrites = buildRewrites(bullets, jdKeywords);
    const baseScore = jdKeywords.length ? Math.round((matched.length / jdKeywords.length) * 100) : 100;
    const deduction = formatting.length * 5;
    const score = Math.max(0, Math.min(100, baseScore - deduction));
    return {
      score,
      matched_skills: matched,
      missing_skills: missing,
      formatting_risks: formatting,
      bullet_feedback: bulletFeedback,
      suggestions,
      rewritten_bullets_optional: rewrites,
    };
  };

  const getJobKeywords = (jobLower) => {
    const keywords = new Set();
    SKILL_DICTIONARY.forEach((skill) => {
      if (jobLower.includes(skill)) keywords.add(skill);
    });
    const tokens = jobLower.split(/[^a-z0-9\+]+/gi).filter(Boolean);
    const counts = {};
    tokens.forEach((token) => {
      if (token.length < 4 || STOPWORDS.has(token)) return;
      counts[token] = (counts[token] || 0) + 1;
    });
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .forEach(([word]) => keywords.add(word));
    return Array.from(keywords);
  };

  const detectFormattingRisks = (resume) => {
    const checks = [
      { regex: /\|/, type: "pipes", message: "Vertical pipes can confuse parsing. Use tabs or spaces." },
      {
        regex: / {3,}/,
        type: "alignment",
        message: "Multiple spaces detected for alignment. ATS bots prefer simple spacing.",
      },
      { regex: /table/i, type: "table", message: "Mentions of tables suggest multi-column layouts." },
      { regex: /two columns?/i, type: "columns", message: "Two-column layouts can hide content for ATS systems." },
      { regex: /image|graphic/i, type: "media", message: "Images/graphics are ignored by ATS bots." },
      { regex: /https?:\/\//i, type: "urls", message: "Ensure links support content rather than replacing details." },
    ];
    const risks = [];
    checks.forEach((check) => {
      if (check.regex.test(resume)) {
        risks.push({ type: check.type, message: check.message });
      }
    });
    return risks;
  };

  const extractBullets = (text) =>
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[-•*]/.test(line));

  const analyzeBullets = (bullets) => {
    if (!bullets.length) {
      return [
        {
          issue: "No bullet formatting detected",
          example: "Consider using bullet points for experiences.",
          fix: "Break large paragraphs into concise bullets with strong verbs.",
        },
      ];
    }
    const feedback = [];
    const firstWords = {};
    bullets.forEach((bullet) => {
      const clean = bullet.replace(/^[-•*]\s*/, "").trim();
      const first = clean.split(/\s+/)[0]?.toLowerCase() ?? "";
      if (first) {
        firstWords[first] = (firstWords[first] || 0) + 1;
      }
      if (clean.length > 220) {
        feedback.push({
          issue: "Bullet feels long",
          example: `${clean.slice(0, 90)}…`,
          fix: "Split into two concise bullets with distinct outcomes.",
        });
      }
      if (!VERB_STARTERS.includes(first)) {
        feedback.push({
          issue: "Bullet could start with an action verb",
          example: `${clean.slice(0, 90)}…`,
          fix: "Lead with verbs such as Designed, Led, or Built to clarify ownership.",
        });
      }
    });
    Object.entries(firstWords)
      .filter(([, count]) => count >= 3)
      .forEach(([word, count]) => {
        feedback.push({
          issue: "Repeated bullet starter",
          example: `"${word}" appears in ${count} bullets.`,
          fix: "Vary verbs to showcase range (e.g., Launched, Directed, Partnered).",
        });
      });
    return feedback;
  };

  const buildSuggestions = (matched, missing, formatting, bulletFeedback) => {
    const suggestions = [];
    if (missing.length) {
      suggestions.push(`Missing ${missing.length} job-aligned keywords: ${missing.slice(0, 5).join(", ")}.`);
    }
    if (!missing.length && matched.length) {
      suggestions.push("Great coverage of core keywords—keep tailoring for each role.");
    }
    if (formatting.length) {
      suggestions.push("Tidy formatting to avoid ATS parsing traps (remove columns, tables, or pipes).");
    }
    if (bulletFeedback.some((fb) => fb.issue.toLowerCase().includes("action verb"))) {
      suggestions.push("Lead each bullet with a crisp action verb and quantify impact when allowed.");
    }
    if (!suggestions.length) {
      suggestions.push("Resume looks ATS-friendly. Continue customizing the summary per job.");
    }
    return suggestions;
  };

  const buildRewrites = (bullets, keywords) => {
    if (!bullets.length) return [];
    const keywordSet = new Set(keywords.map((k) => k.toLowerCase()));
    const rewrites = [];
    bullets.slice(0, 5).forEach((bullet) => {
      const rewrite = rewriteBullet(bullet, keywordSet);
      if (rewrite) {
        rewrites.push({ original: bullet, rewrite });
      }
    });
    return rewrites;
  };

  const rewriteBullet = (bullet, keywordSet) => {
    const clean = bullet.replace(/^[-•*]\s*/, "").trim();
    if (!clean) return null;
    const words = clean.split(/\s+/);
    if (!words.length) return null;
    const first = words[0].toLowerCase();
    const improved = VERB_UPGRADES[first] || first.charAt(0).toUpperCase() + first.slice(1);
    const remainder = words.slice(1).join(" ");
    let rewritten = `${improved} ${remainder}`.trim();
    const lowerRewrite = rewritten.toLowerCase();
    keywordSet.forEach((keyword) => {
      if (clean.toLowerCase().includes(keyword) && !lowerRewrite.includes(keyword)) {
        rewritten += ` (${keyword})`;
      }
    });
    return `- ${rewritten}`;
  };

  // ---------- MESSAGE HANDLER ----------
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.source !== CHANNEL) return;
    if (event.data.type === "OPEN_OVERLAY") {
      openOverlay(event.data.mode);
    }
  });

  window.__LLM_ATS_OVERLAY__ = { openOverlay };
})();
