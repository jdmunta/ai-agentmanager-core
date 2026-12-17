// Models scan: which LLMs and embedding models a repository uses, and where. Read from the code
// with no model call: every string literal and config value in the tracked files (and new ones
// not ignored) is matched against the model names of the providers (OpenAI, Anthropic, Google,
// Amazon Bedrock, Cohere, Mistral, Voyage, open models via Ollama, Hugging Face embedding models),
// and the AI SDKs and frameworks imported (openai, @anthropic-ai/sdk, LangChain, LlamaIndex,
// LiteLLM, boto3's bedrock-runtime...) are listed, so a model chosen at run time from an
// environment variable still shows where it is called. The advice (modeladvice.js) builds on this.
import fs from 'node:fs';
import path from 'node:path';
import * as git from './git.js';

const MAX_FILES = 6000;
const MAX_BYTES = 512 * 1024;
const MAX_FINDINGS = 400;
const err = (status, message) => Object.assign(new Error(message), { status });

// Files worth reading: code and config; not lockfiles, builds, vendored or minified code.
const CODE = /\.(m?[jt]sx?|cjs|py|ipynb|go|rb|java|kts?|scala|cs|php|rs|swift|dart|ex|exs|clj|lua|r|ya?ml|json|toml|ini|cfg|conf|properties|tf|hcl|sql|sh|env(\.[\w-]+)?)$|(^|\/)\.env(\.[\w-]+)?$|(^|\/)(Dockerfile|Makefile)$/i;
const SKIP = /(^|\/)(node_modules|vendor|dist|build|out|target|\.next|\.venv|venv|__pycache__|\.git|coverage|site-packages)\/|(package-lock|yarn\.lock|pnpm-lock|poetry\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock)|\.min\.(js|css)$|\.map$/i;

/** Model families: a full match on a string value. [provider, kind (or null: from the name), pattern] */
const FAMILIES = [
  ['openai', null, /^(gpt-(?:5(?:\.\d)?|4\.\d|4o|4-turbo|4|3\.5-turbo)(?:-[a-z0-9.]+)*|o[1-9](?:-mini|-pro|-preview)?(?:-\d{4}-\d{2}-\d{2})?|chatgpt-4o-latest|text-embedding-(?:3-small|3-large|ada-002)|whisper-1|gpt-4o(?:-mini)?-(?:transcribe|tts)|tts-1(?:-hd)?|dall-e-[23]|gpt-image-1(?:-mini)?|omni-moderation-latest|text-moderation-latest)$/i],
  ['anthropic', 'chat', /^(?:anthropic\.|us\.anthropic\.|eu\.anthropic\.|apac\.anthropic\.)?(claude-(?:(?:opus|sonnet|haiku|fable|mythos)-[0-9][0-9a-z.-]*|[0-9](?:-[0-9])?-(?:opus|sonnet|haiku)[0-9a-z.-]*|instant-[0-9a-z.-]+|2(?:\.[01])?)(?:@\d+)?(?:-v\d+:\d+)?)$/i],
  ['google', null, /^(?:models\/)?(gemini-[0-9.]+-[a-z0-9.-]+|gemini-(?:pro|ultra)(?:-vision)?|gemini-embedding-[0-9a-z-]+|text-embedding-00[3-9]|text-multilingual-embedding-00\d|textembedding-gecko(?:@\d+)?|embedding-001|imagen-[0-9a-z.-]+|veo-[0-9a-z.-]+)$/i],
  ['bedrock', null, /^((?:amazon\.(?:titan|nova)|cohere\.(?:embed|command)|meta\.llama|mistral\.|ai21\.)[\w.:-]+)$/i],
  ['cohere', null, /^(embed-(?:english|multilingual)(?:-light)?-v[23]\.0|embed-v4\.0|command-(?:r-plus|r7b|r|a|light|nightly)(?:-[0-9a-z]+)*|rerank-(?:english|multilingual|v3\.5)[\w.-]*|c4ai-aya-[\w-]+)$/i],
  ['mistral', null, /^((?:mistral|codestral|pixtral|ministral|magistral|devstral)-(?:large|medium|small|tiny|embed|latest|[0-9][0-9a-z.]*)(?:-[0-9a-z.]+)*|open-(?:mistral|mixtral)-[\w.-]+|mistral-embed)$/i],
  ['voyage', null, /^(voyage-[0-9a-z.-]+|rerank-[12](?:\.\d)?(?:-lite)?)$/i],
  ['open', null, /^((?:meta-llama\/|ollama\/)?(?:llama[-_]?[0-9][0-9a-z._:-]*|codellama[0-9a-z._:-]*|qwen[0-9.]*[0-9a-z._:-]*|deepseek-[0-9a-z._:-]+|phi-?[0-9][0-9a-z._:-]*|gemma[0-9]?[0-9a-z._:-]*|mixtral-[0-9a-z._:-]+|mistral:[0-9a-z._-]+|gpt-oss[0-9a-z._:-]*)|[\w-]+\/(?:llama|qwen|deepseek|phi|gemma|mixtral|mistral)[\w.:-]*)$/i],
  ['huggingface', 'embedding', /^((?:sentence-transformers\/)?(?:all-MiniLM-L\d+-v\d|all-mpnet-base-v\d|multi-qa-[\w-]+|paraphrase-[\w-]+)|BAAI\/bge-[\w.-]+|intfloat\/(?:multilingual-)?e5-[\w.-]+|nomic-ai\/nomic-embed-[\w.-]+|nomic-embed-text(?::[\w.]+)?|mxbai-embed-large(?::[\w.]+)?|mixedbread-ai\/[\w.-]+|jinaai\/jina-embeddings-[\w.-]+|thenlper\/gte-[\w.-]+|Alibaba-NLP\/gte-[\w.-]+|snowflake-arctic-embed[\w.:-]*)$/i],
];

