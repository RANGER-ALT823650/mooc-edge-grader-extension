(() => {
  if (window.moocPeerGrader) return;

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  function isVisible(el) {
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  }

  function textOf(el) {
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function getRadioGroups() {
    return [...new Set(
      Array.from(document.querySelectorAll('input[type="radio"].j-select')).map(el => el.name)
    )];
  }

  function getQuestionContainers() {
    const scoreLines = Array.from(document.querySelectorAll("body *"))
      .filter(el => textOf(el).startsWith("请给予评分") && isVisible(el));
    return scoreLines.map(line => {
      let node = line;
      for (let i = 0; i < 8 && node; i += 1) {
        if (node.querySelectorAll && node.querySelectorAll('input[type="radio"].j-select').length) return node;
        node = node.parentElement;
      }
      return line.parentElement || line;
    });
  }

  function extractPaper() {
    const groups = getRadioGroups();
    const textareas = Array.from(document.querySelectorAll("textarea.j-textarea"));
    if (!groups.length || !textareas.length) {
      throw new Error("No peer-review score controls found on this page.");
    }

    const allImages = Array.from(document.images).map(img => ({
      src: img.currentSrc || img.src,
      alt: img.alt || "",
      width: img.naturalWidth,
      height: img.naturalHeight
    })).filter(img => img.src && /\.(jpg|jpeg|png)(\?|$)/i.test(img.src));

    const questionContainers = getQuestionContainers();
    const questions = groups.map((groupName, idx) => {
      const maxScore = Math.max(...Array.from(
        document.querySelectorAll(`input[type="radio"][name="${CSS.escape(groupName)}"]`)
      ).map(el => Number(el.value)).filter(Number.isFinite));

      const container = questionContainers[idx];
      const localImages = container
        ? Array.from(container.querySelectorAll("img")).map(img => ({
            src: img.currentSrc || img.src,
            alt: img.alt || "",
            width: img.naturalWidth,
            height: img.naturalHeight
          })).filter(img => img.src && /\.(jpg|jpeg|png)(\?|$)/i.test(img.src))
        : [];

      // On icourse163 subjective pages, each question block usually has:
      // problem image(s), then student answer image, then reference answer image.
      const candidates = localImages.length >= 2 ? localImages : allImages.slice(idx * 3, idx * 3 + 3);
      const studentImage = candidates[candidates.length >= 2 ? candidates.length - 2 : 0];
      const referenceImage = candidates[candidates.length >= 1 ? candidates.length - 1 : 1];

      return {
        index: idx + 1,
        maxScore,
        groupName,
        promptText: container ? textOf(container).slice(0, 1200) : "",
        studentImageUrl: studentImage && studentImage.src,
        referenceImageUrl: referenceImage && referenceImage.src
      };
    });

    return {
      title: document.title,
      url: location.href,
      questions
    };
  }

  async function gradePaper(server) {
    const paper = extractPaper();
    const response = await fetch(`${server}/grade`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(paper)
    });
    if (!response.ok) {
      throw new Error(`Bridge returned ${response.status}: ${await response.text()}`);
    }
    const result = await response.json();
    if (!Array.isArray(result.grades) || result.grades.length !== paper.questions.length) {
      throw new Error("Bridge response did not include one grade per question.");
    }
    return { paper, grades: result.grades };
  }

  function fillGrades(grades) {
    const groups = getRadioGroups();
    const textareas = Array.from(document.querySelectorAll("textarea.j-textarea"));

    grades.forEach((grade, idx) => {
      const groupName = groups[idx];
      const score = String(Math.max(0, Math.min(Number(grade.score), Number(grade.maxScore ?? 999))));
      const radio = document.querySelector(`input[type="radio"][name="${CSS.escape(groupName)}"][value="${CSS.escape(score)}"]`);
      if (!radio) throw new Error(`Missing radio for question ${idx + 1}, score ${score}.`);
      radio.click();
      radio.dispatchEvent(new Event("change", { bubbles: true }));

      if (textareas[idx]) {
        textareas[idx].value = String(grade.comment || "已按参考答案评分。");
        textareas[idx].dispatchEvent(new Event("input", { bubbles: true }));
        textareas[idx].dispatchEvent(new Event("change", { bubbles: true }));
      }
    });

    const checked = Array.from(document.querySelectorAll('input[type="radio"].j-select:checked')).map(el => el.value);
    return checked;
  }

  function findClickableByText(patterns) {
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], .u-btn, .j-submit"))
      .filter(isVisible);
    return candidates.find(el => patterns.some(pattern => pattern.test(textOf(el))));
  }

  async function submitAndContinue() {
    const submit = findClickableByText([/^提交$/, /提交评分/]);
    if (!submit) throw new Error("Could not find submit button.");
    submit.click();
    await sleep(2500);

    const confirm = findClickableByText([/^确定$/, /^确认$/]);
    if (confirm) {
      confirm.click();
      await sleep(1500);
    }

    const next = findClickableByText([/继续评估下一份考试/, /下一份/]);
    if (next) {
      next.click();
      await sleep(3500);
    }
  }

  async function waitForNewPaper(previousUrl, previousSignature) {
    for (let i = 0; i < 20; i += 1) {
      await sleep(500);
      const signature = Array.from(document.images).map(img => img.src).join("|");
      if (location.href !== previousUrl || signature !== previousSignature) return true;
    }
    return false;
  }

  window.moocPeerGrader = {
    async runOne({ server = "http://127.0.0.1:34567", autoSubmit = true }) {
      const { grades } = await gradePaper(server);
      const checked = fillGrades(grades);

      if (!autoSubmit) {
        return { checked, submitted: false };
      }

      await submitAndContinue();
      return { checked, submitted: true };
    }
  };
})();
