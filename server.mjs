import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = fileURLToPath(new URL(".", import.meta.url));
const distRoot = join(appRoot, "dist");
const port = Number(process.env.PORT || 4173);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const compatibleProviders = new Set([
  "openai",
  "openrouter",
  "groq",
  "mistral",
  "xai",
  "custom-compatible",
]);

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function requireKey(providerId, config) {
  if (providerId === "ollama" || providerId === "demo" || config?.kind === "local") return;
  if (!config?.apiKey) {
    const error = new Error("Add an API key for this provider in Settings first.");
    error.status = 400;
    throw error;
  }
}

function cleanBaseUrl(baseUrl) {
  return String(baseUrl || "").replace(/\/+$/, "");
}

function buildHeaders(providerId, config, provider = {}) {
  if (providerId === "anthropic" || provider.kind === "native" && /anthropic|claude/i.test(provider.name || "")) {
    return {
      "content-type": "application/json",
      "x-api-key": config.apiKey,
      "anthropic-version": "2023-06-01",
    };
  }

  const headers = { "content-type": "application/json" };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
  if (providerId === "openrouter" || /openrouter/i.test(provider.name || "")) {
    headers["HTTP-Referer"] = "http://localhost";
    headers["X-Title"] = "Universal AI Workbench";
  }
  return headers;
}

function normalizeMessages(messages, systemPrompt) {
  const normalized = [];
  if (systemPrompt) normalized.push({ role: "system", content: systemPrompt });
  for (const message of messages || []) {
    if (message.role === "user" || message.role === "assistant") {
      normalized.push({
        role: message.role,
        content: openAiContent(message),
      });
    }
  }
  return normalized;
}

function anthropicMessages(messages) {
  return (messages || [])
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({ role: message.role, content: anthropicContent(message) }));
}

function geminiContents(messages) {
  return (messages || [])
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: geminiParts(message),
    }));
}

function imageAttachments(message) {
  return [...(message.attachments || []), ...(message.visionAttachments || [])].filter((item) => item?.type?.startsWith("image/") && item.dataUrl);
}

function splitDataUrl(dataUrl) {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.*)$/);
  return match ? { mediaType: match[1], data: match[2] } : { mediaType: "image/png", data: "" };
}

function openAiContent(message) {
  const images = imageAttachments(message);
  if (!images.length) return message.content;
  return [
    { type: "text", text: message.content || "Please review the attached image." },
    ...images.map((image) => ({
      type: "image_url",
      image_url: { url: image.dataUrl },
    })),
  ];
}

function anthropicContent(message) {
  const images = imageAttachments(message);
  if (!images.length) return message.content;
  return [
    { type: "text", text: message.content || "Please review the attached image." },
    ...images.map((image) => {
      const parsed = splitDataUrl(image.dataUrl);
      return {
        type: "image",
        source: {
          type: "base64",
          media_type: image.type || parsed.mediaType,
          data: parsed.data,
        },
      };
    }),
  ];
}

function geminiParts(message) {
  const images = imageAttachments(message);
  return [
    { text: message.content || (images.length ? "Please review the attached image." : "") },
    ...images.map((image) => {
      const parsed = splitDataUrl(image.dataUrl);
      return {
        inline_data: {
          mime_type: image.type || parsed.mediaType,
          data: parsed.data,
        },
      };
    }),
  ].filter((part) => part.text || part.inline_data);
}

function ollamaMessages(messages, systemPrompt) {
  const normalized = [];
  if (systemPrompt) normalized.push({ role: "system", content: systemPrompt });
  for (const message of messages || []) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const images = imageAttachments(message).map((image) => splitDataUrl(image.dataUrl).data).filter(Boolean);
    normalized.push({
      role: message.role,
      content: message.content,
      ...(images.length ? { images } : {}),
    });
  }
  return normalized;
}

async function parseProviderResponse(response) {
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }

  if (!response.ok) {
    const message =
      body?.error?.message ||
      body?.message ||
      body?.raw ||
      `Provider request failed with HTTP ${response.status}.`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return body;
}

