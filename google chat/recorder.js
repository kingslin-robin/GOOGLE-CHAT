// Google Chat Call Recorder
let mediaRecorder;
let recordedChunks = [];
let isRecording = false;
let timerInterval;
let recordingStartTime;
let isAutoRecord = false;
let audioContext = null;
let sourceTabId = null;

console.log("📞 Chat Call Recorder loaded");

// Safe DOM helper
function safeSetStatus(message) {
  const statusElement = document.getElementById("status");
  if (statusElement) {
    statusElement.textContent = message;
  }
}

function updateAutoIndicator(auto) {
  const indicator = document.getElementById("autoIndicator");
  if (indicator) {
    indicator.textContent = auto ? "Auto Recording" : "Manual Recording";
    indicator.className = `auto-indicator ${auto ? 'auto-on' : 'auto-off'}`;
  }
}

// Message listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("📨 Recorder received:", message.action);
  
  const handleAsync = async () => {
    try {
      if (message.action === "startRecording") {
        isAutoRecord = message.autoRecord || false;
        sourceTabId = message.tabId;
        updateAutoIndicator(isAutoRecord);
        await startRecording(sourceTabId);
        sendResponse({ success: true });
      }
      else if (message.action === "stopRecording") {
        stopRecording();
        sendResponse({ success: true });
      }
      else {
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

async function startRecording(tabId) {
  if (isRecording) {
    console.log("⚠️ Already recording");
    return;
  }

  try {
    safeSetStatus("🟡 Starting recording...");
    
    // Add delay for stability
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Validate tab
    const tab = await new Promise((resolve, reject) => {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError || !tab) {
          reject(new Error("Source tab not accessible"));
        } else {
          resolve(tab);
        }
      });
    });

    console.log("✅ Source tab validated:", tab.url);

    // Capture tab
    const tabStream = await new Promise((resolve, reject) => {
      chrome.tabCapture.capture({
        audio: true,
        video: true,
        audioConstraints: {
          mandatory: {
            chromeMediaSource: 'tab',
            chromeMediaSourceId: tabId.toString(),
          }
        },
        videoConstraints: {
          mandatory: {
            chromeMediaSource: 'tab',
            chromeMediaSourceId: tabId.toString(),
            minWidth: 1280,
            minHeight: 720,
            maxWidth: 1920,
            maxHeight: 1080,
            maxFrameRate: 30
          }
        }
      }, (stream) => {
        if (chrome.runtime.lastError || !stream) {
          reject(new Error("Tab capture failed: " + (chrome.runtime.lastError?.message || "No stream")));
        } else {
          resolve(stream);
        }
      });
    });

    console.log("✅ Tab captured. Audio tracks:", tabStream.getAudioTracks().length, 
                "Video tracks:", tabStream.getVideoTracks().length);

    // Setup audio context for processing
    audioContext = new AudioContext();
    const destination = audioContext.createMediaStreamDestination();
    
    const audioSource = audioContext.createMediaStreamSource(
      new MediaStream(tabStream.getAudioTracks())
    );
    audioSource.connect(destination);

    // Get microphone for recording
    let micStream;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      const micSource = audioContext.createMediaStreamSource(micStream);
      micSource.connect(destination);
      console.log("✅ Microphone added to recording");
    } catch (micError) {
      console.log("⚠️ Microphone not available:", micError);
    }

    // Create final stream
    const videoTrack = tabStream.getVideoTracks()[0];
    const mixedAudioTrack = destination.stream.getAudioTracks()[0];

    if (!videoTrack || !mixedAudioTrack) {
      throw new Error("Missing video or audio tracks");
    }

    const finalStream = new MediaStream([videoTrack, mixedAudioTrack]);

    // Setup MediaRecorder
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') 
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';

    mediaRecorder = new MediaRecorder(finalStream, {
      mimeType: mimeType,
      videoBitsPerSecond: 2500000
    });

    recordedChunks = [];
    isRecording = true;
    recordingStartTime = Date.now();

    mediaRecorder.ondataavailable = e => {
      if (e.data.size > 0) {
        recordedChunks.push(e.data);
      }
    };

    mediaRecorder.onstop = () => {
      console.log("🛑 Recording stopped");
      stopTimer();
      downloadRecording();
      cleanup();
    };

    mediaRecorder.onerror = e => {
      console.error("❌ MediaRecorder error:", e);
      safeSetStatus("❌ Recording error");
      cleanup();
    };

    mediaRecorder.start(1000);
    startTimer();
    
    await chrome.storage.local.set({ isRecording: true });
    safeSetStatus("🔴 Recording Google Chat call...");
    
    console.log("✅ Recording started successfully!");

  } catch (error) {
    console.error("❌ Recording start failed:", error);
    safeSetStatus("❌ Recording failed: " + error.message);
    cleanup();
  }
}

function stopRecording() {
  if (mediaRecorder && isRecording) {
    console.log("🛑 Stopping recording...");
    mediaRecorder.stop();
  }
}

function startTimer() {
  let seconds = 0;
  const timerEl = document.getElementById("timer");
  if (!timerEl) return;
  
  if (timerInterval) clearInterval(timerInterval);

  timerInterval = setInterval(() => {
    seconds++;
    const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
    const secs = String(seconds % 60).padStart(2, "0");
    timerEl.textContent = `${mins}:${secs}`;
    chrome.storage.local.set({ recordingTime: `${mins}:${secs}` });
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function downloadRecording() {
  if (recordedChunks.length === 0) {
    safeSetStatus("❌ No recording data");
    return;
  }

  const blob = new Blob(recordedChunks, { type: 'video/webm' });
  const url = URL.createObjectURL(blob);
  const timestamp = new Date().toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '_')
    .split('Z')[0];
  const filename = `chat-call-recording-${timestamp}.webm`;

  chrome.downloads.download({
    url: url,
    filename: filename,
    saveAs: false
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      console.warn("Download failed, using fallback:", chrome.runtime.lastError);
      // Fallback download method
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
    } else {
      console.log("✅ Recording downloaded with ID:", downloadId);
    }
    safeSetStatus("✅ Recording saved!");
  });
}

function cleanup() {
  isRecording = false;
  stopTimer();

  if (audioContext) {
    audioContext.close().catch(console.error);
    audioContext = null;
  }

  if (mediaRecorder?.stream) {
    mediaRecorder.stream.getTracks().forEach(track => track.stop());
  }

  recordedChunks = [];
  
  chrome.storage.local.set({ isRecording: false });
  
  // Close tab after delay
  setTimeout(() => {
    window.close();
  }, 2000);
}

// Keep alive
setInterval(() => {
  if (isRecording) {
    console.log("💓 Recorder active -", document.getElementById("timer")?.textContent);
  }
}, 30000);