const countInput = document.getElementById("count");
const serverInput = document.getElementById("server");
const autoSubmitInput = document.getElementById("autoSubmit");
const startButton = document.getElementById("start");
const statusBox = document.getElementById("status");
const progressBar = document.getElementById("bar");
const progressText = document.getElementById("progressText");

function requireElement(el, id) {
  if (!el) {
    throw new Error(`Popup is missing #${id}. Reload this unpacked extension in edge://extensions/.`);
  }
  return el;
}

const ui = {
  countInput: requireElement(countInput, "count"),
  serverInput: requireElement(serverInput, "server"),
  autoSubmitInput: requireElement(autoSubmitInput, "autoSubmit"),
  startButton: requireElement(startButton, "start"),
  statusBox: requireElement(statusBox, "status"),
  progressBar: requireElement(progressBar, "bar"),
  progressText: requireElement(progressText, "progressText")
};

function renderStatus(status = {}) {
  const completed = Number(status.completed || 0);
  const count = Number(status.count || ui.countInput.value || 5);
  const percent = count > 0 ? Math.min(100, Math.round((completed / count) * 100)) : 0;
  ui.progressBar.style.width = `${percent}%`;
  ui.progressText.textContent = status.running
    ? `Running: ${completed}/${count}`
    : completed > 0
      ? `Done: ${completed}/${count}`
      : "Idle";

  if (status.message) {
    const summaries = Array.isArray(status.summaries) && status.summaries.length
      ? `\n\n${status.summaries.join("\n")}`
      : "";
    ui.statusBox.textContent = `${status.message}${summaries}`;
  }
}

chrome.storage.local.get(["count", "server", "autoSubmit"], data => {
  if (data.count) ui.countInput.value = data.count;
  if (data.server) ui.serverInput.value = data.server;
  if (typeof data.autoSubmit === "boolean") ui.autoSubmitInput.checked = data.autoSubmit;
});

chrome.storage.local.get(["jobStatus"], data => renderStatus(data.jobStatus));

chrome.storage.onChanged.addListener(changes => {
  if (changes.jobStatus) renderStatus(changes.jobStatus.newValue);
});

ui.startButton.addEventListener("click", async () => {
  const count = Math.max(1, Number(ui.countInput.value || 5));
  const server = ui.serverInput.value.replace(/\/+$/, "");
  const autoSubmit = Boolean(ui.autoSubmitInput.checked);

  await chrome.storage.local.set({ count, server, autoSubmit });
  await chrome.storage.local.set({
    jobStatus: {
      running: true,
      completed: 0,
      count,
      message: "Starting background job...",
      summaries: []
    }
  });
  ui.startButton.disabled = true;
  ui.statusBox.textContent = "Starting background job...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.runtime.sendMessage({
      type: "START_GRADING",
      tabId: tab.id,
      options: { count, server, autoSubmit }
    });
    ui.statusBox.textContent = result?.message || "Started. You can close this popup.";
  } catch (error) {
    const rawMessage = error.message || String(error);
    const message = rawMessage.includes("Receiving end does not exist")
      ? "Extension background worker is not registered yet. Open edge://extensions/, click Reload on this unpacked extension, then reopen the MOOC page popup and press Start again."
      : rawMessage;
    await chrome.storage.local.set({
      jobStatus: {
        running: false,
        completed: 0,
        count,
        message: `Error: ${message}`,
        summaries: []
      }
    });
    ui.statusBox.textContent = `Error: ${message}`;
  } finally {
    ui.startButton.disabled = false;
  }
});
