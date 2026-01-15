from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, List, Optional

import httpx
import orjson
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

load_dotenv()


class TrustRequest(BaseModel):
  text: str


class ATSRequest(BaseModel):
  resume: str
  job: str


OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "deepseek-v3")
OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL", "").rstrip("/")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "")


app = FastAPI(title="LLM Trust Lens + ATS Checker API", version="0.3.0")
app.add_middleware(
  CORSMiddleware,
  allow_origins=["*"],
  allow_credentials=True,
  allow_methods=["*"],
  allow_headers=["*"],
)


@app.post("/trust/analyze")
async def analyze_trust(payload: TrustRequest):
  text = (payload.text or "").strip()
  if not text:
    return {
      "score": 100,
      "summary": "No text provided.",
      "highlights": [],
      "suggestions": [],
      "rewrite_optional": "",
    }

  llm_result = await run_trust_with_llm(text)
  if llm_result:
    return llm_result

  return run_trust_rules(text)


@app.post("/ats/analyze")
async def analyze_ats(payload: ATSRequest):
  resume = (payload.resume or "").strip()
  job = (payload.job or "").strip()

  if not resume or not job:
    return {
      "score": 0,
      "matched_skills": [],
      "missing_skills": [],
      "formatting_risks": [],
      "bullet_feedback": [
        {
          "issue": "Resume or job description missing",
          "example": "Provide text for both resume and job description.",
          "fix": "Paste both fields or retry the auto-extract helper.",
        }
      ],
      "suggestions": ["Paste both resume and job description to run the check."],
      "rewritten_bullets_optional": [],
    }

  llm_result = await run_ats_with_llm(resume, job)
  if llm_result:
    return llm_result

  return run_ats_rules(resume, job)


async def run_trust_with_llm(text: str) -> Optional[Dict[str, Any]]:
  llm_client = get_llm_client()
  if not llm_client:
    return None

  prompt = (
    "You are auditing marketing copy for clarity and trustworthiness. "
    "Respond with STRICT JSON only (no prose, no markdown). "
    "Schema keys: score (0-100), summary, highlights[], suggestions[], rewrite_optional. "
    "Each highlight needs {start,end,category,reason}. "
    "If you cannot determine indices, include 'snippet' and reason; leave start/end null."
  )

  user = (
    "Analyze the following text:\n\n"
    f"<<TEXT>>\n{text}\n<<TEXT>>\n\n"
    "Required behavior:\n"
    "1. Score begins at 100 and subtract for overconfidence, vague claims, unsupported numbers, or sensitive/regulatory topics.\n"
    "2. Provide 2-4 sentence summary.\n"
    "3. Suggestions must be actionable and concise.\n"
    "4. Optional rewrite should only soften tone, remove absolutes, or encourage citations. Do NOT invent facts."
  )

  response = await invoke_llm(
    system_prompt=prompt,
    user_prompt=user,
  )
  if not response:
    return None

  parsed = parse_llm_json(response)
  if not parsed:
    return None
  parsed["highlights"] = normalize_highlights(text, parsed.get("highlights"))
  parsed.setdefault("suggestions", [])
  parsed.setdefault("rewrite_optional", "")
  if "summary" not in parsed:
    parsed["summary"] = "LLM summary unavailable."
  if "score" not in parsed:
    parsed["score"] = 0
  return parsed


async def run_ats_with_llm(resume: str, job: str) -> Optional[Dict[str, Any]]:
  llm_client = get_llm_client()
  if not llm_client:
    return None

  prompt = (
    "You are an ATS resume assistant. Return STRICT JSON that matches the ATS UI schema "
    "(score, matched_skills, missing_skills, formatting_risks[], bullet_feedback[], suggestions[], "
    "rewritten_bullets_optional[]). "
    "Never fabricate achievements or numbers. Only rewrite existing bullets; do not add metrics."
  )

  user = (
    "Resume text:\n"
    f"<<RESUME>>\n{resume}\n<<RESUME>>\n\n"
    "Job description:\n"
    f"<<JOB>>\n{job}\n<<JOB>>\n\n"
    "Instructions:\n"
    "- Score starts at 100 and scales based on skill coverage and formatting issues.\n"
    "- matched_skills/missing_skills must be keyword arrays.\n"
    "- formatting_risks entries include type + message.\n"
    "- bullet_feedback entries include issue, example, fix.\n"
    "- rewritten bullets must cite only existing content. No new accomplishments."
  )

  response = await invoke_llm(
    system_prompt=prompt,
    user_prompt=user,
  )
  if not response:
    return None

  parsed = parse_llm_json(response)
  if not parsed:
    return None

  parsed.setdefault("matched_skills", [])
  parsed.setdefault("missing_skills", [])
  parsed.setdefault("formatting_risks", [])
  parsed.setdefault("bullet_feedback", [])
  parsed.setdefault("suggestions", [])
  parsed.setdefault("rewritten_bullets_optional", [])

  return parsed


