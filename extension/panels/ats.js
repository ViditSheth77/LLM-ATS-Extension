const BACKEND_BASE_URL = "http://127.0.0.1:8000";
const BACKEND_TIMEOUT = 1200;

const JOB_EXTRACT_SELECTORS = [
  "[data-test='job-description']",
  "[id*='jobDescription']",
  ".jobs-description__content",
  ".jobsearch-JobComponent-description",
  ".description__text",
  "article",
  "main",
];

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
  "able",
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

const isEligibleTab = (tab) =>
  Boolean(
    tab?.id &&
      tab.url &&
      /^https?:/i.test(tab.url) &&
      !tab.url.startsWith("chrome-extension://")
  );

const pickMostRecentTab = (tabs = []) => {
  const eligible = tabs.filter(isEligibleTab);
  if (!eligible.length) return undefined;
  return eligible.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
};

const injectJobExtraction = (tabId, onSuccess, onFailure) => {
  chrome.scripting.executeScript(
    {
      target: { tabId },
      func: (selectors) => {
        let best = { text: "", confidence: false };
        selectors.forEach((selector) => {
          document.querySelectorAll(selector).forEach((element) => {
            const text = element.innerText?.trim() ?? "";
            if (text.length > best.text.length) {
              best = {
                text,
                confidence:
                  selector !== "main" && selector !== "article" && text.length > 400,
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
      },
      args: [JOB_EXTRACT_SELECTORS],
    },
    (results) => {
      if (chrome.runtime.lastError || !Array.isArray(results)) {
        onFailure();
        return;
      }
      const payload = results[0]?.result;
      onSuccess(payload?.text?.trim() ?? "", payload?.confidence ?? false);
    }
  );
};

document.addEventListener("DOMContentLoaded", () => {
  const resumeText = document.getElementById("resumeText");
  const resumeFile = document.getElementById("resumeFile");
  const resumeUploadStatus = document.getElementById("resumeUploadStatus");
  const jobText = document.getElementById("jobText");
  const jobStatus = document.getElementById("jobStatus");
  const analyzeButton = document.getElementById("atsAnalyzeButton");
  const atsStatus = document.getElementById("atsStatus");
  const scoreRing = document.getElementById("atsScoreRing");
  const scoreValue = document.getElementById("atsScoreValue");
  const matchedChips = document.getElementById("matchedChips");
  const missingChips = document.getElementById("missingChips");
  const formattingRisks = document.getElementById("formattingRisks");
  const bulletFeedback = document.getElementById("bulletFeedback");
  const suggestionsList = document.getElementById("atsSuggestions");
  const rewrittenBullets = document.getElementById("rewrittenBullets");
  const autoExtractButton = document.getElementById("autoExtractButton");

  resumeFile.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) {
      resumeUploadStatus.textContent = "No file selected.";
      return;
    }

    if (/pdf/i.test(file.type) || file.name.toLowerCase().endsWith(".pdf")) {
      resumeUploadStatus.textContent =
        "PDF support coming soon—please paste the text manually.";
      resumeFile.value = "";
      return;
    }

    if (!/text|plain/i.test(file.type) && !file.name.toLowerCase().endsWith(".txt")) {
      resumeUploadStatus.textContent = "Only .txt files are supported right now.";
      resumeFile.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const contents = reader.result?.toString() ?? "";
      resumeText.value = contents;
      resumeUploadStatus.textContent = `Loaded ${file.name}`;
    };
    reader.onerror = () => {
      resumeUploadStatus.textContent = "Unable to read file. Please paste instead.";
    };
    reader.readAsText(file);
  });

  autoExtractButton.addEventListener("click", () => {
    jobStatus.textContent = "Scanning page for job description…";
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const targetTab = pickMostRecentTab(tabs);
      if (!targetTab?.id) {
        jobStatus.textContent = "Select a job posting tab before opening this checker.";
        return;
      }

      const applyResult = (text, confidence) => {
        if (text) {
          jobText.value = text;
          jobStatus.textContent = confidence
            ? "Auto-extracted from page."
            : "Copied what looked like a job post—please skim for accuracy.";
        } else {
          jobStatus.textContent = "Could not find a job description. Paste manually.";
        }
      };

      chrome.tabs.sendMessage(targetTab.id, { type: "GET_JOB_DESCRIPTION" }, (response) => {
        if (chrome.runtime.lastError) {
          console.warn(chrome.runtime.lastError.message);
          injectJobExtraction(
            targetTab.id,
            (text, confidence) => applyResult(text, confidence),
            () => {
              jobStatus.textContent = "Auto-extract unavailable on this page. Paste manually.";
            }
          );
          return;
        }
        applyResult(response?.text?.trim() ?? "", Boolean(response?.confidence));
      });
    });
  });

  analyzeButton.addEventListener("click", async () => {
    const resumeValue = resumeText.value.trim();
    const jobValue = jobText.value.trim();

    if (!resumeValue) {
      atsStatus.textContent = "Paste resume text or upload a .txt file.";
      return;
    }
    if (!jobValue) {
      atsStatus.textContent = "Paste the job description or auto-extract from the page.";
      return;
    }

    atsStatus.textContent = "Contacting backend for ATS analysis…";
    let result;
    try {
      result = await callATSBackend(resumeValue, jobValue);
      atsStatus.textContent = "Backend ATS analysis complete.";
    } catch (error) {
      console.warn("ATS backend unavailable, falling back:", error);
      atsStatus.textContent = "Backend unavailable. Using local analysis.";
      result = runATSAnalysis(resumeValue, jobValue);
    }

    updateScore(scoreRing, scoreValue, result.score);
    renderChips(matchedChips, result.matched_skills, "matched");
    renderChips(missingChips, result.missing_skills, "missing");
    renderFormattingRisks(formattingRisks, result.formatting_risks);
    renderFeedbackList(bulletFeedback, result.bullet_feedback, (item) => {
      return `<strong>${escapeHtml(item.issue)}:</strong> ${escapeHtml(
        item.example
      )}<br/><span class="status-text">${escapeHtml(item.fix)}</span>`;
    });
    renderFeedbackList(suggestionsList, result.suggestions.map((text) => ({ text })), (item) =>
      escapeHtml(item.text)
    );
    renderRewrites(rewrittenBullets, result.rewritten_bullets_optional);
  });
});

async function callATSBackend(resume, job) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BACKEND_TIMEOUT);
  try {
    const response = await fetch(`${BACKEND_BASE_URL}/ats/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume, job }),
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

function runATSAnalysis(resumeText, jobText) {
  const resumeLower = resumeText.toLowerCase();
  const jobLower = jobText.toLowerCase();
  const jdKeywords = getJobKeywords(jobLower);

  const matched = [];
  const missing = [];

  jdKeywords.forEach((keyword) => {
    if (resumeLower.includes(keyword)) {
      matched.push(keyword);
    } else {
      missing.push(keyword);
    }
  });

  const formatting = detectFormattingRisks(resumeText);
  const bullets = extractBullets(resumeText);
  const bulletFeedback = analyzeBullets(bullets);
  const suggestions = buildSuggestions(matched, missing, formatting, bulletFeedback);
  const rewrites = buildRewrites(bullets, jdKeywords);

  const baseScore =
    jdKeywords.length > 0 ? Math.round((matched.length / jdKeywords.length) * 100) : 100;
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
}

function getJobKeywords(jobLower) {
  const keywordsSet = new Set(SKILL_DICTIONARY);

  SKILL_DICTIONARY.forEach((skill) => {
    if (jobLower.includes(skill)) {
      keywordsSet.add(skill);
    }
  });

  const tokens = jobLower.split(/[^a-z0-9\+]+/gi).filter(Boolean);
  const counts = {};

  tokens.forEach((token) => {
    if (token.length < 4 || STOPWORDS.has(token)) return;
    counts[token] = (counts[token] || 0) + 1;
  });

  Object.entries(counts)
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .forEach(([word]) => keywordsSet.add(word));

  return Array.from(keywordsSet);
}

function detectFormattingRisks(text) {
  const risks = [];
  const checks = [
    { regex: /\|/, type: "pipes", message: "Vertical pipes can confuse parsing. Use tabs or spaces." },
    {
      regex: / {3,}/,
      type: "alignment",
      message: "Detected multiple spaces used for alignment. ATS prefers simple spacing.",
    },
    { regex: /table/i, type: "table", message: "Mentions of tables may indicate multi-column layouts." },
    { regex: /two columns?/i, type: "columns", message: "Two-column layouts can hide content in ATS systems." },
    { regex: /image|graphic/i, type: "media", message: "Images/graphics are ignored by ATS bots." },
    { regex: /https?:\/\//i, type: "urls", message: "Too many URLs may distract from keywords." },
  ];

  checks.forEach((check) => {
    if (check.regex.test(text)) {
      risks.push({ type: check.type, message: check.message });
    }
  });

  return risks;
}

function extractBullets(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-•*]/.test(line));
}

function analyzeBullets(bullets) {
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
    const firstWord = clean.split(/\s+/)[0]?.toLowerCase() ?? "";
    if (firstWord) {
      firstWords[firstWord] = (firstWords[firstWord] || 0) + 1;
    }

    if (clean.length > 220) {
      feedback.push({
        issue: "Bullet feels long",
        example: clean.slice(0, 90) + "…",
        fix: "Try splitting this into two shorter bullets with distinct outcomes.",
      });
    }

    if (!VERB_STARTERS.includes(firstWord)) {
      feedback.push({
        issue: "Bullet could start with an action verb",
        example: clean.slice(0, 90) + "…",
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
        fix: "Vary the verbs to showcase range (e.g., Launched, Directed, Partnered).",
      });
    });

  return feedback;
}

function buildSuggestions(matched, missing, formatting, bulletFeedback) {
  const suggestions = [];
  if (missing.length) {
    suggestions.push(`We could not find ${missing.length} key terms from the job: ${missing.slice(0, 5).join(", ")}.`);
  }
  if (!missing.length && matched.length) {
    suggestions.push("Great coverage of core keywords—keep tailoring resume summaries for each role.");
  }
  if (formatting.length) {
    suggestions.push("Tweak formatting to avoid ATS parsing traps (remove columns, tables, or pipes).");
  }
  if (bulletFeedback.some((f) => f.issue.includes("action verb"))) {
    suggestions.push("Lead each bullet with a crisp action verb and quantify when possible.");
  }
  if (!suggestions.length) {
    suggestions.push("Resume looks ATS-friendly. Continue to customize the summary per application.");
  }
  return suggestions;
}

function buildRewrites(bullets, keywords) {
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
}

function rewriteBullet(bullet, keywordSet) {
  const clean = bullet.replace(/^[-•*]\s*/, "").trim();
  if (!clean) return null;

  const words = clean.split(/\s+/);
  if (!words.length) return null;

  const firstWordRaw = words[0];
  const firstWord = firstWordRaw.toLowerCase();
  const improvedVerb = VERB_UPGRADES[firstWord] || capitalize(firstWordRaw);
  const remainder = clean.replace(new RegExp(`^${escapeReg(firstWordRaw)}\\s*`, "i"), "");

  let rewritten = `${improvedVerb} ${remainder}`.trim();

  keywordSet.forEach((keyword) => {
    if (clean.toLowerCase().includes(keyword) && !rewritten.toLowerCase().includes(keyword)) {
      rewritten += ` (${keyword})`;
    }
  });

  return `- ${rewritten}`;
}

function updateScore(ring, valueEl, score) {
  ring.classList.remove("animate");
  void ring.offsetWidth;
  ring.style.setProperty("--score", Math.max(0, Math.min(100, score)));
  valueEl.textContent = score.toString();
  ring.classList.add("animate");
}

function renderChips(container, items, type) {
  container.innerHTML = "";
  if (!items.length) {
    const span = document.createElement("span");
    span.className = "chip chip--empty";
    span.textContent = "Nothing to show yet.";
    container.appendChild(span);
    return;
  }

  items.forEach((item) => {
    const chip = document.createElement("span");
    chip.className = `chip chip--${type}`;
    chip.textContent = item;
    container.appendChild(chip);
  });
}

function renderFormattingRisks(listEl, risks) {
  listEl.innerHTML = "";
  if (!risks.length) {
    const li = document.createElement("li");
    li.className = "risk-list__item";
    li.innerHTML = '<span class="risk-list__icon">✅</span><span>No formatting hazards detected.</span>';
    listEl.appendChild(li);
    return;
  }

  risks.forEach((risk) => {
    const li = document.createElement("li");
    li.className = "risk-list__item";
    li.innerHTML = `<span class="risk-list__icon">⚠️</span><div><strong>${escapeHtml(
      risk.type
    )}:</strong> ${escapeHtml(risk.message)}</div>`;
    listEl.appendChild(li);
  });
}

function renderFeedbackList(container, items, template) {
  container.innerHTML = "";
  if (!items.length) {
    const li = document.createElement("li");
    li.textContent = "No items to display.";
    container.appendChild(li);
    return;
  }

  items.forEach((item) => {
    const li = document.createElement("li");
    li.innerHTML = template(item);
    container.appendChild(li);
  });
}

function renderRewrites(container, rewrites) {
  container.innerHTML = "";
  if (!rewrites.length) {
    const p = document.createElement("p");
    p.textContent = "No rewritten bullets. Add bullet formatting to get style suggestions.";
    container.appendChild(p);
    return;
  }

  rewrites.forEach((entry) => {
    const wrapper = document.createElement("div");
    wrapper.className = "rewrite-item";

    const originalLabel = document.createElement("div");
    originalLabel.className = "rewrite-item__label";
    originalLabel.textContent = "Original";
    const originalText = document.createElement("p");
    originalText.textContent = entry.original;

    const rewriteLabel = document.createElement("div");
    rewriteLabel.className = "rewrite-item__label";
    rewriteLabel.textContent = "Rewrite";
    const rewriteParagraph = document.createElement("p");
    rewriteParagraph.textContent = entry.rewrite;

    wrapper.append(originalLabel, originalText, rewriteLabel, rewriteParagraph);
    container.appendChild(wrapper);
  });
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function capitalize(word) {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function escapeReg(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
