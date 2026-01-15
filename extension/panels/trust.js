const BACKEND_BASE_URL = "http://127.0.0.1:8000";
const BACKEND_TIMEOUT = 1200;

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

const suggestionCopy = {
  overconfident: "Use probability-driven or contextual language instead of absolutes.",
  vague: "Replace vague terms with concrete specifics or measurable details.",
  unsupported: "Cite the study, report, or dataset behind numerical claims.",
  sensitive: "Encourage readers to consult a qualified professional for sensitive topics.",
};

const state = {
  useSelection: true,
  selectionText: "",
  manualEdited: false,
  lastAnalyzedText: "",
  analysis: null,
};

const isEligibleTab = (tab) =>
  Boolean(
    tab?.id &&
      tab.url &&
      /^https?:/i.test(tab.url) &&
      !tab.url.startsWith("chrome-extension://")
  );

const pickMostRecentTab = (tabs = []) => {
  const eligible = tabs.filter(isEligibleTab);
  if (!eligible.length) {
    return undefined;
  }
  return eligible.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
};

const injectSelection = (tabId, onSuccess, onFailure) => {
  chrome.scripting.executeScript(
    {
      target: { tabId },
      func: () => window.getSelection()?.toString() ?? "",
    },
    (results) => {
      if (chrome.runtime.lastError || !Array.isArray(results)) {
        onFailure();
        return;
      }
      const text = results[0]?.result?.trim() ?? "";
      onSuccess(text);
    }
  );
};

