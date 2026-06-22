# MOOC 互评智能助手 (MOOC Edge Grader Extension)

这是一个专为中国大学 MOOC (icourse163) 设计的浏览器互评辅助插件。它借助支持多模态视觉 (Vision) 的大语言模型，自动识别学生的作业图片与标准答案图片，并给出智能评分与中文评语，极大简化了人工互评的繁琐流程。

---

## 🏗️ 架构设计与安全性说明

为了保证 API Key 的安全，本项目采用 **“浏览器插件 + 本地中转服务”** 的双层架构：

1. **Edge 浏览器插件 (`Edge Extension`)**：运行在浏览器端，负责抓取互评页面上的作业图、答案图、分值要求等信息，自动填入大模型返回的分数和评语，并控制页面进行自动提交或翻页。
2. **本地中转服务 (`Local Bridge Server`)**：运行在本地 Node.js 环境中，负责读取本地环境变量中的 API 密钥，并将插件请求转发给大模型（兼容 OpenAI API），最后将评分结果返回给浏览器插件。

### 🔒 为什么不直接在插件中调用 API？
* **防止密钥泄露**：浏览器插件的代码是明文公开的，直接在插件中写入 API Key 极易被窃取。
* **规避环境局限**：浏览器插件无法直接读取系统的环境变量，而本地 Node.js 进程可以安全、方便地读取。

---

## 🛠️ 环境准备

本地中转服务需要 Node.js 运行环境。请先安装 [Node.js](https://nodejs.org/)（推荐 LTS 版本）。

### 1. 配置环境变量 (API Key & Model)

请根据你所使用的大模型服务提供商，在你的终端或本地配置文件中设置以下环境变量。**请注意：切勿将你的 API Key 硬编码在代码中。本项目已在 `.gitignore` 中配置了对敏感配置文件的忽略，请勿将其上传到公开的代码仓库。**

#### 选项 A：通用 OpenAI 兼容接口（推荐）
```bash
export VISION_MODEL_BASE_URL="https://api.openai.com/v1" # 或者是你所用中转服务的 URL
export VISION_MODEL_API_KEY="sk-xxxxxxxxxxxxxxxxxxxxxxxx" # 你的 API 密钥
export VISION_MODEL_NAME="gpt-4o"                        # 必须是支持视觉（图片输入）的模型
```

#### 选项 B：原生 OpenAI 接口
```bash
export OPENAI_API_KEY="sk-xxxxxxxxxxxxxxxxxxxxxxxx"
export OPENAI_MODEL="gpt-4o"
```

#### 选项 C：MIMO 接口
```bash
export MIMO_API_KEY="tp-xxxxxxxxxxxxxxxxxxxxxxxx"
export MIMO_MODEL="your-vision-model-name"
export MIMO_BASE_URL="https://your-mimo-base-url/v1"
```

> **💡 小贴士**：你可以将上述 `export` 命令写入你的 `~/.zshrc` 或 `~/.bash_profile` 中，或者在项目根目录下创建一个不提交的脚本来运行它们。

---

## 🚀 安装与启动步骤

### 第一步：安装依赖并启动本地中转服务

1. 打开终端，进入项目根目录：
   ```bash
   cd /path/to/mooc-edge-grader-extension
   ```
2. 安装项目所需依赖（如果尚未安装）：
   ```bash
   npm install
   ```
3. 启动中转服务器：
   ```bash
   npm start
   ```
   启动成功后，终端会提示：
   ```text
   MOOC grader bridge listening at http://127.0.0.1:34567
   Using model <您的模型名称> at <您的 API 地址>
   ```

### 第二步：在 Edge 浏览器中安装插件

1. 打开 Microsoft Edge 浏览器，在地址栏输入并访问：`edge://extensions/`。
2. 在左侧菜单（或右上角）开启 **“开发人员模式”** (Developer mode)。
3. 点击 **“加载解包的扩展”** (Load unpacked) 按钮。
4. 在弹出的文件夹选择框中，选择本项目根目录（即包含 `manifest.json` 的目录）。
5. 成功加载后，你将在扩展列表中看到 **MOOC Peer Grader**。

---

## 🎯 使用指南

1. 打开并登录 [中国大学 MOOC](https://www.icourse163.org/)，进入你需要进行同学互评的页面。
2. 点击 Edge 浏览器右上角的扩展图标，找到并打开 **MOOC Peer Grader** 插件弹窗。
3. 参数设置：
   * **Papers to grade**：需要评估的作业份数（默认为 `5`）。
   * **Auto-submit and continue**：勾选此项，插件在填完分数和评语后会自动点击提交并切换到下一份作业。**初次使用建议先取消勾选**，进行人工确认。
4. 点击 **“Start”** 按钮，插件将开始自动化评分流程。

### ⚠️ 运行模式说明 (Dry Run)
* **安全测试模式（未勾选 Auto-submit）**：插件会自动识别第一份作业的图片和参考答案，并将大模型给出的分数、点评自动填入页面表单中，**但不会自动点击提交**。你可以检查大模型的打分准确度与评语是否合适。
* **完全托管模式（已勾选 Auto-submit）**：插件会自动填写、自动提交、自动翻页，直到完成你所设定的作业份数。

---

## 📝 常见问题与注意事项

* **代码修改后如何生效？**
  如果你修改了浏览器插件的代码（例如 `content.js` 或 `popup.js`），需要回到 `edge://extensions/` 页面，找到 **MOOC Peer Grader**，点击右下角的 **“刷新/重新加载” (Reload)** 按钮，修改才会生效。
* **网络请求失败？**
  请确保你的本地中转服务 (`npm start`) 处于运行状态，并且你的网络能够正常访问你所配置的大模型 API 地址。如果使用了科学上网，请确保终端/Node.js 进程也能正确走代理。
* **安全警示**：
  自动提交会将数据直接写入第三方教育网站。在进行大规模评分前，请务必先通过“安全测试模式”进行 1-2 次打分校验，确保大模型生成的打分和评语符合你的预期。