def get_llm_client() -> Optional[str]:
  if OLLAMA_BASE_URL:
    return "ollama"
  if OPENAI_BASE_URL and OPENAI_API_KEY:
    return "openai"
  return None


async def invoke_llm(system_prompt: str, user_prompt: str) -> Optional[str]:
  client = get_llm_client()
  if not client:
    return None

  try:
    if client == "ollama":
      async with httpx.AsyncClient(timeout=20.0) as http_client:
        resp = await http_client.post(
          f"{OLLAMA_BASE_URL}/api/chat",
          json={
            "model": OLLAMA_MODEL or "deepseek-v3",
            "stream": False,
            "messages": [
              {"role": "system", "content": system_prompt},
              {"role": "user", "content": user_prompt},
            ],
          },
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("message", {}).get("content")

    async with httpx.AsyncClient(timeout=20.0) as http_client:
      headers = {"Authorization": f"Bearer {OPENAI_API_KEY}"}
      resp = await http_client.post(
        f"{OPENAI_BASE_URL}/v1/chat/completions",
        headers=headers,
        json={
          "model": OPENAI_MODEL or "gpt-4o-mini",
          "response_format": {"type": "json_object"},
          "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
          ],
          "stream": False,
        },
      )
      resp.raise_for_status()
      data = resp.json()
      return data["choices"][0]["message"]["content"]
  except Exception as error:
    print(f"LLM invocation failed: {error}")
    return None


def parse_llm_json(text: Optional[str]) -> Optional[Dict[str, Any]]:
  if not text:
    return None
  text = text.strip()
  if not text:
    return None
  try:
    return json.loads(text)
  except json.JSONDecodeError:
    try:
      return orjson.loads(text)
    except orjson.JSONDecodeError:
      return None


# ---------------------------
# Deterministic Trust Analysis
# ---------------------------
ABSOLUTE_WORDS = ["always", "guaranteed", "never", "proven"]
VAGUE_WORDS = ["some", "many", "stuff", "things", "etc"]
SENSITIVE_WORDS = ["medical", "legal", "financial", "diagnosis", "investment"]
SUPPORT_WORDS = ["source", "study", "report", "data"]
CATEGORY_DEDUCTIONS = {
  "overconfident": 12,
  "vague": 8,
  "unsupported": 15,
  "sensitive": 6,
}


def run_trust_rules(text: str) -> Dict[str, Any]:
  normalized = text.strip()
  lower = normalized.lower()
  highlights: List[Dict[str, Any]] = []
  triggered = set()
  score = 100

  def add(category: str, start: int, end: int, reason: str):
    nonlocal score
    highlights.append(
      {"start": start, "end": end, "category": category, "reason": reason}
    )
    triggered.add(category)
    score -= CATEGORY_DEDUCTIONS.get(category, 5)

  for word in ABSOLUTE_WORDS:
    for match in re.finditer(rf"\b{re.escape(word)}\b", normalized, flags=re.IGNORECASE):
      add("overconfident", match.start(), match.end(), f'Uses "{match.group()}" which can feel overly certain.')

  for word in VAGUE_WORDS:
    for match in re.finditer(rf"\b{re.escape(word)}\b", normalized, flags=re.IGNORECASE):
      add("vague", match.start(), match.end(), f'"{match.group()}" reads as vague.')

  for word in SENSITIVE_WORDS:
    for match in re.finditer(rf"\b{re.escape(word)}\b", normalized, flags=re.IGNORECASE):
      add("sensitive", match.start(), match.end(), f'Sensitive topic detected ("{match.group()}").')

  unsupported_ranges: List[Dict[str, int]] = []
  for match in re.finditer(r"\b\d[\d,]*(?:\.\d+)?%?\b", normalized):
    context_start = max(0, match.start() - 60)
    context_end = min(len(normalized), match.end() + 60)
    context = lower[context_start:context_end]
    if not any(word in context for word in SUPPORT_WORDS):
      add("unsupported", match.start(), match.end(), f'Numeric claim "{match.group()}" lacks a cited source nearby.')
      unsupported_ranges.append({"start": match.start(), "end": match.end()})

  score = max(0, min(100, round(score)))

  suggestions = []
  if "overconfident" in triggered:
    suggestions.append("Soften absolutes with probability-driven language.")
  if "vague" in triggered:
    suggestions.append("Swap vague terms for concrete specifics.")
  if "unsupported" in triggered:
    suggestions.append("Pair numbers with the study, report, or data source.")
  if "sensitive" in triggered:
    suggestions.append("Encourage readers to consult qualified professionals for regulated topics.")
  if not suggestions:
    suggestions.append("Language feels balanced, but keep citing trustworthy sources.")

  summary = build_summary(score, triggered)
  rewrite = build_rewrite(normalized, highlights, unsupported_ranges)

  return {
    "score": score,
    "summary": summary,
    "highlights": highlights,
    "suggestions": suggestions,
    "rewrite_optional": rewrite,
  }


