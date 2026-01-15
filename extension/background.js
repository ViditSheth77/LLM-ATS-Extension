chrome.runtime.onInstalled.addListener(() => {
  console.log("LLM Trust Lens + ATS Resume Checker installed (Phase 0).");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PING_BACKGROUND") {
    sendResponse({ ok: true, receivedAt: Date.now() });
  }
  return false;
});
