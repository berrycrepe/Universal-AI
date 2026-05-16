import React, { useEffect, useReducer } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const STORAGE_KEY = "universal-ai-workbench-state-v7";

const PROVIDER_PRESETS = {
  openai: {
    baseUrl: "https://api.openai.com/v1",
    models: ["gpt-5.5", "gpt-5.4", "gpt-5.4-mini"],
    kind: "openai-compatible",
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    models: ["openai/gpt-5.5", "anthropic/claude-sonnet-4.5", "google/gemini-2.5-pro"],
    kind: "openai-compatible",
  },
  anthropic: {
    baseUrl: "https://api.anthropic.com/v1",
    models: ["claude-opus-4-5", "claude-sonnet-4-5", "claude-haiku-4-5"],
    kind: "native",
  },
  claude: {
    baseUrl: "https://api.anthropic.com/v1",
    models: ["claude-opus-4-5", "claude-sonnet-4-5", "claude-haiku-4-5"],
    kind: "native",
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: ["gemini-2.5-pro", "gemini-2.5-flash"],
    kind: "native",
  },
  google: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: ["gemini-2.5-pro", "gemini-2.5-flash"],
    kind: "native",
  },
  groq: {
    baseUrl: "https://api.groq.com/openai/v1",
    models: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"],
    kind: "openai-compatible",
  },
  mistral: {
    baseUrl: "https://api.mistral.ai/v1",
    models: ["mistral-large-latest", "mistral-small-latest"],
    kind: "openai-compatible",
  },
  xai: {
    baseUrl: "https://api.x.ai/v1",
    models: ["grok-4", "grok-4-fast"],
    kind: "openai-compatible",
  },
  ollama: {
    baseUrl: "http://localhost:11434",
    models: ["llama3.2", "qwen2.5-coder", "mistral"],
    kind: "local",
  },
};

const DEFAULT_SYSTEM_PROMPT = "You are a helpful AI collaborator inside Universal AI Workbench.";
const MAX_FILE_CHARS = 16000;

const defaultProject = () => ({
  id: "project-default",
  name: "Personal workspace",
  icon: "folder",
  iconColor: "#bdb8ac",
  open: true,
  createdAt: Date.now(),
});

const defaultSettings = () => ({
  answerLength: "normal",
  showUsage: true,
  showResponseTime: true,
  showAssistantName: true,
});

const PROJECT_ICONS = ["folder", "code", "article", "design_services", "science", "school", "work", "terminal"];

const defaultDraft = () => ({
  projectId: null,
  providerId: "",
  model: "",
  files: [],
});

const defaultState = () => {
  return {
    activeView: "chat",
    activeProjectId: null,
    activeChatId: null,
    draft: defaultDraft(),
    editingProjectId: null,
    projectDialogOpen: false,
    projectDialogMode: "create",
    editingProjectDialogId: null,
    projectDraft: { name: "", icon: "folder", iconColor: "#bdb8ac" },
    searchQuery: "",
    activeSettingsSection: "providers",
    projectMenuOpen: false,
    providerDraft: { name: "", apiKey: "" },
    lastProviderId: "",
    lastModel: "",
    settings: defaultSettings(),
    usage: { total: 0, input: 0, output: 0, byProvider: {} },
    files: [],
    sidebarFolded: false,
    projectsOpen: true,
    filesOpen: true,
    providers: [],
    projects: [],
    chats: [],
  };
};