document.addEventListener("DOMContentLoaded", () => {
  const selectionToggle = document.getElementById("selectionToggle");
  const selectionStatus = document.getElementById("selectionStatus");
  const manualText = document.getElementById("manualText");
  const analyzeButton = document.getElementById("analyzeButton");
  const analysisStatus = document.getElementById("analysisStatus");
  const scoreRing = document.getElementById("scoreRing");
  const scoreValue = document.getElementById("scoreValue");
  const summaryText = document.getElementById("summaryText");
  const highlightContainer = document.getElementById("highlightContainer");
  const suggestionsList = document.getElementById("suggestionsList");
  const rewriteText = document.getElementById("rewriteText");
  const copyRewriteButton = document.getElementById("copyRewrite");

  const setSelectionStatus = (message, warning = false) => {
    selectionStatus.textContent = message;
    selectionStatus.classList.toggle("warning", warning);
  };

  const fetchSelection = () => {
    if (!state.useSelection || !chrome || !chrome.tabs) {
      return;
    }
    setSelectionStatus("Looking for highlighted text…");
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const targetTab = pickMostRecentTab(tabs);
      if (!targetTab?.id) {
        setSelectionStatus("Select text on a regular page, then reopen Trust Lens.", true);
        state.selectionText = "";
        return;
      }

      const handleText = (text) => {
        state.selectionText = text;
        if (text) {
          setSelectionStatus("Using highlighted text from the page.");
          if (!state.manualEdited) {
            manualText.value = text;
          }
        } else {
          setSelectionStatus("No highlighted text detected. Paste content below.", true);
        }
      };

      chrome.tabs.sendMessage(
        targetTab.id,
        { type: "GET_SELECTED_TEXT" },
        (response) => {
          if (chrome.runtime.lastError) {
            console.warn(chrome.runtime.lastError.message);
            injectSelection(
              targetTab.id,
              handleText,
              () => {
                setSelectionStatus("Unable to read selection. Paste text below.", true);
                state.selectionText = "";
              }
            );
            return;
          }
          handleText(response?.text?.trim() ?? "");
        }
      );
    });
  };

  selectionToggle.addEventListener("change", () => {
    state.useSelection = selectionToggle.checked;
    if (state.useSelection) {
      fetchSelection();
    } else {
      setSelectionStatus("Selection disabled. Paste or edit text below.", true);
    }
  });

  manualText.addEventListener("input", () => {
    state.manualEdited = true;
  });

  const handleAnalyze = async () => {
    const baseText =
      state.useSelection && state.selectionText.trim()
        ? state.selectionText
        : manualText.value;
    const text = baseText.trim();

    if (!text) {
      analysisStatus.textContent = "Add or select text before running Trust Lens.";
      return;
    }

    analysisStatus.textContent = "Contacting backend analysis…";
    let result;
    try {
      result = await callTrustBackend(text);
      analysisStatus.textContent = "Backend analysis complete.";
    } catch (error) {
      console.warn("Trust backend unavailable, falling back:", error);
      analysisStatus.textContent = "Backend unavailable. Using local analysis.";
      result = runTrustLensAnalysis(text);
    }

    state.analysis = result;
    state.lastAnalyzedText = text;
    updateScore(result.score);
    summaryText.textContent = result.summary;
    renderHighlights(text, result.highlights);
    renderSuggestions(result.suggestions);
    rewriteText.value = result.rewrite_optional || "No rewrite available.";
  };

  const updateScore = (score) => {
    scoreRing.classList.remove("animate");
    // Trigger reflow to replay animation
    void scoreRing.offsetWidth;
    scoreRing.style.setProperty("--score", Math.max(0, Math.min(100, score)));
    scoreValue.textContent = score.toString();
    scoreRing.classList.add("animate");
  };

  const renderHighlights = (text, highlights) => {
    const trimmed = text.trim();
    if (!trimmed) {
      highlightContainer.innerHTML = "<p>Provide text to see highlights.</p>";
      return;
    }

    if (!highlights?.length) {
      highlightContainer.innerHTML = `<p>${escapeHtml(
        trimmed
      )}</p><p class="body-text">No risky language detected.</p>`;
      return;
    }

    const ordered = [...highlights].sort((a, b) => a.start - b.start);
    const chunks = [];
    let cursor = 0;

    ordered.forEach((item) => {
      const safeStart = Math.max(0, Math.min(item.start, trimmed.length));
      const safeEnd = Math.max(safeStart, Math.min(item.end, trimmed.length));
      if (cursor < safeStart) {
        chunks.push(escapeHtml(trimmed.slice(cursor, safeStart)));
      }
      const span = `<span class="highlight highlight--${item.category}" title="${escapeHtml(
        item.reason
      )}">${escapeHtml(trimmed.slice(safeStart, safeEnd))}</span>`;
      chunks.push(span);
      cursor = safeEnd;
    });

    if (cursor < trimmed.length) {
      chunks.push(escapeHtml(trimmed.slice(cursor)));
    }

    highlightContainer.innerHTML = chunks.join("");
  };

  const renderSuggestions = (suggestions) => {
    suggestionsList.innerHTML = "";
    if (!suggestions?.length) {
      const item = document.createElement("li");
      item.textContent = "No major risks detected. Continue to cite and fact-check.";
      suggestionsList.appendChild(item);
      return;
    }

    suggestions.forEach((tip) => {
      const li = document.createElement("li");
      li.textContent = tip;
      suggestionsList.appendChild(li);
    });
  };

  analyzeButton.addEventListener("click", handleAnalyze);

  copyRewriteButton.addEventListener("click", async () => {
    const value = rewriteText.value.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      copyRewriteButton.textContent = "Copied!";
      setTimeout(() => {
        copyRewriteButton.textContent = "Copy";
      }, 1500);
    } catch (error) {
      console.warn("Unable to copy rewrite", error);
      copyRewriteButton.textContent = "Copy failed";
      setTimeout(() => {
        copyRewriteButton.textContent = "Copy";
      }, 1500);
    }
  });

  fetchSelection();
});