/** chat, embedding, rerank, audio, image or moderation, from a model name. */
export function kindOf(model) {
  const m = String(model).toLowerCase();
  if (/rerank/.test(m)) return 'rerank';
  if (/embed|bge-|\/e5-|e5-|minilm|mpnet|gecko|gte-|multi-qa|paraphrase-/.test(m)) return 'embedding';
  if (/whisper|tts|transcribe/.test(m)) return 'audio';
  if (/dall-e|image|imagen|veo-/.test(m)) return 'image';
  if (/moderation/.test(m)) return 'moderation';
  return 'chat';
}

/** The model a string names ({ model, provider, kind }), or null. */
export function modelOf(value) {
  const v = String(value ?? '').trim();
  if (v.length < 4 || v.length > 120 || /\s/.test(v)) return null;
  for (const [provider, kind, re] of FAMILIES) {
    const m = re.exec(v);
    if (m) return { model: v, provider, kind: kind ?? kindOf(v) };
  }
  return null;
}

/** The AI SDKs and frameworks a line imports or requires: [{ sdk, provider }]. */
const SDKS = [
  [/['"]openai['"]|\bfrom openai\b|\bimport openai\b|github\.com\/openai\/openai-go|com\.openai/, 'openai', 'openai'],
  [/['"]@azure\/openai['"]|AzureOpenAI|azure\.ai\.openai/, 'azure-openai', 'azure'],
  [/@anthropic-ai\/(sdk|bedrock-sdk|vertex-sdk)|\bfrom anthropic\b|\bimport anthropic\b|anthropic-sdk-go|com\.anthropic/, 'anthropic', 'anthropic'],
  [/@google\/(genai|generative-ai)|google\.genai|google\.generativeai|vertexai|@google-cloud\/vertexai/, 'google-genai', 'google'],
  [/bedrock-runtime|BedrockRuntime|@aws-sdk\/client-bedrock|langchain_aws|ChatBedrock/, 'bedrock', 'bedrock'],
  [/['"]cohere(-ai)?['"]|\bimport cohere\b|\bfrom cohere\b/, 'cohere', 'cohere'],
  [/@mistralai\/mistralai|\bfrom mistralai\b|\bimport mistralai\b/, 'mistral', 'mistral'],
  [/voyageai/, 'voyage', 'voyage'],
  [/['"]ollama['"]|\bimport ollama\b|\bfrom ollama\b|ChatOllama|OllamaEmbeddings/, 'ollama', 'open'],
  [/\bfrom litellm\b|\bimport litellm\b|['"]litellm['"]/, 'litellm', null],
  [/langchain[_-]?(openai|anthropic|google|community|core)?|@langchain\//, 'langchain', null],
  [/llama_index|llamaindex/, 'llamaindex', null],
  [/sentence_transformers|SentenceTransformer/, 'sentence-transformers', 'huggingface'],
  [/['"]ai['"]|@ai-sdk\//, 'vercel-ai-sdk', null],
];
const IMPORT = /^\s*(import\b|from\s+\S+\s+import\b|const\s+.*=\s*require\(|.*\brequire\(|using\s|use\s|"[^"]+"\s*$|require\s|\s*"[^"]+",?\s*$)/;

/** String values in a line of code or config: quoted strings, and KEY=value / key: value settings. */
function valuesIn(line) {
  const out = [];
  for (const m of line.matchAll(/(["'`])((?:\\.|(?!\1).){2,160})\1/g)) out.push(m[2]);
  const kv = /^\s*(?:export\s+)?[\w.-]+\s*[=:]\s*([^\s#'"`,]+)\s*(?:#.*)?$/.exec(line);
  if (kv) out.push(kv[1]);
  return out;
}

/** Where a model is chosen from the environment or config: MODEL-ish names read in code. */
const ENV_MODEL = /(?:process\.env\.|os\.environ(?:\.get)?\(?\[?['"]|os\.getenv\(['"]|getenv\(['"]|ENV\[['"]|System\.getenv\(['"])([A-Z0-9_]*(?:MODEL|DEPLOYMENT|EMBEDDING)[A-Z0-9_]*)/;

function walk(root, rel = '', out = []) {
  if (out.length > MAX_FILES * 2) return out;
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const f = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP.test(`${f}/`) && !e.name.startsWith('.')) walk(root, f, out);
    } else if (e.isFile()) out.push(f);
  }
  return out;
}

/** The files to read in a repository folder (tracked, plus new files not ignored). */
export async function repoFiles(dir) {
  const out = await git.run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: dir }).catch(() => null);
  // Not a git repository: the folder's own files, walked (skipping the same folders).
  const list = out === null ? walk(dir) : out.split('\n');
  return list
    .map((s) => s.trim())
    .filter((f) => f && CODE.test(f) && !SKIP.test(f))
    .slice(0, MAX_FILES);
}

/**
 * Scans a repository: { files, findings: [{ file, line, model, provider, kind, text }], models:
 * [{ model, provider, kind, uses, files, sites }], sdks: [{ sdk, provider, files }], envModels:
 * [{ name, file, line }], truncated }.
 */
export async function scanModels(dir, { readFile = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  if (!dir || !fs.existsSync(dir)) throw err(409, 'There is no folder to scan');
  const files = await repoFiles(dir);
  const findings = [];
  const sdks = new Map();
  const envModels = [];
  let truncated = false;
  for (const f of files) {
    const full = path.join(dir, f);
    let text;
    try {
      if (fs.statSync(full).size > MAX_BYTES) continue;
      text = readFile(full);
    } catch {
      continue;
    }
    if (text.includes('\u0000')) continue;
    const test = /(^|\/)(tests?|__tests__|spec|fixtures?)\//i.test(f) || /\.(test|spec)\.[a-z]+$/i.test(f);
    text.split('\n').forEach((raw, i) => {
      const line = raw.length > 2000 ? raw.slice(0, 2000) : raw;
      if (IMPORT.test(line)) {
        for (const [re, sdk, provider] of SDKS) {
          if (!re.test(line)) continue;
          const s = sdks.get(sdk) ?? { sdk, provider, files: new Set() };
          s.files.add(f);
          sdks.set(sdk, s);
        }
      }
      const env = ENV_MODEL.exec(line);
      if (env && envModels.length < 100) envModels.push({ name: env[1], file: f, line: i + 1 });
      for (const v of valuesIn(line)) {
        const m = modelOf(v);
        if (!m) continue;
        if (findings.length >= MAX_FINDINGS) {
          truncated = true;
          return;
        }
        findings.push({ file: f, line: i + 1, ...m, test, text: line.trim().slice(0, 200) });
      }
    });
  }
  // One row per model: how often, where (code before tests).
  const byModel = new Map();
  for (const x of findings) {
    const key = x.model.toLowerCase();
    const row = byModel.get(key) ?? { model: x.model, provider: x.provider, kind: x.kind, uses: 0, files: new Set(), sites: [], onlyTests: true };
    row.uses++;
    row.files.add(x.file);
    if (!x.test) row.onlyTests = false;
    if (row.sites.length < 12) row.sites.push({ file: x.file, line: x.line, text: x.text, test: x.test });
    byModel.set(key, row);
  }
  const models = [...byModel.values()].map((r) => ({ ...r, files: [...r.files] })).sort((a, b) => a.onlyTests - b.onlyTests || b.uses - a.uses);
  return {
    files: files.length,
    findings,
    models,
    sdks: [...sdks.values()].map((s) => ({ ...s, files: [...s.files].slice(0, 20) })).sort((a, b) => b.files.length - a.files.length),
    envModels,
    truncated,
  };
}
