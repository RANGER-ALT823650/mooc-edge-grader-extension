#!/usr/bin/env node

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

const PORT = Number(process.env.MOOC_GRADER_PORT || 34567);
function loadOpencodeMimoConfig() {
  try {
    const configPath = path.join(os.homedir(), ".config", "opencode", "opencode.json");
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    const options = config.provider?.mimo?.options || {};
    return {
      apiKey: options.apiKey || "",
      baseURL: options.baseURL || ""
    };
  } catch {
    return { apiKey: "", baseURL: "" };
  }
}

const opencodeMimo = loadOpencodeMimoConfig();
const provider =
  process.env.VISION_MODEL_API_KEY ? "VISION_MODEL" :
  (opencodeMimo.apiKey || process.env.MIMO_API_KEY) ? "MIMO" :
  process.env.OPENAI_API_KEY ? "OPENAI" :
  "";

const MODEL =
  process.env.VISION_MODEL_NAME ||
  process.env.MIMO_MODEL_NAME ||
  process.env.MIMO_MODEL ||
  process.env.OPENAI_MODEL ||
  "";

const API_KEY =
  process.env.VISION_MODEL_API_KEY ||
  opencodeMimo.apiKey ||
  process.env.MIMO_API_KEY ||
  process.env.OPENAI_API_KEY ||
  "";

const rawBaseUrl =
  process.env.VISION_MODEL_BASE_URL ||
  opencodeMimo.baseURL ||
  process.env.MIMO_BASE_URL ||
  process.env.MIMO_API_BASE ||
  process.env.OPENAI_BASE_URL ||
  (provider === "OPENAI" ? "https://api.openai.com/v1" : "");

const BASE_URL = rawBaseUrl.replace(/\/+$/, "");

if (!MODEL) {
  console.error("Missing model name. Set VISION_MODEL_NAME, MIMO_MODEL_NAME, MIMO_MODEL, or OPENAI_MODEL.");
  process.exit(1);
}
if (!API_KEY) {
  console.error("Missing API key. Set VISION_MODEL_API_KEY, MIMO_API_KEY, or OPENAI_API_KEY.");
  process.exit(1);
}
if (!BASE_URL) {
  console.error("Missing API base URL. Set VISION_MODEL_BASE_URL, MIMO_BASE_URL, MIMO_API_BASE, or OPENAI_BASE_URL.");
  process.exit(1);
}

function sendJson(res, status, value) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type"
  });
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 8 * 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function normalizeRemoteImageUrl(url) {
  if (!url) return null;
  return url.replace(/^http:\/\//i, "https://");
}

async function imageUrlToModelUrl(url) {
  if (!url) return null;
  if (provider === "MIMO") return normalizeRemoteImageUrl(url);

  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 MOOC Peer Grader"
    }
  });
  if (!response.ok) {
    throw new Error(`Could not fetch image ${url}: ${response.status}`);
  }
  const contentType = response.headers.get("content-type") || "image/jpeg";
  const buffer = Buffer.from(await response.arrayBuffer());
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

function extractJson(text) {
  const direct = text.trim();
  try {
    return JSON.parse(direct);
  } catch {}
  const fenced = direct.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return JSON.parse(fenced[1]);
  const object = direct.match(/\{[\s\S]*\}/);
  if (object) return JSON.parse(object[0]);
  throw new Error(`Model did not return JSON: ${text.slice(0, 500)}`);
}

async function gradeQuestion(question) {
  const [studentImageUrl, referenceImageUrl] = await Promise.all([
    imageUrlToModelUrl(question.studentImageUrl),
    imageUrlToModelUrl(question.referenceImageUrl)
  ]);

  const content = [
    {
      type: "text",
      text:
        `你是电路原理课程的互评助教。请根据参考答案和页面给分提示，对学生手写作答评分。\n` +
        `题号：${question.index}\n满分：${question.maxScore}\n页面文字：${question.promptText || ""}\n\n` +
        `要求：\n` +
        `1. 只按 0 到满分之间的整数给分。\n` +
        `2. 等效写法和合理替代解法应给分。\n` +
        `3. 如果学生直接提交参考答案图片或明显没有作答，应给 0 分。\n` +
        `4. 输出严格 JSON：{"score":数字,"comment":"一句简短中文点评"}。`
    }
  ];

  if (studentImageUrl) {
    content.push({ type: "text", text: "学生手写作答：" });
    content.push({ type: "image_url", image_url: { url: studentImageUrl } });
  }
  if (referenceImageUrl) {
    content.push({ type: "text", text: "参考答案和评分标准：" });
    content.push({ type: "image_url", image_url: { url: referenceImageUrl } });
  }

  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "authorization": `Bearer ${API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.1,
      messages: [
        { role: "system", content: "你只返回合法 JSON，不要输出 Markdown。" },
        { role: "user", content }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`Model API returned ${response.status}: ${await response.text()}`);
  }

  const payload = await response.json();
  const text = payload.choices?.[0]?.message?.content || "";
  const parsed = extractJson(text);
  const score = Math.max(0, Math.min(Number(question.maxScore), Math.round(Number(parsed.score))));
  return {
    index: question.index,
    maxScore: question.maxScore,
    score,
    comment: String(parsed.comment || "已按参考答案评分。").slice(0, 80)
  };
}

async function handleGrade(req, res) {
  const paper = JSON.parse(await readBody(req));
  if (!Array.isArray(paper.questions) || !paper.questions.length) {
    sendJson(res, 400, { error: "No questions found." });
    return;
  }

  const grades = [];
  for (const question of paper.questions) {
    grades.push(await gradeQuestion(question));
  }
  sendJson(res, 200, { grades });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }
    if (req.method === "POST" && req.url === "/grade") {
      await handleGrade(req, res);
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    sendJson(res, 500, { error: error.message || String(error) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`MOOC grader bridge listening at http://127.0.0.1:${PORT}`);
  console.log(`Using model ${MODEL} at ${BASE_URL}`);
});
