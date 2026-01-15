const sendOverlayMessage = (mode) => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const [tab] = tabs || [];
    if (!tab?.id) {
      window.close();
      return;
    }

    const dispatch = () => {
      chrome.tabs.sendMessage(tab.id, { action: "OPEN_OVERLAY", mode }, () => {
        if (chrome.runtime.lastError) {
          console.warn("Overlay message failed:", chrome.runtime.lastError.message);
        } else {
          window.close();
        }
      });
    };

    chrome.tabs.sendMessage(tab.id, { action: "PING_OVERLAY" }, () => {
      if (chrome.runtime.lastError) {
        chrome.scripting.executeScript(
          {
            target: { tabId: tab.id },
            files: ["contentScript.js"],
          },
          () => {
            if (chrome.runtime.lastError) {
              console.warn("Unable to inject overlay bridge:", chrome.runtime.lastError.message);
              return;
            }
            dispatch();
          }
        );
      } else {
        dispatch();
      }
    });
  });
};

document.getElementById("trustButton").addEventListener("click", () => {
  sendOverlayMessage("trust");
});

document.getElementById("atsButton").addEventListener("click", () => {
  sendOverlayMessage("ats");
});
