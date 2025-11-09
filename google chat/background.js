// Google Chat Video Call Recorder - Background Script
let userPermissionGranted = false;
let currentRecordingTab = null;
let isAutoRecording = false;

// Load saved permission state
chrome.storage.local.get(['autoRecordPermission'], (result) => {
  userPermissionGranted = result.autoRecordPermission || false;
  console.log("🔐 Auto record permission:", userPermissionGranted);
});

// Listen for Chat tab updates
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && isChatVideoCallTab(tab.url)) {
    console.log("✅ Chat video call tab detected:", tabId, tab.url);
    
    // Notify content script to start monitoring
    chrome.tabs.sendMessage(tabId, { 
      action: "startCallMonitoring",
      autoRecordPermission: userPermissionGranted 
    }).catch(() => {
      console.log("⚠️ Content script not ready yet");
    });
  }
});

function isChatVideoCallTab(url) {
  return url && url.includes("chat.google.com/");
}

// Message handling
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("📨 Background received:", message.action);
  
  const handleAsync = async () => {
    try {
      switch (message.action) {
        case "grantAutoRecordPermission":
          userPermissionGranted = true;
          await chrome.storage.local.set({ autoRecordPermission: true });
          console.log("✅ Auto record permission granted");
          sendResponse({ success: true });
          break;
          
        case "revokeAutoRecordPermission":
          userPermissionGranted = false;
          await chrome.storage.local.set({ autoRecordPermission: false });
          console.log("❌ Auto record permission revoked");
          sendResponse({ success: true });
          break;
          
        case "autoStartRecording":
          if (!userPermissionGranted) {
            sendResponse({ success: false, reason: "no_permission" });
            return;
          }
          
          if (currentRecordingTab) {
            sendResponse({ success: false, reason: "already_recording" });
            return;
          }
          
          console.log("✅ Starting auto recording for tab:", sender.tab.id);
          currentRecordingTab = sender.tab.id;
          isAutoRecording = true;
          
          // Start recording with delay
          setTimeout(() => {
            startRecordingForTab(sender.tab.id);
          }, 2000);
          
          sendResponse({ success: true });
          break;
          
        case "autoStopRecording":
          console.log("🛑 Auto stop recording requested");
          stopAllRecordings();
          sendResponse({ success: true });
          break;
          
        case "stopRecordingOnCallEnd":
          console.log("📞 Call ended - stopping recording");
          await stopRecordingOnCallEnd();
          sendResponse({ success: true });
          break;
          
        case "checkCallStatus":
          chrome.tabs.sendMessage(sender.tab.id, { action: "checkCallStatus" }, sendResponse);
          break;
          
        default:
          sendResponse({ success: false, reason: "unknown_action" });
      }
    } catch (error) {
      console.error("❌ Error handling message:", error);
      sendResponse({ success: false, error: error.message });
    }
  };

  handleAsync();
  return true;
});

async function stopRecordingOnCallEnd() {
  return new Promise((resolve) => {
    chrome.tabs.query({ url: chrome.runtime.getURL("recorder.html") }, (tabs) => {
      if (tabs.length > 0) {
        tabs.forEach(tab => {
          chrome.tabs.sendMessage(tab.id, { 
            action: "stopRecording",
            forceAutoDownload: true 
          });
        });
      }
      currentRecordingTab = null;
      isAutoRecording = false;
      resolve();
    });
  });
}

function startRecordingForTab(tabId) {
  console.log("🎬 Creating recorder tab for Chat call...");
  
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab) {
      console.error("❌ Source tab not found");
      currentRecordingTab = null;
      isAutoRecording = false;
      return;
    }
    
    chrome.tabs.create({ 
      url: chrome.runtime.getURL("recorder.html"), 
      active: false 
    }, (recorderTab) => {
      console.log("✅ Recorder tab created:", recorderTab.id);
      
      const attemptStart = (retry = 0) => {
        chrome.tabs.sendMessage(recorderTab.id, { 
          action: "startRecording", 
          tabId: tabId,
          source: "chat",
          autoRecord: true
        }, (response) => {
          if (chrome.runtime.lastError) {
            if (retry < 3) {
              setTimeout(() => attemptStart(retry + 1), 1500);
            } else {
              console.error("❌ Failed to start recording after 3 attempts");
              currentRecordingTab = null;
              isAutoRecording = false;
            }
          } else {
            console.log("✅ Auto recording started successfully!");
          }
        });
      };
      
      setTimeout(() => attemptStart(), 2000);
    });
  });
}

function stopAllRecordings() {
  chrome.tabs.query({ url: chrome.runtime.getURL("recorder.html") }, (tabs) => {
    tabs.forEach(tab => {
      chrome.tabs.sendMessage(tab.id, { action: "stopRecording" });
    });
  });
  currentRecordingTab = null;
  isAutoRecording = false;
}

// Stop recording if source tab closes
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === currentRecordingTab) {
    console.log("❌ Source tab closed - stopping recording");
    stopAllRecordings();
  }
});

// Keep service worker alive
setInterval(() => {
  chrome.runtime.getPlatformInfo(() => {});
}, 20000);