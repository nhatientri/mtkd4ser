import {
  SUPPORTED_ASR_LOCALES,
  installLocalAsr,
  probeLocalAsr,
} from "./transcriber.js";

const grantMicBtn = document.querySelector("#grant-mic");
const micDeviceSelect = document.querySelector("#mic-device");
const micStatus = document.querySelector("#mic-status");
const micPermBadge = document.querySelector("#mic-perm-badge");

const packLocaleSelect = document.querySelector("#pack-locale");
const checkPackBtn = document.querySelector("#check-pack");
const installPackBtn = document.querySelector("#install-pack");
const packStatus = document.querySelector("#pack-status");
const packBadge = document.querySelector("#pack-badge");

function setBadge(el, state, text) {
  el.dataset.state = state;
  el.textContent = text;
}

function saveMicChoice(deviceId, label) {
  return chrome.storage.local.set({
    micDeviceId: deviceId || null,
    micLabel: deviceId ? (label || "Selected microphone") : "Default microphone",
  });
}

async function populateMicDevices(savedDeviceId, persistInitial) {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter(d => d.kind === "audioinput");

  const options = [];
  const defaultOpt = document.createElement("option");
  defaultOpt.value = "";
  defaultOpt.textContent = "Default microphone";
  options.push(defaultOpt);

  let matched = false;
  inputs.forEach((device, idx) => {
    const opt = document.createElement("option");
    opt.value = device.deviceId;
    opt.textContent = device.label || `Microphone ${idx + 1}`;
    if (savedDeviceId && device.deviceId === savedDeviceId) {
      matched = true;
    }
    options.push(opt);
  });

  micDeviceSelect.replaceChildren(...options);
  micDeviceSelect.disabled = false;

  if (matched) {
    micDeviceSelect.value = savedDeviceId;
  } else if (persistInitial && inputs.length > 0 && inputs[0].deviceId) {
    micDeviceSelect.value = inputs[0].deviceId;
  } else {
    micDeviceSelect.value = "";
  }

  const chosen = micDeviceSelect.selectedOptions?.[0];
  if (persistInitial) {
    await saveMicChoice(micDeviceSelect.value, chosen?.textContent ?? "");
  }
  return inputs;
}

function showPermission(state) {
  if (state === "granted") {
    setBadge(micPermBadge, "authenticated", "Granted");
    micStatus.textContent = "Microphone access granted.";
  } else if (state === "denied") {
    setBadge(micPermBadge, "attention", "Denied");
    micStatus.textContent = "Microphone access is blocked in Chrome site settings for this extension.";
  } else {
    setBadge(micPermBadge, "disconnected", "Not granted");
    micStatus.textContent = "Click Grant Microphone Access to enable agent-side transcription.";
  }
}

async function initMic() {
  let permState = "prompt";
  try {
    const status = await navigator.permissions?.query?.({name: "microphone"});
    if (status) {
      permState = status.state;
      status.onchange = () => {
        showPermission(status.state);
        // Allowed in the site settings. (The Grant button lists the devices itself.)
        if (status.state === "granted" && !grantMicBtn.disabled) showDevices().catch(() => {});
      };
    }
  } catch {
    // permissions.query("microphone") may be unavailable in some contexts
  }

  showPermission(permState);
  if (permState === "granted") await showDevices();
}

async function showDevices() {
  const saved = await chrome.storage.local.get({micDeviceId: null});
  const inputs = await populateMicDevices(saved.micDeviceId, false);
  micStatus.textContent = inputs.length > 0
    ? `Microphone access granted (${inputs.length} input${inputs.length === 1 ? "" : "s"} found).`
    : "Microphone access granted, but no audio input devices were found.";
}

grantMicBtn.addEventListener("click", async () => {
  grantMicBtn.disabled = true;
  micStatus.textContent = "Requesting microphone permission…";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
    stream.getTracks().forEach(track => track.stop());
    const saved = await chrome.storage.local.get({micDeviceId: null});
    const inputs = await populateMicDevices(saved.micDeviceId, true);
    setBadge(micPermBadge, "authenticated", "Granted");
    const label = micDeviceSelect.selectedOptions?.[0]?.textContent || "Default microphone";
    micStatus.textContent = inputs.length > 0
      ? `Microphone access granted. Active choice: ${label}.`
      : "Microphone access granted, but no audio input devices were detected.";
  } catch (error) {
    setBadge(micPermBadge, "attention", "Blocked");
    micStatus.textContent = `Could not access microphone: ${error?.message || String(error)}`;
  } finally {
    grantMicBtn.disabled = false;
  }
});

micDeviceSelect.addEventListener("change", async () => {
  const chosen = micDeviceSelect.selectedOptions?.[0];
  await saveMicChoice(micDeviceSelect.value, chosen?.textContent ?? "");
  micStatus.textContent = `Saved microphone: ${chosen?.textContent || "Default microphone"}.`;
});

async function refreshPackStatus() {
  const locale = packLocaleSelect.value;
  setBadge(packBadge, "disconnected", "Checking…");
  const status = await probeLocalAsr(locale);
  if (status === "available") {
    setBadge(packBadge, "authenticated", "Available");
    packStatus.textContent = `On-device speech pack for ${locale} is ready (processLocally = true).`;
    installPackBtn.disabled = false;
  } else if (status === "downloadable" || status === "downloading") {
    setBadge(packBadge, "offline", status === "downloading" ? "Downloading" : "Downloadable");
    packStatus.textContent = status === "downloading"
      ? `On-device speech pack for ${locale} is currently downloading…`
      : `On-device speech pack for ${locale} can be downloaded now.`;
    installPackBtn.disabled = false;
  } else {
    setBadge(packBadge, "attention", "Unavailable");
    packStatus.textContent = `On-device speech pack for ${locale} is unavailable in this browser.`;
    installPackBtn.disabled = true;
  }
}

checkPackBtn.addEventListener("click", () => {
  refreshPackStatus().catch(error => {
    packStatus.textContent = error?.message || String(error);
  });
});

packLocaleSelect.addEventListener("change", () => {
  refreshPackStatus().catch(() => {});
});

installPackBtn.addEventListener("click", async () => {
  const locale = packLocaleSelect.value;
  installPackBtn.disabled = true;
  checkPackBtn.disabled = true;
  setBadge(packBadge, "offline", "Installing…");
  packStatus.textContent = `Downloading on-device speech pack for ${locale}…`;
  try {
    await installLocalAsr(locale);
    await refreshPackStatus().catch(() => {});  // shows "Available" with the installed pack
  } catch (error) {
    // Keep the failure visible: refreshing here would replace it with "can be downloaded now".
    setBadge(packBadge, "attention", "Failed");
    packStatus.textContent = error?.message || `Could not install ${locale}.`;
    installPackBtn.disabled = false;  // allow a retry
  } finally {
    checkPackBtn.disabled = false;
  }
});

chrome.storage.local.get({customerLocale: "en-US"}).then(({customerLocale}) => {
  if (SUPPORTED_ASR_LOCALES.includes(customerLocale)) {
    packLocaleSelect.value = customerLocale;
  }
  return refreshPackStatus();
}).catch(() => {});

initMic().catch(error => {
  micStatus.textContent = error?.message || String(error);
});
