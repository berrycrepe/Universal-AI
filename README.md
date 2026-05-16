# Universal AI Workbench

A browser-first AI workbench for projects, files, and provider-selectable chats.

## Run

```bash
npm.cmd run build
npm.cmd run serve
```

Then open http://localhost:4173.

For source development, run `npm.cmd run dev` while the API server is running with `npm.cmd run serve`.

## What is included

- Draft-first chat: clicking New chat does not create a saved chat until a message is sent
- Automatic chat titles from the first user prompt
- General chats that do not belong to a project
- Optional projects that can contain their own chats
- Chat-level file attachments from the composer
- Foldable project list in the sidebar
- Delete controls for chats, projects, providers, and attached files
- Minimal provider settings: add a provider by name and API key, with advanced URL/model controls hidden
- API key, base URL, model list, default model, test, and sync controls for providers
- Local browser persistence with `localStorage`
- Node proxy endpoints for provider calls, avoiding browser CORS issues
- Demo provider, OpenAI-compatible providers, Anthropic, Gemini, and Ollama adapters

## Security note

This first browser MVP stores API keys in local browser storage and sends them only to the local Node server when you test, sync models, or chat. A later desktop version should move secrets into the OS keychain.