async function chatWithProvider(body) {
  const { provider, config, model, messages, temperature, systemPrompt } = body;
  const providerId = provider?.id;
  requireKey(providerId, config);

  if (providerId === "demo") {
    const lastUser = [...(messages || [])].reverse().find((message) => message.role === "user");
    const imageCount = imageAttachments(lastUser || {}).length;
    return {
      content:
        "Demo response from the local provider layer.\n\n" +
        `Selected model: ${model || "demo-codex"}\n` +
        `You said: ${lastUser?.content || "Start a chat when you are ready."}\n` +
        (imageCount ? `Attached images: ${imageCount}\n\n` : "\n") +
        "Add a real provider key in Settings, switch the selector above the chat, and this same UI will route the conversation there.",
      usage: null,
    };
  }

  if (compatibleProviders.has(providerId) || provider?.kind === "openai-compatible") {
    const url = `${cleanBaseUrl(config.baseUrl)}/chat/completions`;
    const response = await fetch(url, {
      method: "POST",
      headers: buildHeaders(providerId, config, provider),
      body: JSON.stringify({
        model,
        messages: normalizeMessages(messages, systemPrompt),
        temperature: Number.isFinite(temperature) ? temperature : 0.7,
      }),
    });
    const json = await parseProviderResponse(response);
    return {
      content: json?.choices?.[0]?.message?.content || "",
      usage: json?.usage || null,
    };
  }

  if (providerId === "anthropic" || provider?.kind === "native" && /anthropic|claude/i.test(provider?.name || "")) {
    const response = await fetch(`${cleanBaseUrl(config.baseUrl)}/messages`, {
      method: "POST",
      headers: buildHeaders(providerId, config, provider),
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        temperature: Number.isFinite(temperature) ? temperature : 0.7,
        system: systemPrompt || undefined,
        messages: anthropicMessages(messages),
      }),
    });
    const json = await parseProviderResponse(response);
    return {
      content: (json?.content || []).map((part) => part.text || "").join(""),
      usage: json?.usage || null,
    };
  }

  if (providerId === "gemini" || provider?.kind === "native" && /gemini|google/i.test(provider?.name || "")) {
    const url = `${cleanBaseUrl(config.baseUrl)}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
    const contents = geminiContents(messages);
    if (systemPrompt) {
      contents.unshift({ role: "user", parts: [{ text: `System instructions:\n${systemPrompt}` }] });
    }
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents,
        generationConfig: { temperature: Number.isFinite(temperature) ? temperature : 0.7 },
      }),
    });
    const json = await parseProviderResponse(response);
    return {
      content:
        json?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") ||
        "Gemini returned no text content.",
      usage: json?.usageMetadata || null,
    };
  }

  if (providerId === "ollama" || provider?.kind === "local") {
    const response = await fetch(`${cleanBaseUrl(config.baseUrl)}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages: ollamaMessages(messages, systemPrompt),
        stream: false,
        options: { temperature: Number.isFinite(temperature) ? temperature : 0.7 },
      }),
    });
    const json = await parseProviderResponse(response);
    return {
      content: json?.message?.content || "",
      usage: json?.eval_count ? { eval_count: json.eval_count } : null,
    };
  }

  throw new Error("Unsupported provider.");
}

async function listModels(body) {
  const { provider, config } = body;
  const providerId = provider?.id;
  requireKey(providerId, config);

  if (providerId === "demo") {
    return ["demo-codex", "demo-fast", "demo-thinker"];
  }

  if (compatibleProviders.has(providerId) || provider?.kind === "openai-compatible") {
    const response = await fetch(`${cleanBaseUrl(config.baseUrl)}/models`, {
      headers: buildHeaders(providerId, config, provider),
    });
    const json = await parseProviderResponse(response);
    return (json?.data || []).map((model) => model.id).filter(Boolean).sort();
  }

  if (providerId === "gemini" || provider?.kind === "native" && /gemini|google/i.test(provider?.name || "")) {
    const response = await fetch(`${cleanBaseUrl(config.baseUrl)}/models?key=${encodeURIComponent(config.apiKey)}`);
    const json = await parseProviderResponse(response);
    return (json?.models || [])
      .map((model) => String(model.name || "").replace(/^models\//, ""))
      .filter(Boolean)
      .sort();
  }

  if (providerId === "ollama" || provider?.kind === "local") {
    const response = await fetch(`${cleanBaseUrl(config.baseUrl)}/api/tags`);
    const json = await parseProviderResponse(response);
    return (json?.models || []).map((model) => model.name).filter(Boolean).sort();
  }

  if (providerId === "anthropic" || provider?.kind === "native" && /anthropic|claude/i.test(provider?.name || "")) {
    return provider.defaultModels || provider.models || [];
  }

  return provider.defaultModels || provider.models || [];
}

async function routeApi(req, res, pathname) {
  try {
    const body = await readJson(req);
    if (pathname === "/api/chat") {
      sendJson(res, 200, await chatWithProvider(body));
      return;
    }
    if (pathname === "/api/models") {
      sendJson(res, 200, { models: await listModels(body) });
      return;
    }
    if (pathname === "/api/test") {
      const models = await listModels(body);
      sendJson(res, 200, { ok: true, models });
      return;
    }
    sendJson(res, 404, { error: "Unknown API route." });
  } catch (error) {
    sendJson(res, error.status || 500, {
      error: error.message || "Unexpected server error.",
    });
  }
}

async function serveStatic(req, res, pathname) {
  let root = appRoot;
  try {
    const distStat = await stat(distRoot);
    if (distStat.isDirectory()) root = distRoot;
  } catch {
    root = appRoot;
  }
  const requested = pathname === "/" ? "index.html" : pathname.slice(1);
  const filePath = normalize(join(root, requested));

  if (!filePath.startsWith(root)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const content = await readFile(filePath);
    res.writeHead(200, {
      "content-type": mimeTypes[extname(filePath)] || "application/octet-stream",
    });
    res.end(content);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    await routeApi(req, res, url.pathname);
    return;
  }
  await serveStatic(req, res, decodeURIComponent(url.pathname));
}).listen(port, () => {
  console.log(`Universal AI Workbench running at http://localhost:${port}`);
});
