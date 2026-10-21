---
title: Set up AI models
category: AI
order: 18
summary: Connect a model provider, choose a model for each task and control cost and privacy.
topics: ai, models, provider, anthropic, openai, ollama, bedrock, azure, budget, local-only, redaction, api key
---

# Set up AI models

Tracewise works without AI. With AI, it writes better step names, defects, test cases, scripts and summaries, and it can heal locators, read screenshots, transcribe voice notes and answer questions about your sessions.

You bring your own key. Tracewise calls the provider directly from your computer.

## Add a provider

1. Go to [Settings → AI models](#/settings/ai).
2. Click **Add provider**.
3. Choose the **Provider**: Anthropic, OpenAI, OpenRouter, Google Gemini, Mistral, Groq, DeepSeek, Azure OpenAI, AWS Bedrock, Ollama, LM Studio or any OpenAI-compatible endpoint.
4. Paste the API key. Keys are stored in your operating system keychain.
5. Click **Test connection**.

> **Tip:** To keep all data on your computer, use Ollama or LM Studio and turn on **Local-only mode**.

## Choose models

Under **Use this model for every task**, choose one model for everything. To use different models, open **Model for each task**:

| Task | Advice |
| --- | --- |
| Step clean-up, Session summaries | A fast, cheap model works well |
| Defect writing, Test cases | Use a strong model |
| Playwright scripts | Use a strong coding model |
| Screenshot analysis | Needs a vision-capable model |
| Voice transcription | A speech-to-text model, for example `whisper-1` |
| Locator healing, Session search, Report translation | A strong general model |

The model picker shows the context size and price of each model. Click the star to keep a model at the top.

Add a **Fallback** to a task. When the first model fails or hits a rate limit, Tracewise uses the next one.

## Privacy and spend

Under **Privacy and spend**:

- **Redact before every AI call** — removes emails, card numbers, tokens and your masking patterns from text before it leaves your computer.
- **Local-only mode** — only local providers (Ollama, LM Studio) are used.
- **Monthly budget** and **Budget alert at** — Tracewise warns you at the alert level and stops AI calls when the budget is spent.

The Home screen shows **AI spend this month**.

To change what the AI is told for each task, see [Prompts](guide:prompts).
