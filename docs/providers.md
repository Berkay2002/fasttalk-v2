# Providers and add-ons

The screen model is under **Settings → Agents**, memory search and Hindsight under **Memory**, and Piper under **Voice**. FastTalk's built-in vision, voice and notebook run independently. No HQ checkout, plugin host, remote account or vector database is required. These settings apply to the Windows companion. The controlled workflow lab has its own ledger and the original conversation profile is separate.

For project tools and agent-managed memory, see [conversation agents](agents.md). The screen model below is configured separately. These routes apply when **Screen questions** uses the separate provider. Sending screen text or images to an agent instead uses that agent’s session, credentials and tools. The provider test and per-request API dialog below apply only to the separate provider.

The separate vision provider never receives the retained text archive. When a comparison needs an earlier view after pause and FastTalk only has its text, FastTalk reports a switch to local vision. A screen question routed directly to an agent can include previous text observations. With capture paused, new agent requests carry no screen attachment. The agent may remember previously shared turns.

## Choose a model

| Choice | Required setup | Data sent for a screen question |
| --- | --- | --- |
| FastTalk · Qwen3-VL | Included in the offline kit | Current view, optional previous view, OCR, recent conversation and matching local memories to the bundled loopback worker |
| Ollama | A local vision model served on port 11434. Enter the installed model ID. | Question and images to the local [Ollama vision API](https://docs.ollama.com/capabilities/vision) |
| LM Studio | Load a vision model, enable its local server on port 1234 and enter its model ID | Question and images to the local Chat Completions endpoint |
| Codex CLI | Install and sign in to [Codex](https://developers.openai.com/codex/noninteractive). **Test** checks login status. | Question and up to 3,500 characters of OCR per view. This route cannot interpret image-only details. |
| OpenAI API | An API key and a model that supports the [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) with images | Question and images |
| Claude API | An API key and a [Claude vision model](https://platform.claude.com/docs/en/build-with-claude/vision) | Question and images through Anthropic Messages |
| Gemini API | A Gemini API key and vision model using [Google's OpenAI compatibility endpoint](https://ai.google.dev/gemini-api/docs/openai) | Question and images through Chat Completions |
| Grok API | An xAI API key and a model supporting Chat Completions with [image input](https://docs.x.ai/developers/model-capabilities/images/understanding) | Question and images |
| Custom endpoint | Select Chat Completions, Responses or Anthropic Messages. Enter the API base URL including any version prefix, the model ID and a key if required. | Question and images to the configured endpoint |

For example, a local OpenAI-compatible server might use `http://127.0.0.1:8080/v1`. A Messages server might use `https://your-provider.example/v1`. The client appends the selected route if needed. HTTP is accepted only for loopback. URLs cannot contain credentials, query strings or fragments. Never paste keys into model IDs or URLs. The key field is held in the live desktop UI and cleared when you change the destination, leave desktop mode or quit. Closing settings or stopping a capture session keeps it available.

**Test** for APIs makes a small text-only request that may incur charges. It cannot verify image support. Codex uses the existing CLI login and a temporary working directory with a read-only sandbox and shell tools disabled. The other cloud presets require API credentials. FastTalk does not import cookies or subscription tokens.

Before an API or Codex request, FastTalk asks for permission to send that question and the listed view or views. Comparison questions may include two applications. Cancel to send nothing. Ollama runs over loopback without a per-question dialog. Only use services you trust. Local services may be configured to forward requests elsewhere. Stopping cannot recall a request already sent. If the selected service fails, FastTalk reports the fallback and tries the built-in model. The answer identifies the responding model. The model cannot invoke the desktop action dispatcher.

## Choose memory search per project

**FastTalk · Potion 8M** uses [MinishLab’s static embedding weights](https://huggingface.co/minishlab/potion-base-8M) and a local English word-piece encoder. It combines cosine similarity with exact matches, recency and source type. The current model table stays in memory after first use. Vectors are computed on demand and never saved. Search respects project boundaries and excludes superseded notes unless you ask for history. Similarity indicates related text and can give false matches.

The optional embedding adapters are separate from the vision provider. Under **Settings → Memory → Memory search**, choose a service and enter an installed embedding model ID. **Test** uses only sample text.

- [Ollama](https://docs.ollama.com/api/embed) uses `127.0.0.1:11434/api/embed`. FastTalk checks the model's local embedding capability first.
- [LM Studio](https://lmstudio.ai/docs/developer/openai-compat/embeddings) uses `127.0.0.1:1234/v1/embeddings` with an OpenAI-compatible response. Enable its local server without authentication only on a trusted device.

Explicit searches such as “What do you remember about car repairs?” can use this service. A confirmation lists the endpoint and number of candidate texts. Approval sends query terms and candidate text from the active project, potentially including notes, chat or window titles. A local server may log or forward inputs. No images are sent for embedding. Cancellation or an error falls back to built-in search. A separately enabled Hindsight bank still receives the query. Settings search and automatic context for local vision always use FastTalk's built-in search.

## Choose other services independently

- **Speech** uses Parakeet for recognition and Kokoro for replies. Enable [Piper's HTTP service](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/API_HTTP.md) on loopback port 5000 and select Piper to send reply text to `/synthesize`. The service must produce mono 16-bit PCM WAV. FastTalk converts it to its 48 kHz playback stream and falls back to Kokoro on failure.
- **Memory** uses the built-in encrypted notebook. To search an existing [Hindsight bank](https://hindsight.ai/oss/developer/api/recall), enter a bank ID per project. The integration uses the unauthenticated loopback API on port 8888. Only explicit memory queries are sent. Local results stay available if Hindsight fails. This adapter does not export the notebook or write back to the bank.
- **Screen capture, OCR, action verification and the intervention policy** run locally regardless of inference selection. Turning on a different model does not grant it new actions.

## Design references

The distinction between personal preferences and project history draws on [Hermes Agent's memory design](https://hermesagent.com/docs/user-guide/features/memory). Separate provider choices and visible fallback behavior draw on [OpenClaw's provider architecture](https://docs.openclaw.ai/concepts/model-providers). Other references include [Mem0](https://github.com/mem0ai/mem0) for retrieval signals, [Graphiti](https://github.com/getzep/graphiti) for dated facts and [Hindsight](https://github.com/vectorize-io/hindsight) for scoped recall. FastTalk combines local embeddings with a keyword index and source and time metadata. It requires no database server.
