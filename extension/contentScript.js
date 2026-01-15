(() => {
  const CHANNEL = "LLM_ATS_OVERLAY_CHANNEL";
  let overlayInjected = false;
  let injectionPromise = null;

  const injectOverlay = () => {
    if (overlayInjected) {
      return Promise.resolve();
    }
    if (injectionPromise) {
      return injectionPromise;
    }
    injectionPromise = new Promise((resolve, reject) => {
      try {
        const script = document.createElement("script");
        script.src = chrome.runtime.getURL("inpage/overlay.js");
        script.type = "module";
        script.onload = () => {
          overlayInjected = true;
          resolve();
        };
        script.onerror = (error) => {
          reject(error);
        };
        (document.head || document.documentElement).appendChild(script);
      } catch (error) {
        reject(error);
      }
    });
    return injectionPromise;
  };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action === "PING_OVERLAY") {
      sendResponse({ ok: true });
      return;
    }

    if (message?.action === "OPEN_OVERLAY") {
      injectOverlay()
        .then(() => {
          window.postMessage(
            {
              source: CHANNEL,
              type: "OPEN_OVERLAY",
              mode: message.mode,
            },
            "*"
          );
          sendResponse({ ok: true });
        })
        .catch((error) => {
          console.warn("Overlay injection failed:", error);
          sendResponse({ ok: false, error: error?.message });
        });
      return true;
    }
    return false;
  });
})();
