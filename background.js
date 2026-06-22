const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function setStatus(status) {
  await chrome.storage.local.set({ jobStatus: status });
  const completed = Number(status.completed || 0);
  const count = Number(status.count || 0);
  const badge = status.running || completed > 0 ? `${completed}/${count}` : "";
  await chrome.action.setBadgeText({ text: badge });
  await chrome.action.setBadgeBackgroundColor({
    color: status.running ? "#1a73e8" : "#137333"
  });
}

async function injectAndRunOne(tabId, options) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"]
  });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: runOptions => window.moocPeerGrader.runOne(runOptions),
    args: [options]
  });
  return result;
}

async function runJob(tabId, options) {
  const count = Math.max(1, Number(options.count || 5));
  let completed = 0;
  const summaries = [];

  for (let i = 0; i < count; i += 1) {
    await setStatus({ running: true, completed, count, message: `Grading paper ${i + 1}/${count}...` });
    let result;
    try {
      result = await injectAndRunOne(tabId, options);
    } catch (error) {
      // Page navigation can destroy the content-script context immediately after submit.
      // If that happens after an auto-submit click, continue once after a short wait.
      if (!options.autoSubmit) throw error;
      result = { warning: error.message || String(error), submitted: true, checked: [] };
    }

    summaries.push(`Paper ${i + 1}: ${(result.checked || []).join(", ")}${result.warning ? ` (${result.warning})` : ""}`);

    if (!options.autoSubmit) {
      await setStatus({
        running: false,
        completed,
        count,
        message: `Filled paper ${i + 1}; auto-submit is off.`,
        summaries
      });
      return;
    }

    completed += 1;
    await setStatus({ running: true, completed, count, message: `Submitted ${completed}/${count}; waiting for next paper...`, summaries });
    await sleep(4500);
  }

  await setStatus({ running: false, completed, count, message: `Completed ${completed}/${count} paper(s).`, summaries });
  setTimeout(() => chrome.action.setBadgeText({ text: "" }), 8000);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "START_GRADING") return false;

  runJob(message.tabId, message.options)
    .catch(error => setStatus({
      running: false,
      completed: 0,
      count: Number(message.options?.count || 0),
      message: `Error: ${error.message || String(error)}`,
      summaries: []
    }));

  sendResponse({ ok: true, message: "Started. The background job will continue after page changes." });
  return false;
});
