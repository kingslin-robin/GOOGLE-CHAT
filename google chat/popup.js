// Google Chat Call Recorder - Popup Script
let autoRecordEnabled = false;
let currentTab = null;

document.addEventListener("DOMContentLoaded", async () => {
  console.log("🔍 Popup opened");
  
  try {
    // Get current tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;
    
    // Check if it's a Chat tab
    if (tab && tab.url && tab.url.includes("chat.google.com")) {
      await checkAutoRecordPermission();
      await checkCallStatus();
    } else {
      updateStatus("Please open Google Chat", "warning");
    }
    
  } catch (error) {
    console.error("Error initializing popup:", error);
    updateStatus("Error initializing", "error");
  }
});

async function checkAutoRecordPermission() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['autoRecordPermission'], (result) => {
      autoRecordEnabled = result.autoRecordPermission || false;
      updateToggleUI();
      resolve(autoRecordEnabled);
    });
  });
}

function updateToggleUI() {
  const toggle = document.getElementById('autoRecordToggle');
  const label = document.getElementById('toggleLabel');
  const permissionText = document.getElementById('permissionText');
  
  if (toggle) toggle.checked = autoRecordEnabled;
  if (label) {
    label.textContent = autoRecordEnabled ? 'ON' : 'OFF';
    label.style.color = autoRecordEnabled ? '#4CAF50' : '#f44336';
  }
  if (permissionText) {
    permissionText.textContent = autoRecordEnabled 
      ? 'Auto recording enabled' 
      : 'Click to enable auto recording';
    permissionText.style.color = autoRecordEnabled ? '#4CAF50' : '#ffffff';
  }
}

async function checkCallStatus() {
  if (!currentTab) return;
  
  try {
    const response = await chrome.runtime.sendMessage({ 
      action: "checkCallStatus" 
    });
    
    if (response) {
      updateCallStatusUI(response.isInCall, response.recording);
    } else {
      updateStatus("Not in Google Chat", "warning");
    }
  } catch (error) {
    console.log("Could not check call status:", error);
    updateStatus("Refresh Chat page to enable", "warning");
  }
}

function updateCallStatusUI(isInCall, isRecording) {
  const statusElement = document.getElementById("status");
  
  if (isInCall) {
    if (isRecording) {
      updateStatus("🔴 In call - Recording...", "recording");
    } else if (autoRecordEnabled) {
      updateStatus("🟡 In call - Auto record enabled", "ready");
    } else {
      updateStatus("🟢 In call - Ready", "in-call");
    }
  } else {
    if (autoRecordEnabled) {
      updateStatus("✅ Ready - Auto record enabled", "ready");
    } else {
      updateStatus("⚪ Not in call", "idle");
    }
  }
}

function updateStatus(message, type) {
  const statusElement = document.getElementById("status");
  if (!statusElement) return;
  
  statusElement.textContent = message;
  
  // Set color based on type
  const colors = {
    'recording': '#f44336',
    'in-call': '#4CAF50',
    'ready': '#FF9800',
    'idle': '#9E9E9E',
    'warning': '#FF9800',
    'error': '#f44336'
  };
  
  statusElement.style.color = colors[type] || '#ffffff';
}

// Toggle event listener
document.getElementById('autoRecordToggle').addEventListener('change', async (e) => {
  const enabled = e.target.checked;
  
  if (enabled) {
    const confirmed = confirm(
      "Enable Auto Recording?\n\n" +
      "The extension will:\n" +
      "• Automatically detect Google Chat video calls\n" +
      "• Start recording 3 seconds after you join\n" +
      "• Stop recording when the call ends\n" +
      "• Save the recording automatically\n\n" +
      "Continue?"
    );
    
    if (confirmed) {
      try {
        await chrome.runtime.sendMessage({ action: "grantAutoRecordPermission" });
        autoRecordEnabled = true;
        updateToggleUI();
        await checkCallStatus();
      } catch (error) {
        console.error("Error enabling auto record:", error);
        e.target.checked = false;
        updateStatus("Error enabling auto record", "error");
      }
    } else {
      e.target.checked = false;
      updateToggleUI();
    }
  } else {
    try {
      await chrome.runtime.sendMessage({ action: "revokeAutoRecordPermission" });
      autoRecordEnabled = false;
      updateToggleUI();
      await checkCallStatus();
    } catch (error) {
      console.error("Error disabling auto record:", error);
      e.target.checked = true;
      updateStatus("Error disabling auto record", "error");
    }
  }
});

// Listen for storage changes
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.autoRecordPermission) {
    autoRecordEnabled = changes.autoRecordPermission.newValue;
    updateToggleUI();
    checkCallStatus();
  }
});