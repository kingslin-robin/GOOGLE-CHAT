// Google Chat Video Call Detector
let isInCall = false;
let recordingStarted = false;
let autoRecordEnabled = false;
let callObserver = null;
let lastCallState = false;

// Call detection variables
let callStartTime = null;
let callDurationInterval = null;

// Initialize when content script loads
console.log("🔍 Google Chat Call Detector loaded");

// Start call monitoring
function startCallMonitoring() {
  console.log("🎯 Starting Google Chat call monitoring");
  setupCallObserver();
  checkInitialCallState();
}

// Setup MutationObserver to detect call state changes
function setupCallObserver() {
  if (callObserver) callObserver.disconnect();
  
  callObserver = new MutationObserver(() => {
    checkCallState();
  });
  
  callObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'aria-hidden', 'data-call-state']
  });
  
  // Also check periodically
  setInterval(checkCallState, 1000);
}

// Check if we're in a video call
function isInVideoCall() {
  // Method 1: Check for call controls in Chat
  const chatCallControls = [
    'button[aria-label*="Leave call"]',
    'button[aria-label*="Hang up"]',
    'div[role="button"][aria-label*="Leave call"]',
    '[data-tooltip*="Leave call"]',
    'div[class*="callControls"]',
    'button[class*="endCallButton"]'
  ];
  
  for (const selector of chatCallControls) {
    const element = document.querySelector(selector);
    if (element && isElementVisible(element)) {
      return true;
    }
  }
  
  // Method 2: Check if we're redirected to Meet
  if (window.location.href.includes('meet.google.com')) {
    const meetControls = [
      'button[aria-label="Leave call"]',
      'button[jsname="CQylAd"]',
      'div[role="button"][data-tooltip="Leave call"]'
    ];
    
    for (const selector of meetControls) {
      const element = document.querySelector(selector);
      if (element && isElementVisible(element)) {
        return true;
      }
    }
  }
  
  // Method 3: Check for video elements with specific patterns
  const videoElements = document.querySelectorAll('video');
  for (const video of videoElements) {
    if (video.readyState > 0 && video.videoHeight > 0 && video.videoWidth > 0) {
      // Check if this is likely a call video (not a preview)
      const rect = video.getBoundingClientRect();
      if (rect.width > 200 && rect.height > 200) {
        return true;
      }
    }
  }
  
  return false;
}

function isElementVisible(element) {
  if (!element) return false;
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== 'none' &&
         style.visibility !== 'hidden' &&
         style.opacity !== '0' &&
         rect.width > 0 &&
         rect.height > 0;
}

// Main call state detection
function checkCallState() {
  const currentlyInCall = isInVideoCall();
  
  // Call started
  if (currentlyInCall && !lastCallState) {
    console.log("✅ Video call detected - joining call");
    onCallStarted();
  }
  
  // Call ended
  if (!currentlyInCall && lastCallState) {
    console.log("❌ Video call ended - leaving call");
    onCallEnded();
  }
  
  lastCallState = currentlyInCall;
}

function onCallStarted() {
  isInCall = true;
  callStartTime = Date.now();
  startCallTimer();
  
  showChatStatus("🎥 Video call detected");
  
  // Auto start recording if enabled
  if (autoRecordEnabled && !recordingStarted) {
    console.log("🔄 Auto-record enabled - starting recording in 3 seconds...");
    showChatStatus("🟡 Auto recording starting in 3 seconds...");
    
    setTimeout(() => {
      if (isInCall && autoRecordEnabled && !recordingStarted) {
        startAutoRecording();
      }
    }, 3000);
  }
}

function onCallEnded() {
  isInCall = false;
  stopCallTimer();
  
  // Stop recording if active
  if (recordingStarted) {
    console.log("🛑 Call ended - stopping recording");
    chrome.runtime.sendMessage({ action: "stopRecordingOnCallEnd" });
  }
  
  showChatStatus("✅ Call ended");
}

function startCallTimer() {
  if (callDurationInterval) clearInterval(callDurationInterval);
  
  callDurationInterval = setInterval(() => {
    if (callStartTime) {
      const duration = Math.floor((Date.now() - callStartTime) / 1000);
      const minutes = Math.floor(duration / 60);
      const seconds = duration % 60;
      const statusElement = document.getElementById('chat-call-status');
      if (statusElement) {
        statusElement.textContent = `🎥 In call: ${minutes}m ${seconds}s`;
      }
    }
  }, 1000);
}

function stopCallTimer() {
  if (callDurationInterval) {
    clearInterval(callDurationInterval);
    callDurationInterval = null;
  }
  
  if (callStartTime) {
    const duration = Math.floor((Date.now() - callStartTime) / 1000);
    console.log(`📊 Call duration: ${Math.floor(duration / 60)}m ${duration % 60}s`);
    callStartTime = null;
  }
}

async function startAutoRecording() {
  if (recordingStarted) return;
  
  console.log("🚀 Starting auto recording for Chat call...");
  showChatStatus("🔴 Starting recording...");
  
  try {
    const response = await chrome.runtime.sendMessage({ action: "autoStartRecording" });
    
    if (response?.success) {
      recordingStarted = true;
      console.log("✅ Auto recording started successfully");
      showChatStatus("🔴 Recording...");
    } else {
      console.log("❌ Failed to start auto recording:", response);
      showChatStatus("❌ Recording failed");
    }
  } catch (error) {
    console.log("❌ Error starting auto recording:", error);
    showChatStatus("❌ Recording error");
  }
}

// Status display in Chat
function showChatStatus(message) {
  let statusElement = document.getElementById('chat-call-status');
  
  if (!statusElement) {
    statusElement = document.createElement('div');
    statusElement.id = 'chat-call-status';
    statusElement.style.cssText = `
      position: fixed;
      top: 10px;
      right: 10px;
      background: rgba(0,0,0,0.8);
      color: white;
      padding: 8px 12px;
      border-radius: 6px;
      font-family: Arial, sans-serif;
      font-size: 12px;
      font-weight: bold;
      z-index: 10000;
      pointer-events: none;
    `;
    document.body.appendChild(statusElement);
  }
  
  statusElement.textContent = message;
  
  // Auto-hide temporary messages
  if (!message.includes("In call") && !message.includes("Recording")) {
    setTimeout(() => {
      if (statusElement && !isInCall) {
        statusElement.remove();
      }
    }, 3000);
  }
}

// Check initial state when script loads
function checkInitialCallState() {
  setTimeout(() => {
    const inCall = isInVideoCall();
    if (inCall && !lastCallState) {
      console.log("🔍 Already in call when script loaded");
      onCallStarted();
    }
    lastCallState = inCall;
  }, 2000);
}

// Message listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case "startCallMonitoring":
      autoRecordEnabled = message.autoRecordPermission || false;
      console.log("🎯 Starting call monitoring, auto record:", autoRecordEnabled);
      startCallMonitoring();
      sendResponse({ success: true });
      break;
      
    case "checkCallStatus":
      sendResponse({ 
        isInCall, 
        recording: recordingStarted, 
        autoRecordEnabled 
      });
      break;
      
    case "updateAutoRecordPermission":
      autoRecordEnabled = message.enabled;
      console.log("🔄 Auto record permission updated:", autoRecordEnabled);
      sendResponse({ success: true });
      break;
      
    default:
      sendResponse({ success: false, reason: "unknown_action" });
  }
  return true;
});

// Initialize
setTimeout(startCallMonitoring, 1000);