let state = loadState();
let isSending = false;
let transientNotice = "";
let openMenu = null;
let openChatMenuId = null;
let rerender = () => {};

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!stored) return defaultState();
    const fresh = defaultState();
    const projects = Array.isArray(stored.projects) ? stored.projects : fresh.projects;
    return {
      ...fresh,
      ...stored,
      providers: Array.isArray(stored.providers) ? stored.providers : [],
      projects: projects.map((project) => ({ open: true, icon: "folder", iconColor: "#bdb8ac", ...project, files: undefined })),
      chats: Array.isArray(stored.chats) ? stored.chats : [],
      draft: { ...fresh.draft, ...(stored.draft || {}) },
      settings: { ...fresh.settings, ...(stored.settings || {}) },
      usage: { ...fresh.usage, ...(stored.usage || {}), byProvider: { ...(stored.usage?.byProvider || {}) } },
      files: Array.isArray(stored.files) ? stored.files : [],
      providerDraft: { name: "", apiKey: "", ...(stored.providerDraft || {}) },
      projectDraft: { name: "", icon: "folder", iconColor: "#bdb8ac", ...(stored.projectDraft || {}) },
      editingProjectId: stored.editingProjectId || null,
      projectDialogOpen: false,
      projectDialogMode: "create",
      editingProjectDialogId: null,
      projectMenuOpen: false,
      searchQuery: stored.searchQuery || "",
      activeSettingsSection: stored.activeSettingsSection || "providers",
      lastProviderId: stored.lastProviderId || "",
      lastModel: stored.lastModel || "",
      activeProjectId: stored.activeProjectId || null,
    };
  } catch {
    return defaultState();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function persistAndRender() {
  saveState();
  render();
}

function activeProject() {
  return state.projects.find((project) => project.id === state.activeProjectId) || null;
}

function activeChat() {
  return state.chats.find((chat) => chat.id === state.activeChatId) || null;
}

function currentConversation() {
  return activeChat() || state.draft;
}

function activeProvider(providerId = currentConversation().providerId) {
  return state.providers.find((provider) => provider.id === providerId) || null;
}

function selectedFiles(conversation = currentConversation()) {
  return conversation.files || [];
}

function chatFiles(chat = activeChat()) {
  if (!chat) return [];
  return (chat.messages || []).flatMap((message) => message.attachments || []);
}

function recentImageFiles(chat = activeChat()) {
  if (!chat) return [];
  return [...(chat.messages || [])]
    .reverse()
    .flatMap((message) => message.attachments || [])
    .filter((file) => file.type?.startsWith("image/") && file.dataUrl)
    .slice(0, 4);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderMarkdownLite(text) {
  return escapeHtml(text)
    .replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/^### (.*)$/gm, "<h3>$1</h3>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/^# (.*)$/gm, "<h1>$1</h1>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/^- (.*)$/gm, "<span class=\"md-bullet\">$1</span>")
    .replace(/\n/g, "<br />");
}

function smartTitle(prompt) {
  const cleaned = prompt
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const stop = new Set(["the", "a", "an", "to", "for", "with", "and", "or", "but", "can", "you", "please", "i", "me", "my"]);
  const words = cleaned
    .split(" ")
    .filter((word) => word && !stop.has(word.toLowerCase()))
    .slice(0, 6);
  const title = words.join(" ") || cleaned.slice(0, 46) || "New chat";
  return title.charAt(0).toUpperCase() + title.slice(1, 54);
}

function providerPreset(name) {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const [key, preset] of Object.entries(PROVIDER_PRESETS)) {
    if (normalized.includes(key)) return preset;
  }
  return {
    baseUrl: "https://api.openai.com/v1",
    models: ["model-name"],
    kind: "openai-compatible",
  };
}

function setNotice(message) {
  transientNotice = message;
  render();
  window.clearTimeout(setNotice.timeout);
  setNotice.timeout = window.setTimeout(() => {
    transientNotice = "";
    render();
  }, 3800);
}

function icon(name, className = "") {
  return `<span class="material-symbols-rounded ${className}" aria-hidden="true">${escapeHtml(name)}</span>`;
}

function safeColor(value, fallback = "#bdb8ac") {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function projectIcon(project, className = "") {
  return `<span class="material-symbols-rounded ${className}" style="color: ${safeColor(project?.iconColor)}" aria-hidden="true">${escapeHtml(project?.icon || "folder")}</span>`;
}

function startDraftChat(projectId = null) {
  const lastProvider = state.providers.find((provider) => provider.id === state.lastProviderId);
  const provider = lastProvider || state.providers[0];
  const model = provider
    ? provider.models?.includes(state.lastModel)
      ? state.lastModel
      : provider.selectedModel || provider.models?.[0] || ""
    : "";
  state.activeChatId = null;
  state.activeProjectId = projectId;
  state.activeView = "chat";
  state.draft = {
    projectId,
    providerId: provider?.id || "",
    model,
    files: [],
  };
  persistAndRender();
}

function createProject() {
  state.projectDialogOpen = true;
  state.projectDialogMode = "create";
  state.editingProjectDialogId = null;
  state.projectDraft = { name: "", icon: "folder", iconColor: "#bdb8ac" };
  persistAndRender();
}

function saveProjectFromDialog() {
  const name = state.projectDraft.name.trim();
  if (!name) {
    setNotice("Project name is required.");
    return;
  }
  if (state.projectDialogMode === "edit") {
    const project = state.projects.find((item) => item.id === state.editingProjectDialogId);
    if (project) {
      project.name = name;
      project.icon = state.projectDraft.icon || project.icon || "folder";
      project.iconColor = safeColor(state.projectDraft.iconColor, project.iconColor || "#bdb8ac");
    }
    state.projectDialogOpen = false;
    state.projectDialogMode = "create";
    state.editingProjectDialogId = null;
    state.projectDraft = { name: "", icon: "folder", iconColor: "#bdb8ac" };
    persistAndRender();
    return;
  }
  const lastProvider = state.providers.find((provider) => provider.id === state.lastProviderId) || state.providers[0];
  const lastModel = lastProvider?.models?.includes(state.lastModel)
    ? state.lastModel
    : lastProvider?.selectedModel || lastProvider?.models?.[0] || "";
  const project = {
    id: `project-${crypto.randomUUID()}`,
    name,
    icon: state.projectDraft.icon || "folder",
    iconColor: safeColor(state.projectDraft.iconColor),
    open: true,
    createdAt: Date.now(),
  };
  state.projects.unshift(project);
  state.activeProjectId = project.id;
  state.activeChatId = null;
  state.activeView = "chat";
  state.draft = {
    ...defaultDraft(),
    projectId: project.id,
    providerId: lastProvider?.id || "",
    model: lastModel,
  };
  state.projectDialogOpen = false;
  state.projectDialogMode = "create";
  state.projectDraft = { name: "", icon: "folder", iconColor: "#bdb8ac" };
  persistAndRender();
}

function deleteActiveChat() {
  if (!state.activeChatId) {
    startDraftChat();
    return;
  }
  deleteChat(state.activeChatId);
}

function deleteChat(chatId) {
  state.chats = state.chats.filter((chat) => chat.id !== chatId);
  if (state.activeChatId === chatId) state.activeChatId = null;
  persistAndRender();
}

function appShell() {
  const settingsMode = state.activeView === "settings";
  return `
    <div class="workspace-shell">
      <aside class="sidebar ${state.sidebarFolded ? "sidebar-collapsed" : ""}">
        ${settingsMode ? settingsSidebar() : mainSidebar()}
      </aside>

      <main class="main">
        <div class="content-frame">
          ${state.activeView === "settings" ? settingsView() : state.activeView === "files" ? filesView() : chatView()}
        </div>
      </main>
    </div>
    ${state.projectDialogOpen ? projectDialog() : ""}
    ${transientNotice ? `<div class="toast">${escapeHtml(transientNotice)}</div>` : ""}
  `;
}

function mainSidebar() {
  return `
    <div class="sidebar-top">
      <div class="sidebar-brand-row">
        <div class="app-name">Universal AI</div>
        <button class="sidebar-hold-icon" data-action="toggle-sidebar" title="${state.sidebarFolded ? "Open sidebar" : "Fold sidebar"}">
          <span class="sidebar-mini-logo">${icon("auto_awesome")}</span>
          <span class="sidebar-fold-symbol">${icon(state.sidebarFolded ? "left_panel_open" : "left_panel_close")}</span>
        </button>
      </div>
      <button class="new-chat-button" data-action="new-chat">${icon("edit_square")}<span class="nav-text">New chat</span></button>
      <label class="search-box">
        ${icon("search")}
        <input data-field="search" value="${escapeHtml(state.searchQuery)}" placeholder="Search chat" />
      </label>
    </div>

    <button class="sidebar-main-button ${state.activeView === "files" ? "active" : ""}" data-action="view-files">
      ${icon("folder_open")}<span class="nav-text">Files</span>
    </button>

    <section class="projects-tree">
      <button class="section-toggle" data-action="toggle-projects">
        <span>Projects</span>
        <span class="section-chevron"><span class="chevron ${state.projectsOpen ? "open" : ""}"></span></span>
      </button>
      ${
        state.projectsOpen
          ? `<div class="project-list">
              ${visibleProjects().map(projectNode).join("")}
              ${state.projects.length > visibleProjects().length ? `<button class="plain-action" data-action="show-more-projects">... More</button>` : ""}
              <button class="plain-action" data-action="new-project">${icon("add")}New project</button>
            </div>`
          : ""
      }
    </section>

    <section class="chats-tree">
      <div class="sidebar-label">Recent</div>
      <div class="top-chats">
        ${filteredChats(null).map(chatButton).join("")}
      </div>
    </section>

    <div class="sidebar-bottom">
      <button data-action="view-settings">${icon("settings")}<span class="nav-text">Settings</span></button>
    </div>
  `;
}

function settingsSidebar() {
  const section = state.activeSettingsSection;
  return `
    <div class="sidebar-top">
      <div class="sidebar-brand-row">
        <div class="app-name">Settings</div>
        <button class="sidebar-hold-icon" data-action="toggle-sidebar" title="${state.sidebarFolded ? "Open sidebar" : "Fold sidebar"}">
          <span class="sidebar-mini-logo">${icon("auto_awesome")}</span>
          <span class="sidebar-fold-symbol">${icon(state.sidebarFolded ? "left_panel_open" : "left_panel_close")}</span>
        </button>
      </div>
    </div>
    <nav class="settings-nav left-settings-nav">
      <button class="${section === "providers" ? "active" : ""}" data-action="settings-section" data-section="providers">${icon("key")}Providers</button>
      <button class="${section === "response" ? "active" : ""}" data-action="settings-section" data-section="response">${icon("tune")}Response</button>
      <button class="${section === "usage" ? "active" : ""}" data-action="settings-section" data-section="usage">${icon("monitoring")}Usage</button>
    </nav>
    <div class="sidebar-bottom">
      <button class="settings-exit" data-action="view-chat">${icon("logout")}<span class="nav-text">Exit</span></button>
    </div>
  `;
}

function filteredChats(projectId) {
  const query = state.searchQuery.trim().toLowerCase();
  return state.chats.filter((chat) => {
    const projectMatches = projectId ? chat.projectId === projectId : !chat.projectId;
    if (!projectMatches) return false;
    if (!query) return true;
    return chat.title.toLowerCase().includes(query) || chat.messages.some((message) => message.content.toLowerCase().includes(query));
  });
}

function visibleProjects() {
  if (state.searchQuery.trim()) return state.projects;
  return state.showAllProjects ? state.projects : state.projects.slice(0, 6);
}

function projectNode(project) {
  const chats = filteredChats(project.id);
  const isEditing = state.editingProjectId === project.id;
  return `
    <article class="project-node ${project.id === state.activeProjectId ? "active" : ""}">
      <div class="project-title-row">
        <button class="project-icon-toggle" data-action="toggle-project" data-project-id="${project.id}" title="${project.open ? "Fold project" : "Open project"}">
          ${projectIcon(project, "project-symbol")}
          <span class="project-hover-chevron"><span class="chevron ${project.open ? "open" : ""}"></span></span>
        </button>
        <button class="project-title" data-action="select-project" data-project-id="${project.id}">
          <span>${escapeHtml(project.name)}</span>
        </button>
      </div>
      ${
        project.open
          ? `<div class="project-inline">
              ${
                isEditing
                  ? `<input data-project-field="name" data-project-id="${project.id}" value="${escapeHtml(project.name)}" aria-label="Project name" />`
                  : ""
              }
              <div class="nested-chats">
                ${chats.map(chatButton).join("")}
              </div>
            </div>`
          : ""
      }
    </article>
  `;
}

function activeProjectMenu(project) {
  if (!project || !state.projectMenuOpen) return "";
  return `
    <div class="project-menu">
      <button data-action="new-project-chat" data-project-id="${project.id}">${icon("add")}New chat</button>
      <button data-action="edit-project" data-project-id="${project.id}">${icon("edit")}Edit</button>
      <button class="danger" data-action="delete-project" data-project-id="${project.id}">${icon("delete")}Delete project</button>
    </div>
  `;
}

function chatButton(chat) {
  return `
    <div class="chat-row ${chat.id === state.activeChatId ? "active" : ""}">
      <button class="chat-item" data-action="select-chat" data-id="${chat.id}">
        <span>${escapeHtml(chat.title)}</span>
        <small>${escapeHtml(activeProvider(chat.providerId)?.name || "AI")}</small>
      </button>
      <div class="chat-menu-area">
        <button class="chat-menu-trigger" data-action="toggle-chat-menu" data-chat-id="${chat.id}" title="Chat options">${icon("more_horiz")}</button>
        ${chatMenu(chat)}
      </div>
    </div>
  `;
}

function chatMenu(chat) {
  if (!chat || openChatMenuId !== chat.id) return "";
  return `
    <div class="project-menu chat-menu">
      <button data-action="edit-chat" data-chat-id="${chat.id}">${icon("edit")}Edit</button>
      <button class="danger" data-action="delete-chat-id" data-id="${chat.id}">${icon("delete")}Delete</button>
    </div>
  `;
}

function fileSidebarItem(file) {
  return `
    <button class="file-sidebar-item" data-action="view-files" title="${escapeHtml(file.name)}">
      ${icon(file.source === "ai" ? "note_stack" : "draft")}
      <span>${escapeHtml(file.name)}</span>
    </button>
  `;
}

function filesView() {
  return `
    <section class="files-surface">
      <header class="panel-header">
        <div>
          <h1>Files</h1>
          <p>Files uploaded in chat and files generated by AI.</p>
        </div>
      </header>
      <div class="files-page">
        ${state.files.map(fileCard).join("")}
      </div>
    </section>
  `;
}

function fileCard(file) {
  const displayContent = file.content || `${file.name}\nType: ${file.type || "unknown"}\nSize: ${formatBytes(file.size || 0)}`;
  return `
    <details class="file-card">
      <summary>
        <div>
          <strong>${escapeHtml(file.name)}</strong>
          <span>${escapeHtml(file.source === "ai" ? "AI generated" : "Used in chat")}</span>
        </div>
        <button class="ghost-button danger" data-action="delete-workspace-file" data-file-id="${file.id}">${icon("delete")}</button>
      </summary>
      <div class="file-card-body">
        ${file.dataUrl && file.type?.startsWith("image/") ? `<img class="file-preview-image" src="${escapeHtml(file.dataUrl)}" alt="${escapeHtml(file.name)}" />` : ""}
        <pre><code>${escapeHtml(displayContent)}</code></pre>
      </div>
    </details>
  `;
}

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (!value) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function projectDialog() {
  const isEdit = state.projectDialogMode === "edit";
  return `
    <div class="modal-backdrop">
      <form class="project-dialog" data-form="project">
        <header>
          <h2>${isEdit ? "Edit project" : "New project"}</h2>
          <button type="button" data-action="cancel-project-dialog">${icon("close")}</button>
        </header>
        <label>
          <span>Project name</span>
          <input name="name" data-project-draft-field="name" value="${escapeHtml(state.projectDraft.name)}" placeholder="Project name" autofocus />
        </label>
        <div class="icon-choices">
          ${PROJECT_ICONS.map((item) => `
            <button type="button" class="${state.projectDraft.icon === item ? "selected" : ""}" data-action="choose-project-icon" data-icon="${item}">
              ${projectIcon({ icon: item, iconColor: state.projectDraft.iconColor }, "project-choice-icon")}
            </button>
          `).join("")}
        </div>
        <label>
          <span>Icon color</span>
          <input type="color" data-project-draft-field="iconColor" value="${safeColor(state.projectDraft.iconColor)}" />
        </label>
        <footer>
          <button type="button" class="ghost-button" data-action="cancel-project-dialog">Cancel</button>
          <button type="submit" class="primary-action">${isEdit ? "Save" : "Create"}</button>
        </footer>
      </form>
    </div>
  `;
}

function providerOptions(selectedProviderId) {
  if (!state.providers.length) return `<option value="">No provider</option>`;
  return state.providers
    .map((provider) => `<option value="${provider.id}" ${selectedProviderId === provider.id ? "selected" : ""}>${escapeHtml(provider.name)}</option>`)
    .join("");
}

function providerMenu(selectedProviderId) {
  const selected = activeProvider(selectedProviderId);
  return `
    <div class="menu-field">
      <button type="button" class="menu-trigger" data-action="toggle-menu" data-menu="provider">
        <span>${escapeHtml(selected?.name || "No provider")}</span>
        <span class="menu-caret"></span>
      </button>
      ${
        openMenu === "provider"
          ? `<div class="menu-popover">
              ${
                state.providers.length
                  ? state.providers
                      .map(
                        (provider) => `
                          <button type="button" class="${provider.id === selectedProviderId ? "selected" : ""}" data-action="choose-provider" data-provider="${provider.id}">
                            <strong>${escapeHtml(provider.name)}</strong>
                            <span>${escapeHtml(provider.selectedModel || provider.models?.[0] || "No model")}</span>
                          </button>
                        `,
                      )
                      .join("")
                  : `<div class="menu-empty">Add a provider first</div>`
              }
            </div>`
          : ""
      }
    </div>
  `;
}

function modelOptions(providerId, selectedModel) {
  const provider = activeProvider(providerId);
  if (!provider) return `<option value="">No model</option>`;
  return (provider.models || [])
    .map((model) => `<option value="${escapeHtml(model)}" ${selectedModel === model ? "selected" : ""}>${escapeHtml(model)}</option>`)
    .join("");
}

function modelMenu(providerId, selectedModel) {
  const provider = activeProvider(providerId);
  return `
    <div class="menu-field model-menu">
      <button type="button" class="menu-trigger" data-action="toggle-menu" data-menu="model">
        <span>${escapeHtml(selectedModel || "No model")}</span>
        <span class="menu-caret"></span>
      </button>
      ${
        openMenu === "model"
          ? `<div class="menu-popover">
              ${
                provider?.models?.length
                  ? provider.models
                      .map(
                        (model) => `
                          <button type="button" class="${model === selectedModel ? "selected" : ""}" data-action="choose-model" data-model="${escapeHtml(model)}">
                            <strong>${escapeHtml(model)}</strong>
                            <span>${escapeHtml(provider.name)}</span>
                          </button>
                        `,
                      )
                      .join("")
                  : `<div class="menu-empty">No models configured</div>`
              }
            </div>`
          : ""
      }
    </div>
  `;
}

function chatView() {
  const chat = activeChat();
  const conversation = currentConversation();
  const hasMessages = !!chat?.messages?.length;
  const project = chat?.projectId
    ? state.projects.find((item) => item.id === chat.projectId)
    : conversation.projectId
      ? state.projects.find((item) => item.id === conversation.projectId)
      : null;
  return `
    <section class="chat-surface ${hasMessages ? "thread-mode" : "home-mode"} ${project ? "project-context" : ""}">
      ${
        hasMessages
          ? `<header class="thread-header">
              <div class="thread-title">${escapeHtml(chat.title)}</div>
              <div class="thread-tools chat-menu-area">
                <button class="ghost-button" data-action="toggle-chat-menu" data-chat-id="${chat.id}" title="Chat options">${icon("more_horiz")}</button>
                ${chatMenu(chat)}
              </div>
            </header>`
          : project
            ? `<header class="thread-header empty-thread-header">
                <span>${icon(project.icon || "folder")} ${escapeHtml(project.name)}</span>
                <div class="thread-tools">
                  <button class="ghost-button" data-action="toggle-project-menu">${icon("more_horiz")}</button>
                  ${activeProjectMenu(project)}
                </div>
              </header>`
            : ""
      }
      <section class="messages" aria-live="polite">
        ${
          hasMessages
            ? chat.messages.map(messageBubble).join("")
            : `<div class="home-stage">
                <h1>What should we work on?</h1>
                <p>${project ? `Project: ${escapeHtml(project.name)}` : "General chat. It will not belong to a project."}</p>
                ${composerMarkup(conversation, true)}
              </div>`
        }
        ${isSending ? `<article class="message assistant pending">${state.settings.showAssistantName ? `<strong>${escapeHtml(conversation.model || activeProvider(conversation.providerId)?.name || "AI")}</strong>` : ""}<p>Thinking...</p></article>` : ""}
      </section>
      ${hasMessages ? composerMarkup(conversation, false) : ""}
    </section>
  `;
}

function composerMarkup(conversation, isHome) {
  return `
    <form class="prompt-panel ${isHome ? "home-composer" : ""}" data-form="composer">
      <textarea name="message" rows="2" placeholder="${state.providers.length ? "Ask anything..." : "Add a provider first, then start chatting."}" ${isSending ? "disabled" : ""}></textarea>
      <div class="file-picker-row">
        ${(conversation.files || []).map(pendingFileChip).join("")}
        <button type="button" class="plain-action inline" data-action="focus-file-upload">Attach file</button>
        <input id="chat-file-upload" class="visually-hidden" type="file" multiple />
      </div>
      <div class="prompt-controls">
        ${providerMenu(conversation.providerId)}
        ${modelMenu(conversation.providerId, conversation.model)}
        <span class="prompt-spacer"></span>
        <button type="submit" class="send-button" title="Send" ${isSending || !state.providers.length ? "disabled" : ""}>Send</button>
      </div>
    </form>
  `;
}

function pendingFileChip(file) {
  if (file.type?.startsWith("image/") && file.dataUrl) {
    return `
      <span class="file-chip image-file-chip">
        <img src="${escapeHtml(file.dataUrl)}" alt="${escapeHtml(file.name)}" />
        <button type="button" data-action="delete-file" data-file-id="${file.id}" title="Remove file">x</button>
      </span>
    `;
  }
  return `
    <span class="file-chip">
      ${escapeHtml(file.name)}
      <button type="button" data-action="delete-file" data-file-id="${file.id}" title="Remove file">x</button>
    </span>
  `;
}

function messageBubble(message) {
  const assistantName = message.role === "assistant" && state.settings.showAssistantName ? message.aiName || "AI" : "";
  return `
    <article class="message ${message.role}">
      ${assistantName ? `<strong>${escapeHtml(assistantName)}</strong>` : ""}
      ${message.role === "assistant" && state.settings.showResponseTime && message.durationMs ? `<small class="response-time">${formatDuration(message.durationMs)}</small>` : ""}
      <p>${renderMarkdownLite(message.content)}</p>
      ${message.attachments?.length ? `<div class="message-files">${message.attachments.map(messageFileChip).join("")}</div>` : ""}
      ${state.settings.showUsage && message.usage ? `<small class="usage-line">${escapeHtml(formatUsage(message.usage))}</small>` : ""}
    </article>
  `;
}

function messageFileChip(file) {
  if (file.type?.startsWith("image/") && file.dataUrl) {
    return `<span class="message-image-only"><img src="${escapeHtml(file.dataUrl)}" alt="" /></span>`;
  }
  return `
    <span class="message-file-chip">
      ${icon(file.type?.startsWith("image/") ? "image" : "draft")}
      <span>${escapeHtml(file.name)}</span>
    </span>
  `;
}

function formatDuration(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`;
}

function formatUsage(usage) {
  if (!usage || typeof usage !== "object") return "";
  const pairs = Object.entries(usage)
    .filter(([, value]) => typeof value === "number" || typeof value === "string")
    .slice(0, 4)
    .map(([key, value]) => `${key}: ${value}`);
  return pairs.join(" / ");
}

function settingsView() {
  const section = state.activeSettingsSection;
  return `
    <section class="settings-surface">
      <div class="settings-content">
        <header class="panel-header">
          <div>
            <h1>${section === "providers" ? "Providers" : section === "response" ? "Response" : "Usage"}</h1>
            <p>${section === "providers" ? "Add only the AI providers you use." : section === "response" ? "Control answer length and metadata display." : "Track token usage returned by providers."}</p>
          </div>
        </header>
        ${section === "providers" ? providersSettings() : section === "response" ? responseSettings() : usageSettings()}
      </div>
    </section>
  `;
}

function providersSettings() {
  return `
    <div class="providers-page">
      <form class="provider-add" data-form="provider">
        <input name="name" value="${escapeHtml(state.providerDraft.name)}" placeholder="Provider name, e.g. OpenAI" autocomplete="off" />
        <input name="apiKey" value="${escapeHtml(state.providerDraft.apiKey)}" placeholder="API key" autocomplete="off" type="password" />
        <button type="submit">Add</button>
      </form>
      <div class="provider-list">
        ${state.providers.length ? state.providers.map(providerRow).join("") : `<div class="empty-panel">No providers yet. Add a name and API key above.</div>`}
      </div>
    </div>
  `;
}

function responseSettings() {
  return `
    <div class="providers-page">
      <section class="settings-strip">
        <label>
          <span>Answer length</span>
          <select data-setting-field="answerLength">
            <option value="short" ${state.settings.answerLength === "short" ? "selected" : ""}>Short</option>
            <option value="normal" ${state.settings.answerLength === "normal" ? "selected" : ""}>Normal</option>
            <option value="long" ${state.settings.answerLength === "long" ? "selected" : ""}>Long</option>
          </select>
        </label>
        <label class="check-row">
          <input type="checkbox" data-setting-field="showUsage" ${state.settings.showUsage ? "checked" : ""} />
          <span>Show token usage when the provider returns it</span>
        </label>
        <label class="check-row">
          <input type="checkbox" data-setting-field="showResponseTime" ${state.settings.showResponseTime ? "checked" : ""} />
          <span>Show response time at the top of answers</span>
        </label>
        <label class="check-row">
          <input type="checkbox" data-setting-field="showAssistantName" ${state.settings.showAssistantName ? "checked" : ""} />
          <span>Show AI model name above answers</span>
        </label>
      </section>
    </div>
  `;
}

function usageSettings() {
  const providers = Object.entries(state.usage.byProvider || {});
  return `
    <div class="providers-page">
      <section class="usage-card">
        <strong>Total tokens</strong>
        <span>${Number(state.usage.total || 0).toLocaleString()}</span>
      </section>
      <section class="usage-grid">
        <div><strong>Input</strong><span>${Number(state.usage.input || 0).toLocaleString()}</span></div>
        <div><strong>Output</strong><span>${Number(state.usage.output || 0).toLocaleString()}</span></div>
      </section>
      <div class="provider-list">
        ${
          providers.length
            ? providers.map(([name, value]) => `<div class="usage-row"><span>${escapeHtml(name)}</span><strong>${Number(value || 0).toLocaleString()}</strong></div>`).join("")
            : `<div class="empty-panel">No token usage returned yet.</div>`
        }
      </div>
    </div>
  `;
}

function providerRow(provider) {
  return `
    <article class="provider-row">
      <div class="provider-main">
        <input data-provider-field="name" data-provider="${provider.id}" value="${escapeHtml(provider.name)}" />
        <input data-provider-field="apiKey" data-provider="${provider.id}" value="${escapeHtml(provider.apiKey)}" type="password" />
      </div>
      <details>
        <summary>Advanced</summary>
        <label>
          <span>Base URL</span>
          <input data-provider-field="baseUrl" data-provider="${provider.id}" value="${escapeHtml(provider.baseUrl)}" />
        </label>
        <label>
          <span>Models</span>
          <textarea rows="3" data-provider-field="models" data-provider="${provider.id}">${escapeHtml((provider.models || []).join("\n"))}</textarea>
        </label>
      </details>
      <div class="provider-actions">
        <select data-provider-field="selectedModel" data-provider="${provider.id}">
          ${(provider.models || []).map((model) => `<option value="${escapeHtml(model)}" ${provider.selectedModel === model ? "selected" : ""}>${escapeHtml(model)}</option>`).join("")}
        </select>
        <button data-action="test-provider" data-provider="${provider.id}">Test</button>
        <button data-action="sync-models" data-provider="${provider.id}">Sync</button>
        <button class="danger" data-action="delete-provider" data-provider="${provider.id}">Remove</button>
      </div>
    </article>
  `;
}

function updateConversation(field, value) {
  const target = activeChat() || state.draft;
  target[field] = value;
  if (field === "providerId") {
    const provider = activeProvider(value);
    target.model = provider?.selectedModel || provider?.models?.[0] || "";
    state.lastProviderId = value;
    state.lastModel = target.model;
  }
  if (field === "model") {
    state.lastProviderId = target.providerId;
    state.lastModel = value;
  }
}

function handleInput(event) {
  const target = event.target;
  if (target.matches("[data-field='chat-title']") && activeChat()) {
    activeChat().title = target.value || "Untitled chat";
    saveState();
  }
  if (target.matches("[data-project-field]")) {
    const project = state.projects.find((item) => item.id === target.dataset.projectId) || activeProject();
    if (project) project[target.dataset.projectField] = target.value || "Untitled project";
    saveState();
  }
  if (target.matches("[data-provider-field]")) {
    const provider = activeProvider(target.dataset.provider);
    if (!provider) return;
    const field = target.dataset.providerField;
    if (field === "models") {
      provider.models = target.value
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      provider.selectedModel = provider.models.includes(provider.selectedModel) ? provider.selectedModel : provider.models[0] || "";
    } else {
      provider[field] = target.value.trim();
    }
    if (field === "selectedModel") {
      state.lastProviderId = provider.id;
      state.lastModel = provider.selectedModel;
    }
    saveState();
  }
  if (target.matches("[data-setting-field]")) {
    const field = target.dataset.settingField;
    state.settings[field] = target.type === "checkbox" ? target.checked : target.value;
    saveState();
  }
  if (target.matches("[data-project-draft-field]")) {
    state.projectDraft[target.dataset.projectDraftField] = target.value;
    saveState();
  }
  if (target.matches("[data-field='search']")) {
    state.searchQuery = target.value;
    saveState();
    render();
    requestAnimationFrame(() => {
      const input = document.querySelector("[data-field='search']");
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });
  }
}

function handleChange(event) {
  const target = event.target;
  if (target.matches("[data-field='provider']")) {
    updateConversation("providerId", target.value);
    persistAndRender();
  }
  if (target.matches("[data-field='model']")) {
    updateConversation("model", target.value);
    const provider = activeProvider(currentConversation().providerId);
    if (provider) provider.selectedModel = target.value;
    persistAndRender();
  }
  if (target.matches("[data-file-select]")) {
    saveState();
  }
  if (target.id === "chat-file-upload") {
    handleFiles(target.files);
    target.value = "";
  }
  if (target.matches("[data-provider-field], [data-project-field]")) handleInput(event);
  if (target.matches("[data-setting-field]")) handleInput(event);
}

function handleKeydown(event) {
  const target = event.target;
  if (target.matches("[data-form='composer'] textarea") && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    target.closest("form")?.requestSubmit();
  }
}

function chatDropTarget(target) {
  return target?.closest?.(".chat-surface, .prompt-panel, .messages");
}

function handleDragOver(event) {
  if (!chatDropTarget(event.target) || !event.dataTransfer?.types?.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
}

function handleDrop(event) {
  if (!chatDropTarget(event.target) || !event.dataTransfer?.files?.length) return;
  event.preventDefault();
  handleFiles(event.dataTransfer.files);
}

function handlePaste(event) {
  if (!chatDropTarget(event.target) || !event.clipboardData?.files?.length) return;
  handleFiles(event.clipboardData.files);
}

async function handleClick(event) {
  const button = event.target.closest("button");
  if (!button) return;
  const action = button.dataset.action;
  if (!action) return;

  if (!button.closest(".menu-field")) openMenu = null;
  if (!button.closest(".thread-tools")) state.projectMenuOpen = false;
  if (!button.closest(".chat-menu-area")) openChatMenuId = null;
  if (action === "toggle-menu") {
    openMenu = openMenu === button.dataset.menu ? null : button.dataset.menu;
    render();
    return;
  }
  if (action === "choose-provider") {
    updateConversation("providerId", button.dataset.provider);
    openMenu = null;
    persistAndRender();
    return;
  }
  if (action === "choose-model") {
    updateConversation("model", button.dataset.model);
    const provider = activeProvider(currentConversation().providerId);
    if (provider) provider.selectedModel = button.dataset.model;
    openMenu = null;
    persistAndRender();
    return;
  }

  if (action === "new-chat") startDraftChat();
  if (action === "toggle-sidebar") {
    state.sidebarFolded = !state.sidebarFolded;
    persistAndRender();
    return;
  }
  if (action === "view-chat") {
    state.activeView = "chat";
    persistAndRender();
  }
  if (action === "view-settings") {
    state.activeView = "settings";
    persistAndRender();
  }
  if (action === "settings-section") {
    state.activeSettingsSection = button.dataset.section;
    persistAndRender();
    return;
  }
  if (action === "toggle-project-menu") {
    state.projectMenuOpen = !state.projectMenuOpen;
    render();
    return;
  }
  if (action === "toggle-chat-menu") {
    openChatMenuId = openChatMenuId === button.dataset.chatId ? null : button.dataset.chatId;
    render();
    return;
  }
  if (action === "toggle-projects") {
    state.projectsOpen = !state.projectsOpen;
    persistAndRender();
  }
  if (action === "toggle-files") {
    state.filesOpen = !state.filesOpen;
    persistAndRender();
  }
  if (action === "toggle-project") {
    const project = state.projects.find((item) => item.id === button.dataset.projectId);
    if (project) project.open = !project.open;
    persistAndRender();
    return;
  }
  if (action === "edit-project") {
    const project = state.projects.find((item) => item.id === button.dataset.projectId);
    if (project) {
      state.projectDialogOpen = true;
      state.projectDialogMode = "edit";
      state.editingProjectDialogId = project.id;
      state.projectDraft = { name: project.name, icon: project.icon || "folder", iconColor: safeColor(project.iconColor) };
      state.projectMenuOpen = false;
    }
    persistAndRender();
    return;
  }
  if (action === "select-project") {
    state.activeProjectId = button.dataset.projectId;
    state.activeChatId = null;
    startDraftChat(button.dataset.projectId);
    return;
  }
  if (action === "new-project-chat") {
    startDraftChat(button.dataset.projectId);
    return;
  }
  if (action === "delete-project") {
    deleteProject(button.dataset.projectId);
    return;
  }
  if (action === "select-chat") {
    const chat = state.chats.find((item) => item.id === button.dataset.id);
    state.activeChatId = button.dataset.id;
    state.activeProjectId = chat?.projectId || null;
    state.activeView = "chat";
    openChatMenuId = null;
    persistAndRender();
  }
  if (action === "delete-chat-id") {
    deleteChat(button.dataset.id);
    openChatMenuId = null;
    return;
  }
  if (action === "edit-chat") {
    const chat = state.chats.find((item) => item.id === button.dataset.chatId);
    if (chat) {
      const nextTitle = window.prompt("Edit chat name", chat.title);
      if (nextTitle !== null && nextTitle.trim()) chat.title = nextTitle.trim();
    }
    openChatMenuId = null;
    persistAndRender();
    return;
  }
  if (action === "new-project") createProject();
  if (action === "show-more-projects") {
    state.showAllProjects = true;
    persistAndRender();
  }
  if (action === "choose-project-icon") {
    state.projectDraft.icon = button.dataset.icon;
    persistAndRender();
  }
  if (action === "cancel-project-dialog") {
    state.projectDialogOpen = false;
    persistAndRender();
  }
  if (action === "delete-chat") deleteActiveChat();
  if (action === "focus-file-upload") requestAnimationFrame(() => document.querySelector("#chat-file-upload")?.click());
  if (action === "delete-file") deleteFile(button.dataset.fileId);
  if (action === "delete-workspace-file") deleteWorkspaceFile(button.dataset.fileId);
  if (action === "view-files") {
    state.activeView = "files";
    persistAndRender();
  }
  if (action === "delete-provider") deleteProvider(button.dataset.provider);
  if (action === "test-provider") await testProvider(button.dataset.provider);
  if (action === "sync-models") await syncModels(button.dataset.provider);
}

function addProvider(name, apiKey) {
  const preset = providerPreset(name);
  const provider = {
    id: `provider-${crypto.randomUUID()}`,
    name,
    apiKey,
    baseUrl: preset.baseUrl,
    models: preset.models,
    selectedModel: preset.models[0],
    kind: preset.kind,
  };
  state.providers.push(provider);
  if (!state.draft.providerId) {
    state.draft.providerId = provider.id;
    state.draft.model = provider.selectedModel;
  }
  state.providerDraft = { name: "", apiKey: "" };
  persistAndRender();
}

function deleteProvider(providerId) {
  state.providers = state.providers.filter((provider) => provider.id !== providerId);
  if (state.draft.providerId === providerId) {
    state.draft.providerId = state.providers[0]?.id || "";
    state.draft.model = state.providers[0]?.selectedModel || "";
  }
  persistAndRender();
}

function deleteProject(projectId) {
  state.projects = state.projects.filter((project) => project.id !== projectId);
  for (const chat of state.chats) {
    if (chat.projectId === projectId) chat.projectId = null;
  }
  if (state.activeProjectId === projectId) {
    state.activeProjectId = null;
    if (!activeChat()) state.draft.projectId = null;
  }
  state.projectMenuOpen = false;
  persistAndRender();
  setNotice("Project deleted. Its chats were moved to general chats.");
}

function recordUsage(providerName, usage) {
  if (!usage || typeof usage !== "object") return;
  const input = Number(usage.prompt_tokens ?? usage.input_tokens ?? usage.inputTokens ?? 0);
  const output = Number(usage.completion_tokens ?? usage.output_tokens ?? usage.outputTokens ?? 0);
  const total = Number(usage.total_tokens ?? usage.totalTokens ?? input + output ?? 0);
  if (!total && !input && !output) return;
  state.usage.input = Number(state.usage.input || 0) + input;
  state.usage.output = Number(state.usage.output || 0) + output;
  state.usage.total = Number(state.usage.total || 0) + (total || input + output);
  state.usage.byProvider[providerName] = Number(state.usage.byProvider[providerName] || 0) + (total || input + output);
}

function trackFile(file) {
  const index = state.files.findIndex((item) => item.id === file.id);
  if (index >= 0) state.files[index] = file;
  else state.files.unshift(file);
}

function extractGeneratedFiles(content, chatId) {
  const generated = [];
  const pattern = /```file:([^\n`]+)\n([\s\S]*?)```/g;
  let match;
  while ((match = pattern.exec(content))) {
    generated.push({
      id: `file-${crypto.randomUUID()}`,
      name: match[1].trim().replace(/[\\/:*?"<>|]/g, "-") || "generated.txt",
      type: "text/plain",
      content: match[2].trim(),
      source: "ai",
      chatId,
      createdAt: Date.now(),
    });
  }
  return generated;
}

async function handleFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  const conversation = currentConversation();
  conversation.files = conversation.files || [];
  for (const file of files) {
    const isTextLike = isReadableTextFile(file);
    const content = isTextLike ? (await file.text()).slice(0, MAX_FILE_CHARS) : `Binary file: ${file.name}\nType: ${file.type || "unknown"}\nSize: ${formatBytes(file.size)}`;
    const uploaded = {
      id: `file-${crypto.randomUUID()}`,
      name: file.name,
      type: file.type || "application/octet-stream",
      size: file.size,
      content,
      dataUrl: file.type?.startsWith("image/") ? await fileToDataUrl(file) : "",
      source: "user",
      chatId: activeChat()?.id || null,
      createdAt: Date.now(),
    };
    conversation.files.push(uploaded);
    trackFile(uploaded);
  }
  persistAndRender();
  setNotice(`${files.length} file(s) added.`);
}

function isReadableTextFile(file) {
  const name = file.name.toLowerCase();
  return (
    file.type?.startsWith("text/") ||
    /\.(txt|md|json|csv|js|jsx|ts|tsx|html|css|scss|xml|yaml|yml|toml|ini|log|py|java|c|cpp|h|hpp|cs|go|rs|rb|php|sql|sh|ps1)$/i.test(name)
  );
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Unable to read file"));
    reader.readAsDataURL(file);
  });
}

function deleteFile(fileId) {
  const conversation = currentConversation();
  conversation.files = (conversation.files || []).filter((file) => file.id !== fileId);
  state.files = state.files.filter((file) => file.id !== fileId);
  persistAndRender();
}

function deleteWorkspaceFile(fileId) {
  state.files = state.files.filter((file) => file.id !== fileId);
  for (const chat of state.chats) chat.files = (chat.files || []).filter((file) => file.id !== fileId);
  for (const chat of state.chats) {
    for (const message of chat.messages || []) {
      message.attachments = (message.attachments || []).filter((file) => file.id !== fileId);
    }
  }
  state.draft.files = (state.draft.files || []).filter((file) => file.id !== fileId);
  persistAndRender();
}

async function handleSubmit(event) {
  event.preventDefault();
  if (event.target.matches("[data-form='project']")) {
    const data = new FormData(event.target);
    state.projectDraft.name = String(data.get("name") || "").trim();
    saveProjectFromDialog();
    return;
  }
  if (event.target.matches("[data-form='provider']")) {
    const data = new FormData(event.target);
    const name = String(data.get("name") || "").trim();
    const apiKey = String(data.get("apiKey") || "").trim();
    if (!name || !apiKey) {
      setNotice("Provider name and API key are required.");
      return;
    }
    addProvider(name, apiKey);
    return;
  }

  if (!event.target.matches("[data-form='composer']") || isSending) return;
  const content = String(new FormData(event.target).get("message") || "").trim();
  const pendingFiles = [...(currentConversation().files || [])];
  if (!content && !pendingFiles.length) return;
  if (!state.providers.length || !currentConversation().providerId) {
    setNotice("Add a provider first.");
    return;
  }

  let chat = activeChat();
  if (!chat) {
    const draft = state.draft;
    chat = {
      id: `chat-${crypto.randomUUID()}`,
      projectId: draft.projectId || null,
      title: smartTitle(content || pendingFiles.map((file) => file.name).join(" ")),
      providerId: draft.providerId,
      model: draft.model,
      files: [],
      messages: [],
      createdAt: Date.now(),
    };
    state.chats.unshift(chat);
    state.activeChatId = chat.id;
  }

  const visionContext = pendingFiles.length ? [] : recentImageFiles(chat);
  for (const file of pendingFiles) {
    file.chatId = chat.id;
    trackFile(file);
  }
  chat.messages.push({
    role: "user",
    content: content || `Uploaded ${pendingFiles.length === 1 ? "file" : "files"}`,
    attachments: pendingFiles,
    visionAttachments: visionContext,
    createdAt: Date.now(),
  });
  currentConversation().files = [];
  state.draft.files = [];
  event.target.reset();
  isSending = true;
  persistAndRender();

  try {
    const startedAt = performance.now();
    const result = await requestChat(chat);
    const durationMs = performance.now() - startedAt;
    const providerName = activeProvider(chat.providerId)?.name || "AI";
    const aiName = chat.model || providerName;
    recordUsage(providerName, result.usage);
    const aiFiles = extractGeneratedFiles(result.content || "", chat.id);
    for (const file of aiFiles) {
      trackFile(file);
    }
    chat.messages.push({
      role: "assistant",
      content: result.content || "The provider returned an empty response.",
      createdAt: Date.now(),
      usage: result.usage || null,
      durationMs,
      aiName,
    });
  } catch (error) {
    chat.messages.push({
      role: "assistant",
      content: `Request failed: ${error.message}`,
      createdAt: Date.now(),
    });
  } finally {
    isSending = false;
    persistAndRender();
    scrollMessagesToBottom();
  }
}

function imageAttachments(conversation) {
  return (conversation.attachments || [])
    .filter((file) => file.type?.startsWith("image/") && file.dataUrl)
    .map((file) => ({
      id: file.id,
      name: file.name,
      type: file.type,
      dataUrl: file.dataUrl,
    }));
}

function buildSystemPrompt(chat) {
  const files = chatFiles(chat);
  const fileContext = files
    .map((file) => {
      const header = `File: ${file.name}\nType: ${file.type || "unknown"}${file.size ? `\nSize: ${formatBytes(file.size)}` : ""}`;
      return file.type?.startsWith("image/")
        ? `${header}\nImage uploaded. The actual image is attached in chat history for vision-capable models.`
        : `${header}\n${file.content}`;
    })
    .join("\n\n---\n\n");
  const project = chat.projectId ? state.projects.find((item) => item.id === chat.projectId) : null;
  const lengthInstruction = {
    short: "Keep the answer concise unless the user asks for detail.",
    normal: "Use a balanced answer length.",
    long: "Give a thorough answer with useful detail.",
  }[state.settings.answerLength || "normal"];
  return [
    DEFAULT_SYSTEM_PROMPT,
    "When the user asks you to create a file, return it as a fenced block starting with ```file:filename.ext on its own line.",
    lengthInstruction,
    project ? `Project context: ${project.name}` : "",
    fileContext ? `Attached files:\n${fileContext}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function requestChat(chat) {
  const provider = activeProvider(chat.providerId);
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      provider,
      config: provider,
      model: chat.model,
      messages: chat.messages,
      temperature: 0.7,
      systemPrompt: buildSystemPrompt(chat),
    }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || "Request failed.");
  return json;
}

async function testProvider(providerId) {
  const provider = activeProvider(providerId);
  setNotice(`Testing ${provider.name}...`);
  try {
    const response = await fetch("/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider, config: provider }),
    });
    const json = await response.json();
    if (!response.ok) throw new Error(json.error || "Test failed.");
    setNotice(`${provider.name} connected. ${json.models?.length || 0} model(s) found.`);
  } catch (error) {
    setNotice(`${provider.name} failed: ${error.message}`);
  }
}

async function syncModels(providerId) {
  const provider = activeProvider(providerId);
  setNotice(`Syncing ${provider.name} models...`);
  try {
    const response = await fetch("/api/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider, config: provider }),
    });
    const json = await response.json();
    if (!response.ok) throw new Error(json.error || "Model sync failed.");
    provider.models = json.models.length ? json.models : provider.models;
    provider.selectedModel = provider.models[0] || "";
    persistAndRender();
    setNotice(`${provider.name} models updated.`);
  } catch (error) {
    setNotice(`${provider.name} sync failed: ${error.message}`);
  }
}

function scrollMessagesToBottom() {
  requestAnimationFrame(() => {
    const messages = document.querySelector(".messages");
    if (messages) messages.scrollTop = messages.scrollHeight;
  });
}

function render() {
  rerender();
  scrollMessagesToBottom();
}

function App() {
  const [, forceRender] = useReducer((value) => value + 1, 0);

  useEffect(() => {
    rerender = forceRender;
    document.addEventListener("input", handleInput);
    document.addEventListener("change", handleChange);
    document.addEventListener("click", handleClick);
    document.addEventListener("submit", handleSubmit);
    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("dragover", handleDragOver);
    document.addEventListener("drop", handleDrop);
    document.addEventListener("paste", handlePaste);
    return () => {
      document.removeEventListener("input", handleInput);
      document.removeEventListener("change", handleChange);
      document.removeEventListener("click", handleClick);
      document.removeEventListener("submit", handleSubmit);
      document.removeEventListener("keydown", handleKeydown);
      document.removeEventListener("dragover", handleDragOver);
      document.removeEventListener("drop", handleDrop);
      document.removeEventListener("paste", handlePaste);
    };
  }, []);

  useEffect(() => {
    scrollMessagesToBottom();
  });

  return React.createElement("div", {
    dangerouslySetInnerHTML: { __html: appShell() },
  });
}

createRoot(document.querySelector("#app")).render(React.createElement(App));