async function callTrustBackend(text) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BACKEND_TIMEOUT);
  try {
    const response = await fetch(`${BACKEND_BASE_URL}/trust/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeoutId);
  }
}

function runTrustLensAnalysis(text) {
  const normalized = text.trim();
  if (!normalized) {
    return {
      score: 100,
      summary: "No text provided.",
      highlights: [],
      suggestions: [],
      rewrite_optional: "",
    };
  }

  const lower = normalized.toLowerCase();
  const highlights = [];
  const triggered = new Set();
  let score = 100;

  const applyPenalty = (category, start, end, reason) => {
    highlights.push({ start, end, category, reason });
    triggered.add(category);
    score -= CATEGORY_DEDUCTIONS[category] ?? 5;
  };

  ABSOLUTE_WORDS.forEach((word) => {
    const regex = new RegExp(`\\b${word}\\b`, "gi");
    let match;
    while ((match = regex.exec(normalized))) {
      applyPenalty(
        "overconfident",
        match.index,
        match.index + match[0].length,
        `Uses "${match[0]}" which can feel overly certain.`
      );
    }
  });

  VAGUE_WORDS.forEach((word) => {
    const regex = new RegExp(`\\b${word}\\b`, "gi");
    let match;
    while ((match = regex.exec(normalized))) {
      applyPenalty(
        "vague",
        match.index,
        match.index + match[0].length,
        `The word "${match[0]}" feels vague.`
      );
    }
  });

  SENSITIVE_WORDS.forEach((word) => {
    const regex = new RegExp(`\\b${word}\\b`, "gi");
    let match;
    while ((match = regex.exec(normalized))) {
      applyPenalty(
        "sensitive",
        match.index,
        match.index + match[0].length,
        `Sensitive topic detected ("${match[0]}"). Encourage careful handling.`
      );
    }
  });

  const unsupportedRanges = [];
  const numberRegex = /\b\d[\d,]*(?:\.\d+)?%?\b/g;
  let numberMatch;
  while ((numberMatch = numberRegex.exec(normalized))) {
    const start = numberMatch.index;
    const end = start + numberMatch[0].length;
    const windowStart = Math.max(0, start - 60);
    const windowEnd = Math.min(normalized.length, end + 60);
    const context = lower.slice(windowStart, windowEnd);
    const hasSupport = SUPPORT_WORDS.some((word) => context.includes(word));
    if (!hasSupport) {
      applyPenalty(
        "unsupported",
        start,
        end,
        `Numeric claim "${numberMatch[0]}" lacks a cited source nearby.`
      );
      unsupportedRanges.push({ start, end });
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  const suggestions = Array.from(triggered).map(
    (category) => suggestionCopy[category]
  );

  if (!suggestions.length) {
    suggestions.push("Language feels balanced. Keep citing your sources.");
  }

  const summary = buildSummary(score, triggered);
  const rewrite_optional = buildRewrite(normalized, highlights, unsupportedRanges);

  return {
    score,
    summary,
    highlights,
    suggestions,
    rewrite_optional,
  };
}

function buildSummary(score, triggered) {
  const sentences = [
    `Overall trust score is ${score}/100, based on lightweight heuristics.`,
  ];

  if (!triggered.size) {
    sentences.push(
      "No major risk signals were detected, but consider citing data whenever you can."
    );
    return sentences.join(" ");
  }

  if (triggered.has("overconfident")) {
    sentences.push("Absolute phrasing may read as overconfident or unrealistic.");
  }
  if (triggered.has("vague")) {
    sentences.push("Some language is vague, which can make intent harder to trust.");
  }
  if (triggered.has("unsupported")) {
    sentences.push("Numeric claims appear without nearby sources.");
  }
  if (triggered.has("sensitive")) {
    sentences.push("Sensitive domains deserve extra disclaimers or professional guidance.");
  }

  return sentences.slice(0, 4).join(" ");
}

function buildRewrite(text, highlights, unsupportedRanges) {
  let output = text;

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

  Object.entries(replacements).forEach(([target, replacement]) => {
    const regex = new RegExp(`\\b${target}\\b`, "gi");
    output = output.replace(regex, (match) =>
      matchCase(match, replacement)
    );
  });

  if (unsupportedRanges.length) {
    output += "\n\n(Consider citing the study, report, or dataset supporting these figures.)";
  }

  if (highlights.some((h) => h.category === "sensitive")) {
    output += "\n\n(Remind readers to consult qualified professionals for regulated topics.)";
  }

  return output.trim();
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function matchCase(source, replacement) {
  if (!source) return replacement;
  const isUpper = source === source.toUpperCase();
  const isCapitalized =
    source[0] === source[0].toUpperCase() && source.slice(1) === source.slice(1).toLowerCase();

  if (isUpper) return replacement.toUpperCase();
  if (isCapitalized) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}