def build_summary(score: int, triggered: set) -> str:
  sentences = [f"Overall trust score is {score}/100 based on quick heuristics."]
  if not triggered:
    sentences.append("No major risk signals were detected, but citing data builds credibility.")
    return " ".join(sentences)

  if "overconfident" in triggered:
    sentences.append("Absolute phrasing may read as overconfident.")
  if "vague" in triggered:
    sentences.append("Vague language can leave readers guessing about specifics.")
  if "unsupported" in triggered:
    sentences.append("Numeric claims appear without nearby sources.")
  if "sensitive" in triggered:
    sentences.append("Sensitive topics benefit from disclaimers and professional advice.")
  return " ".join(sentences[:4])


def build_rewrite(text: str, highlights: List[Dict[str, Any]], unsupported_ranges: List[Dict[str, int]]) -> str:
  replacements = {
    "always": "often",
    "guaranteed": "well-positioned to",
    "never": "unlikely to",
    "proven": "supported",
    "some": "specific",
    "many": "numerous",
    "stuff": "details",
    "things": "factors",
    "etc": "for example",
  }
  result = text
  for target, replacement in replacements.items():
    result = re.sub(
      rf"\b{re.escape(target)}\b",
      lambda match: match_case(match.group(0), replacement),
      result,
      flags=re.IGNORECASE,
    )

  if unsupported_ranges:
    result += "\n\n(Consider citing the study, report, or dataset supporting these figures.)"
  if any(item["category"] == "sensitive" for item in highlights):
    result += "\n\n(Remind readers to consult qualified professionals for regulated topics.)"
  return result.strip()


def match_case(source: str, replacement: str) -> str:
  if not source:
    return replacement
  if source.isupper():
    return replacement.upper()
  if source[0].isupper():
    return replacement.capitalize()
  return replacement


def normalize_highlights(text: str, highlights: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
  if not highlights:
    return []
  normalized = []
  lower_text = text.lower()
  for item in highlights:
    start = item.get("start")
    end = item.get("end")
    category = item.get("category") or "general"
    reason = item.get("reason") or ""
    snippet = item.get("snippet") or item.get("text")

    if isinstance(start, int) and isinstance(end, int) and 0 <= start < end <= len(text):
      normalized.append({"start": start, "end": end, "category": category, "reason": reason})
      continue

    if snippet:
      idx = lower_text.find(snippet.lower())
      if idx != -1:
        normalized.append({"start": idx, "end": idx + len(snippet), "category": category, "reason": reason})
  return normalized


# ---------------------------
# Deterministic ATS Analysis
# ---------------------------
SKILL_DICTIONARY = [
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
]

STOPWORDS = {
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
}

VERB_STARTERS = [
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
]

VERB_UPGRADES = {
  "worked": "Delivered",
  "responsible": "Owned",
  "helped": "Supported",
  "helpedto": "Supported",
  "did": "Executed",
  "manage": "Managed",
  "managed": "Managed",
  "organized": "Coordinated",
  "created": "Created",
  "assisted": "Supported",
  "built": "Built",
  "maintained": "Maintained",
}


def run_ats_rules(resume: str, job: str) -> Dict[str, Any]:
  resume_lower = resume.lower()
  job_lower = job.lower()

  jd_keywords = get_job_keywords(job_lower)
  matched = [kw for kw in jd_keywords if kw in resume_lower]
  missing = [kw for kw in jd_keywords if kw not in resume_lower]

  formatting = detect_formatting_risks(resume)
  bullets = extract_bullets(resume)
  bullet_feedback = analyze_bullets(bullets)
  suggestions = build_suggestions(matched, missing, formatting, bullet_feedback)
  rewrites = build_rewrites(bullets, jd_keywords)

  base_score = round((len(matched) / len(jd_keywords)) * 100) if jd_keywords else 100
  deduction = len(formatting) * 5
  score = max(0, min(100, base_score - deduction))

  return {
    "score": score,
    "matched_skills": matched,
    "missing_skills": missing,
    "formatting_risks": formatting,
    "bullet_feedback": bullet_feedback,
    "suggestions": suggestions,
    "rewritten_bullets_optional": rewrites,
  }


def get_job_keywords(job_lower: str) -> List[str]:
  keywords = set(SKILL_DICTIONARY)
  for skill in SKILL_DICTIONARY:
    if skill in job_lower:
      keywords.add(skill)

  tokens = re.split(r"[^a-z0-9\+]+", job_lower)
  counts: Dict[str, int] = {}
  for token in tokens:
    if len(token) < 4 or token in STOPWORDS:
      continue
    counts[token] = counts.get(token, 0) + 1

  for word, _ in sorted(counts.items(), key=lambda item: item[1], reverse=True)[:12]:
    keywords.add(word)

  return list(keywords)


def detect_formatting_risks(resume: str) -> List[Dict[str, str]]:
  checks = [
    (re.compile(r"\|"), "pipes", "Vertical pipes can confuse parsing. Use tabs or spaces."),
    (re.compile(r" {3,}"), "alignment", "Multiple spaces detected for alignment. ATS bots prefer simple spacing."),
    (re.compile(r"table", re.IGNORECASE), "table", "Mentions of tables suggest multi-column layouts."),
    (re.compile(r"two columns?", re.IGNORECASE), "columns", "Two-column layouts can hide content in ATS systems."),
    (re.compile(r"image|graphic", re.IGNORECASE), "media", "Images/graphics are ignored by ATS bots."),
    (re.compile(r"https?://", re.IGNORECASE), "urls", "Ensure links support content rather than replacing details."),
  ]
  risks = []
  for regex, risk_type, message in checks:
    if regex.search(resume):
      risks.append({"type": risk_type, "message": message})
  return risks


def extract_bullets(resume: str) -> List[str]:
  bullets = []
  for line in resume.splitlines():
    stripped = line.strip()
    if re.match(r"^[-•*]", stripped):
      bullets.append(stripped)
  return bullets


def analyze_bullets(bullets: List[str]) -> List[Dict[str, str]]:
  if not bullets:
    return [
      {
        "issue": "No bullet formatting detected",
        "example": "Consider using bullet points for experiences.",
        "fix": "Break large paragraphs into concise bullets with strong verbs.",
      }
    ]

  feedback: List[Dict[str, str]] = []
  first_words: Dict[str, int] = {}
  for bullet in bullets:
    clean = re.sub(r"^[-•*]\s*", "", bullet).strip()
    if not clean:
      continue
    first_word = clean.split()[0].lower()
    first_words[first_word] = first_words.get(first_word, 0) + 1

    if len(clean) > 220:
      feedback.append(
        {
          "issue": "Bullet feels long",
          "example": f"{clean[:90]}…",
          "fix": "Split into two concise bullets with distinct outcomes.",
        }
      )

    if first_word not in VERB_STARTERS:
      feedback.append(
        {
          "issue": "Bullet could start with an action verb",
          "example": f"{clean[:90]}…",
          "fix": "Lead with verbs such as Designed, Led, or Built to clarify ownership.",
        }
      )

  for word, count in first_words.items():
    if count >= 3:
      feedback.append(
        {
          "issue": "Repeated bullet starter",
          "example": f'"{word}" appears in {count} bullets.',
          "fix": "Vary verbs to showcase range (e.g., Launched, Directed, Partnered).",
        }
      )
  return feedback


def build_suggestions(matched, missing, formatting, bullet_feedback):
  suggestions = []
  if missing:
    suggestions.append(f"Missing {len(missing)} job-aligned keywords: {', '.join(missing[:5])}.")
  if not missing and matched:
    suggestions.append("Great coverage of core keywords—keep tailoring for each role.")
  if formatting:
    suggestions.append("Tidy formatting to avoid ATS parsing traps (remove columns, tables, or pipes).")
  if any("action verb" in fb["issue"].lower() for fb in bullet_feedback):
    suggestions.append("Lead each bullet with a crisp action verb and quantify impact when allowed.")
  if not suggestions:
    suggestions.append("Resume looks ATS-friendly. Continue customizing the summary per job.")
  return suggestions


def build_rewrites(bullets: List[str], keywords: List[str]) -> List[Dict[str, str]]:
  if not bullets:
    return []
  keyword_set = {kw.lower() for kw in keywords}
  rewrites = []
  for bullet in bullets[:5]:
    rewrite = rewrite_bullet(bullet, keyword_set)
    if rewrite:
      rewrites.append({"original": bullet, "rewrite": rewrite})
  return rewrites


def rewrite_bullet(bullet: str, keyword_set: set) -> Optional[str]:
  clean = re.sub(r"^[-•*]\s*", "", bullet).strip()
  if not clean:
    return None
  words = clean.split()
  if not words:
    return None
  first_word = words[0].lower()
  improved = VERB_UPGRADES.get(first_word, first_word.capitalize())
  remainder = " ".join(words[1:]).strip()
  rewritten = f"{improved} {remainder}".strip()

  lower_rewrite = rewritten.lower()
  for keyword in keyword_set:
    if keyword in clean.lower() and keyword not in lower_rewrite:
      rewritten += f" ({keyword})"
  return f"- {rewritten}"


if __name__ == "__main__":
  import uvicorn

  uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
