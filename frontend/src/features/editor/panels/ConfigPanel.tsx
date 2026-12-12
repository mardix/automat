import { useEngineStore } from "@/hooks/useEngineSocket";
import {
  CodeEditor,
  type CodeLanguage,
  detectLanguage,
} from "@/components/ui/CodeEditor";
import { VaultCredentialField } from "@/components/ui/VaultCredentialField";
import { DatastorePicker } from "@/features/datastore/DatastorePicker";
import { type FieldDescriptor, lookupField } from "@/lib/fieldRegistry";
import { CRON_TRIGGER_DEFAULTS } from "@/lib/nodeDefinitions";
import { useFlowStore } from "@/stores/flowStore";
import { useUIStore } from "@/stores/uiStore";
import type { NodeStatus, Z8NodeData } from "@/types/flow";
import { CATEGORY_COLORS, PORT_COLORS } from "@/types/flow";
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Loader2,
  Plus,
  Settings,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { NodeTestPanel } from "./NodeTestPanel";
import { SaveCustomHttpNode } from "./SaveCustomHttpNode";

const STATUS_BADGES: Record<
  NodeStatus,
  {
    label: string;
    color: string;
    Icon: React.ComponentType<{ size?: number; className?: string }>;
  }
> = {
  idle: { label: "Idle", color: "text-ui-subtle", Icon: Circle },
  running: {
    label: "Running",
    color: "text-blue-700 dark:text-blue-400",
    Icon: Loader2,
  },
  success: {
    label: "Success",
    color: "text-green-700 dark:text-green-400",
    Icon: CheckCircle2,
  },
  error: {
    label: "Error",
    color: "text-red-700 dark:text-red-400",
    Icon: AlertCircle,
  },
  disabled: { label: "Disabled", color: "text-ui-subtle", Icon: Circle },
};

/** Convert camelCase or snake_case key to a human-friendly label */
function humanizeKey(key: string): string {
  if (key === "store_id") return "Datastore";
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** HTTP methods for dropdown */
const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];

/** Database types */
const DB_TYPES = [
  { value: "postgres", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "sqlite", label: "SQLite" },
  { value: "mssql", label: "SQL Server" },
];

/** Common HTTP status codes for dropdown */
const HTTP_STATUS_CODES = [
  { value: 200, label: "200 - OK" },
  { value: 201, label: "201 - Created" },
  { value: 204, label: "204 - No Content" },
  { value: 301, label: "301 - Moved" },
  { value: 400, label: "400 - Bad Request" },
  { value: 401, label: "401 - Unauthorized" },
  { value: 403, label: "403 - Forbidden" },
  { value: 404, label: "404 - Not Found" },
  { value: 500, label: "500 - Server Error" },
];

const selectClass = `w-full bg-ui-surface border border-ui-line rounded-md px-3 py-1.5
  text-xs text-ui-text focus:outline-none focus:border-accent-500 transition-colors`;
const inputClass = `w-full bg-ui-surface border border-ui-line rounded-md px-3 py-1.5
  text-xs text-ui-text font-mono focus:outline-none focus:border-accent-500 transition-colors`;

/** Render a field based on a registry descriptor */
function renderRegistryField(
  desc: FieldDescriptor,
  value: unknown,
  onChange: (val: unknown) => void,
): React.ReactNode {
  switch (desc.type) {
    case "select": {
      const select = (
        <select
          value={String(value ?? desc.defaultValue ?? "")}
          onChange={(e) => {
            const v = e.target.value;
            // Preserve number type for numeric options
            const opt = desc.options?.find((o) => String(o.value) === v);
            onChange(opt && typeof opt.value === "number" ? Number(v) : v);
          }}
          className={selectClass}
        >
          {desc.options?.map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
      );

      return desc.hint ? (
        <div className="space-y-1">
          {select}
          <div className="text-[9px] text-ui-subtle">{desc.hint}</div>
        </div>
      ) : select;
    }

    case "number":
      return (
        <input
          type="number"
          value={Number(value ?? desc.defaultValue ?? 0)}
          onChange={(e) => onChange(Number(e.target.value))}
          className={inputClass}
          min={desc.min}
          max={desc.max}
          step={desc.step}
        />
      );

    case "number-unit":
      return (
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            value={Number(value ?? desc.defaultValue ?? 0)}
            onChange={(e) => onChange(Number(e.target.value))}
            className={`${inputClass} flex-1`}
            min={desc.min}
            max={desc.max}
            step={desc.step}
          />
          {desc.unit && (
            <span className="text-[10px] text-ui-subtle shrink-0">
              {desc.unit}
            </span>
          )}
        </div>
      );

    case "textarea": {
      const inner = (
        <textarea
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder={desc.placeholder}
          rows={desc.rows ?? 3}
          spellCheck={false}
          className={`${inputClass} ${desc.resizable ? "resize-y" : "resize-none"}${desc.mono ? "" : ""}`}
        />
      );
      if (desc.hint) {
        return (
          <div className="space-y-1">
            {inner}
            <div className="text-[9px] text-ui-subtle">{desc.hint}</div>
          </div>
        );
      }
      return inner;
    }

    case "checkbox":
      return (
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
            className="rounded border-ui-input bg-ui-surface text-accent-700 dark:text-accent-500 focus:ring-accent-500"
          />
          {desc.checkboxLabel && (
            <span className="text-xs text-ui-secondary">
              {desc.checkboxLabel}
            </span>
          )}
        </label>
      );

    case "datastore":
      return (
        <DatastorePicker
          value={String(value ?? "")}
          onChange={onChange}
          className={selectClass}
        />
      );
    case "vault":
      return (
        <VaultCredentialField
          value={String(value ?? "")}
          onChange={(v) => onChange(v)}
          placeholder={desc.placeholder}
          suggestedKeyName={desc.suggestedKeyName}
        />
      );
    default: {
      const inner = (
        <input
          type="text"
          value={String(value ?? desc.defaultValue ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder={desc.placeholder}
          className={desc.mono ? `${inputClass} font-mono` : inputClass}
        />
      );
      if (desc.hint) {
        return (
          <div className="space-y-1">
            {inner}
            <div className="text-[9px] text-ui-subtle">{desc.hint}</div>
          </div>
        );
      }
      return inner;
    }
  }
}

function ModelPicker({
  value,
  models,
  onChange,
}: {
  value: string;
  models: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [editingCustom, setEditingCustom] = useState(false);
  const model = value || models[0]?.value || "";
  const isCustom =
    editingCustom || !models.some((item) => item.value === model);

  return (
    <div className="space-y-2">
      <select
        name="model"
        aria-label="Model"
        value={isCustom ? "custom" : `suggested:${model}`}
        onChange={(e) => {
          const selection = e.target.value;
          if (selection === "custom") {
            setEditingCustom(true);
          } else {
            setEditingCustom(false);
            onChange(selection.slice("suggested:".length));
          }
        }}
        className={selectClass}
      >
        {models.map((item) => (
          <option key={item.value} value={`suggested:${item.value}`}>
            {item.label}
          </option>
        ))}
        <option value="custom">Custom model ID…</option>
      </select>
      {isCustom && (
        <input
          type="text"
          aria-label="Custom model ID"
          placeholder="Enter model ID"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className={inputClass}
        />
      )}
    </div>
  );
}

function HttpHeadersField({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (value: Record<string, string>) => void;
}) {
  const [invalidDraft, setInvalidDraft] = useState<string | null>(null);

  return (
    <div className="space-y-1">
      <textarea
        aria-label="Headers"
        aria-invalid={invalidDraft !== null}
        value={invalidDraft ?? JSON.stringify(value ?? {}, null, 2)}
        onChange={(event) => {
          const text = event.target.value;
          try {
            const headers = JSON.parse(text);
            if (
              headers !== null &&
              typeof headers === "object" &&
              !Array.isArray(headers) &&
              Object.values(headers).every((item) => typeof item === "string")
            ) {
              setInvalidDraft(null);
              onChange(headers);
              return;
            }
          } catch {
            // Keep incomplete JSON editable until it parses.
          }
          setInvalidDraft(text);
        }}
        rows={4}
        spellCheck={false}
        className={`${inputClass} resize-y font-mono`}
      />
      {invalidDraft !== null && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-400">
          Headers must be a JSON object with string values.
        </p>
      )}
    </div>
  );
}

/** Render a smart config field based on key name and node type */
function SmartConfigField({
  fieldKey,
  value,
  nodeType,
  onChange,
  allConfig,
  onConfigChange,
  onBatchConfigChange,
  nodeLabel,
}: {
  fieldKey: string;
  value: unknown;
  nodeType: string;
  onChange: (val: unknown) => void;
  allConfig?: Record<string, unknown>;
  onConfigChange?: (key: string, val: unknown) => void;
  onBatchConfigChange?: (updates: Record<string, unknown>) => void;
  nodeLabel?: string;
}) {
  if (nodeType === "http-request" && fieldKey === "headers") {
    return <HttpHeadersField value={value} onChange={onChange} />;
  }

  // ── Registry-driven rendering (handles ~60% of simple fields) ──
  // Skip fields that need complex custom logic
  const COMPLEX_FIELDS = new Set([
    "code",
    "provider",
    "model",
    "apiKey",
    "baseUrl",
    "systemPrompt",
    "temperature",
    "maxTokens",
    "vision",
    "tools",
    "schema",
    "mappings",
    "patterns",
    "value",
    "authToken",
    "voice",
    "statusCode",
  ]);

  if (!COMPLEX_FIELDS.has(fieldKey)) {
    const desc = lookupField(nodeType, fieldKey);
    if (desc) {
      // For vault fields, resolve {provider} in suggestedKeyName
      if (desc.type === "vault" && desc.suggestedKeyName) {
        const resolvedDesc = {
          ...desc,
          suggestedKeyName: desc.suggestedKeyName.replace(
            "{provider}",
            String(allConfig?.provider ?? nodeType),
          ),
        };
        return renderRegistryField(resolvedDesc, value, onChange);
      }
      return renderRegistryField(desc, value, onChange);
    }
  }

  // --- CODE EDITOR with language selector ---
  if (fieldKey === "code") {
    const codeValue = String(value ?? "");
    const currentLang =
      (allConfig?.language as CodeLanguage) || detectLanguage(codeValue);
    const isFunctionNode = nodeType === "function";

    return (
      <div className="space-y-1">
        <CodeEditor
          code={codeValue}
          language={currentLang}
          onCodeChange={(newCode) => onChange(newCode)}
          onLanguageChange={(lang) => {
            if (onConfigChange) {
              onConfigChange("language", lang);
            }
          }}
          placeholder={
            isFunctionNode
              ? "msg  (or a template referencing the input)"
              : undefined
          }
          nodeLabel={nodeLabel}
        />
        {isFunctionNode && (
          <div className="text-[9px] text-ui-subtle">
            Not executed as JavaScript. The value is used as a template / output
            value to transform or pass through the incoming message.
          </div>
        )}
      </div>
    );
  }

  // Method dropdown for HTTP nodes
  if (fieldKey === "method") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "GET")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        {HTTP_METHODS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    );
  }

  // Status code dropdown for http-out
  if (fieldKey === "statusCode") {
    const current = Number(value ?? 200);
    return (
      <select
        name={fieldKey}
        value={current}
        onChange={(e) => onChange(Number(e.target.value))}
        className={selectClass}
      >
        {HTTP_STATUS_CODES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
        {/* If current value isn't in the list, show it too */}
        {!HTTP_STATUS_CODES.some((s) => s.value === current) && (
          <option value={current}>{current}</option>
        )}
      </select>
    );
  }

  // URL field with placeholder
  if (fieldKey === "url") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://api.example.com/endpoint"
        className={inputClass}
      />
    );
  }

  // Timeout with ms suffix
  if (fieldKey === "timeout") {
    return (
      <div className="flex items-center gap-1.5">
        <input
          name={fieldKey}
          type="number"
          value={Number(value ?? 5000)}
          onChange={(e) => onChange(Number(e.target.value))}
          className={`${inputClass} flex-1`}
          min={100}
          step={500}
        />
        <span className="text-[10px] text-ui-subtle shrink-0">ms</span>
      </div>
    );
  }

  // Action dropdown for JSON Transform
  if (fieldKey === "action" && nodeType === "json") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "parse")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="parse">Parse (string → object)</option>
        <option value="stringify">Stringify (object → string)</option>
        <option value="extract">Extract (dot-notation path)</option>
      </select>
    );
  }

  // Action dropdown for CSV node
  if (fieldKey === "action" && nodeType === "csv") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "parse")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="parse">Parse (CSV → JSON)</option>
        <option value="stringify">Stringify (JSON → CSV)</option>
      </select>
    );
  }

  // Delimiter dropdown for CSV node
  if (fieldKey === "delimiter" && nodeType === "csv") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? ",")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value=",">, (comma)</option>
        <option value=";">; (semicolon)</option>
        <option value="tab">Tab</option>
        <option value="|">| (pipe)</option>
      </select>
    );
  }

  // Operation dropdown for Aggregator node
  if (fieldKey === "operation" && nodeType === "aggregator") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "count")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="count">Count</option>
        <option value="sum">Sum</option>
        <option value="avg">Average</option>
        <option value="min">Min</option>
        <option value="max">Max</option>
        <option value="group_by">Group By</option>
      </select>
    );
  }

  // Field input for Aggregator node
  if (
    (fieldKey === "field" || fieldKey === "groupBy") &&
    nodeType === "aggregator"
  ) {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          fieldKey === "field"
            ? "e.g. amount, price, score"
            : "e.g. category, status, region"
        }
        className={inputClass}
      />
    );
  }

  // Batch size input
  if (fieldKey === "size" && nodeType === "batch") {
    return (
      <div className="flex items-center gap-1">
        <input
          name={fieldKey}
          type="number"
          value={Number(value ?? 100)}
          onChange={(e) => onChange(Number(e.target.value))}
          min={1}
          step={10}
          className={inputClass}
        />
        <span className="text-[10px] text-ui-subtle shrink-0">items/batch</span>
      </div>
    );
  }

  // Batch field input
  if (fieldKey === "field" && nodeType === "batch") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="auto-detect (rows, data, results)"
        className={inputClass}
      />
    );
  }

  // Database type dropdown
  if (fieldKey === "dbType" && nodeType === "database") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "postgres")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        {DB_TYPES.map((db) => (
          <option key={db.value} value={db.value}>
            {db.label}
          </option>
        ))}
      </select>
    );
  }

  // Database host
  if (fieldKey === "host" && nodeType === "database") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "localhost")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="localhost o IP del servidor"
        className={inputClass}
      />
    );
  }

  // Database port
  if (fieldKey === "port" && nodeType === "database") {
    return (
      <input
        name={fieldKey}
        type="number"
        value={Number(value ?? 5432)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={inputClass}
        min={0}
        max={65535}
      />
    );
  }

  // Database name
  if (fieldKey === "database" && nodeType === "database") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="nombre_de_la_base_de_datos"
        className={inputClass}
      />
    );
  }

  // Database user
  if (fieldKey === "user" && nodeType === "database") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="usuario"
        className={inputClass}
      />
    );
  }

  // Database password
  if (fieldKey === "password" && nodeType === "database") {
    return (
      <VaultCredentialField
        value={String(value ?? "")}
        onChange={(v) => onChange(v)}
        placeholder="Database password"
        suggestedKeyName={`db-${String(allConfig?.dbType ?? "postgres")}-password`}
      />
    );
  }

  // Query editor for database - uses CodeEditor with SQL locked in
  if (fieldKey === "query" && nodeType === "database") {
    return (
      <CodeEditor
        code={String(value ?? "")}
        language="sql"
        onCodeChange={(newCode) => onChange(newCode)}
        onLanguageChange={() => {}}
        placeholder="SELECT * FROM users WHERE id = $1"
        minHeight="80px"
        maxHeight="200px"
      />
    );
  }

  // Unit dropdown for delay
  if (fieldKey === "unit") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "ms")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="ms">Milliseconds</option>
        <option value="s">Seconds</option>
        <option value="m">Minutes</option>
      </select>
    );
  }

  // --- AI NODES: shared fields ---
  const AI_NODE_TYPES = [
    "llm",
    "embeddings",
    "structured-output",
    "ai-agent",
    "image-gen",
  ];

  // AI Provider dropdown
  if (fieldKey === "provider" && AI_NODE_TYPES.includes(nodeType)) {
    const providers =
      nodeType === "image-gen"
        ? [
            { value: "openai", label: "OpenAI (DALL-E)" },
            { value: "stability", label: "Stability AI" },
          ]
        : [
            { value: "openai", label: "OpenAI" },
            { value: "anthropic", label: "Anthropic" },
            { value: "ollama", label: "Ollama (Local)" },
          ];
    const providerListId = `automat-ai-provider-${nodeType}`;
    return (
      <div className="space-y-1">
        <input
          name={fieldKey}
          list={providerListId}
          value={String(value ?? "openai")}
          onChange={(e) => {
          const newProvider = e.target.value;
          const defaultModels: Record<string, Record<string, string>> = {
            openai: {
              llm: "gpt-4o",
              embeddings: "text-embedding-3-small",
              "structured-output": "gpt-4o",
              "ai-agent": "gpt-4o",
              "image-gen": "dall-e-3",
            },
            anthropic: {
              llm: "claude-sonnet-4-20250514",
              "structured-output": "claude-sonnet-4-20250514",
              "ai-agent": "claude-sonnet-4-20250514",
            },
            ollama: {
              llm: "llama3",
              "structured-output": "llama3.1",
              "ai-agent": "llama3.1",
              embeddings: "nomic-embed-text",
            },
            stability: { "image-gen": "stable-diffusion-xl-1024-v1-0" },
          };
          const defaultModel = defaultModels[newProvider]?.[nodeType] ?? "";
          if (onBatchConfigChange) {
            onBatchConfigChange({ provider: newProvider, model: defaultModel });
          } else {
            onChange(newProvider);
          }
        }}
          className={selectClass}
          placeholder="Type a service name"
        />
        <datalist id={providerListId}>
          {providers.map((p) => (
            <option key={p.value} value={p.value} label={p.label} />
          ))}
        </datalist>
        <p className="text-[9px] text-ui-subtle">
          Custom services need a compatible API format and a Base URL.
        </p>
      </div>
    );
  }

  // AI Model dropdown - models grouped by provider
  if (fieldKey === "model" && AI_NODE_TYPES.includes(nodeType)) {
    const provider = String(allConfig?.provider ?? "openai");

    const MODELS_BY_PROVIDER: Record<
      string,
      Record<string, { value: string; label: string }[]>
    > = {
      openai: {
        llm: [
          { value: "gpt-4o", label: "GPT-4o" },
          { value: "gpt-4o-mini", label: "GPT-4o Mini" },
          { value: "gpt-4-turbo", label: "GPT-4 Turbo" },
          { value: "gpt-3.5-turbo", label: "GPT-3.5 Turbo" },
          { value: "o1", label: "o1" },
          { value: "o1-mini", label: "o1 Mini" },
          { value: "o3-mini", label: "o3 Mini" },
        ],
        embeddings: [
          { value: "text-embedding-3-small", label: "Embedding 3 Small" },
          { value: "text-embedding-3-large", label: "Embedding 3 Large" },
          { value: "text-embedding-ada-002", label: "Embedding Ada 002" },
        ],
        "structured-output": [
          { value: "gpt-4o", label: "GPT-4o" },
          { value: "gpt-4o-mini", label: "GPT-4o Mini" },
        ],
        "ai-agent": [
          { value: "gpt-4o", label: "GPT-4o" },
          { value: "gpt-4o-mini", label: "GPT-4o Mini" },
          { value: "gpt-4-turbo", label: "GPT-4 Turbo" },
        ],
        "image-gen": [
          { value: "dall-e-3", label: "DALL-E 3" },
          { value: "dall-e-2", label: "DALL-E 2" },
        ],
      },
      anthropic: {
        llm: [
          { value: "claude-sonnet-4-20250514", label: "Claude Sonnet 4" },
          { value: "claude-opus-4-20250514", label: "Claude Opus 4" },
          { value: "claude-haiku-3-5-20241022", label: "Claude Haiku 3.5" },
          { value: "claude-3-5-sonnet-20241022", label: "Claude 3.5 Sonnet" },
        ],
        "structured-output": [
          { value: "claude-sonnet-4-20250514", label: "Claude Sonnet 4" },
          { value: "claude-haiku-3-5-20241022", label: "Claude Haiku 3.5" },
        ],
        "ai-agent": [
          { value: "claude-sonnet-4-20250514", label: "Claude Sonnet 4" },
          { value: "claude-opus-4-20250514", label: "Claude Opus 4" },
          { value: "claude-haiku-3-5-20241022", label: "Claude Haiku 3.5" },
        ],
        embeddings: [],
        "image-gen": [],
      },
      ollama: {
        llm: [
          { value: "llama3", label: "LLaMA 3" },
          { value: "llama3.1", label: "LLaMA 3.1" },
          { value: "llama3.2", label: "LLaMA 3.2" },
          { value: "mistral", label: "Mistral" },
          { value: "mixtral", label: "Mixtral" },
          { value: "codellama", label: "Code LLaMA" },
          { value: "deepseek-coder", label: "DeepSeek Coder" },
          { value: "phi3", label: "Phi-3" },
          { value: "llava", label: "LLaVA (Vision)" },
        ],
        "structured-output": [
          { value: "llama3.1", label: "LLaMA 3.1" },
          { value: "mistral", label: "Mistral" },
        ],
        "ai-agent": [
          { value: "llama3.1", label: "LLaMA 3.1 (Tool Use)" },
          { value: "llama3.2", label: "LLaMA 3.2 (Tool Use)" },
          { value: "mistral", label: "Mistral" },
        ],
        embeddings: [
          { value: "nomic-embed-text", label: "Nomic Embed Text" },
          { value: "mxbai-embed-large", label: "MxBai Embed Large" },
          { value: "all-minilm", label: "All-MiniLM" },
        ],
        "image-gen": [],
      },
      stability: {
        "image-gen": [
          { value: "stable-diffusion-xl-1024-v1-0", label: "SDXL 1.0" },
          { value: "stable-diffusion-v1-6", label: "SD 1.6" },
        ],
      },
    };

    const models =
      MODELS_BY_PROVIDER[provider]?.[nodeType] ??
      MODELS_BY_PROVIDER[provider]?.llm ??
      [];

    return (
      <ModelPicker
        key={provider}
        value={String(value ?? "")}
        models={models}
        onChange={onChange}
      />
    );
  }

  // API Key (vault-backed)
  if (fieldKey === "apiKey" && AI_NODE_TYPES.includes(nodeType)) {
    return (
      <VaultCredentialField
        value={String(value ?? "")}
        onChange={(v) => onChange(v)}
        placeholder="sk-..."
        suggestedKeyName={`${String(allConfig?.provider ?? nodeType)}-api-key`}
      />
    );
  }

  // Base URL
  if (fieldKey === "baseUrl" && AI_NODE_TYPES.includes(nodeType)) {
    return (
      <div className="space-y-1">
        <input
          name={fieldKey}
          type="text"
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://api.provider.com/v1"
          className={inputClass}
        />
        <p className="text-[9px] text-ui-subtle">
          Leave blank to use the selected service’s default endpoint.
        </p>
      </div>
    );
  }

  // System Prompt (textarea) - LLM, AI Agent
  if (fieldKey === "systemPrompt" && ["llm", "ai-agent"].includes(nodeType)) {
    return (
      <textarea
        name={fieldKey}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="You are a helpful assistant..."
        rows={4}
        className={`${inputClass} resize-y`}
        spellCheck={false}
      />
    );
  }

  // Temperature - LLM, AI Agent
  if (
    fieldKey === "temperature" &&
    ["llm", "ai-agent"].includes(nodeType)
  ) {
    return (
      <input
        name={fieldKey}
        type="number"
        value={Number(value ?? 0.7)}
        onChange={(e) => onChange(Number(e.target.value))}
        step="0.1"
        min="0"
        max="2"
        className={inputClass}
      />
    );
  }

  // Max Tokens - LLM
  if (fieldKey === "maxTokens" && nodeType === "llm") {
    return (
      <input
        name={fieldKey}
        type="number"
        value={Number(value ?? 1024)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={inputClass}
        min={1}
      />
    );
  }

  // --- PROMPT TEMPLATE ---
  if (fieldKey === "template" && nodeType === "prompt-template") {
    return (
      <textarea
        name={fieldKey}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Hello {{name}}, you asked: {{prompt}}"
        rows={5}
        className={`${inputClass} resize-y`}
        spellCheck={false}
      />
    );
  }

  if (fieldKey === "strictMode" && nodeType === "prompt-template") {
    return null; // handled by generic boolean renderer
  }

  // --- TEXT SPLITTER ---
  if (fieldKey === "strategy" && nodeType === "text-splitter") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "fixed")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="fixed">Fixed size</option>
        <option value="sentences">By sentences</option>
        <option value="paragraphs">By paragraphs</option>
        <option value="tokens">By tokens (approx)</option>
      </select>
    );
  }

  if (fieldKey === "chunkSize" && nodeType === "text-splitter") {
    return (
      <div className="flex items-center gap-1.5">
        <input
          name={fieldKey}
          type="number"
          value={Number(value ?? 512)}
          onChange={(e) => onChange(Number(e.target.value))}
          className={`${inputClass} flex-1`}
          min={50}
          step={50}
        />
        <span className="text-[10px] text-ui-subtle shrink-0">chars</span>
      </div>
    );
  }

  if (fieldKey === "overlap" && nodeType === "text-splitter") {
    return (
      <div className="flex items-center gap-1.5">
        <input
          name={fieldKey}
          type="number"
          value={Number(value ?? 50)}
          onChange={(e) => onChange(Number(e.target.value))}
          className={`${inputClass} flex-1`}
          min={0}
          step={10}
        />
        <span className="text-[10px] text-ui-subtle shrink-0">chars</span>
      </div>
    );
  }

  // --- STRUCTURED OUTPUT ---
  if (fieldKey === "schema" && nodeType === "structured-output") {
    return (
      <CodeEditor
        code={String(value ?? "{}")}
        language="json"
        onCodeChange={(newCode) => onChange(newCode)}
        onLanguageChange={() => {}}
        placeholder='{"type":"object","properties":{"name":{"type":"string"}}}'
        minHeight="100px"
        maxHeight="250px"
      />
    );
  }

  if (fieldKey === "retries" && nodeType === "structured-output") {
    return (
      <input
        name={fieldKey}
        type="number"
        value={Number(value ?? 2)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={inputClass}
        min={0}
        max={5}
      />
    );
  }

  // --- AI AGENT ---
  if (fieldKey === "tools" && nodeType === "ai-agent") {
    return (
      <CodeEditor
        code={String(value ?? "[]")}
        language="json"
        onCodeChange={(newCode) => onChange(newCode)}
        onLanguageChange={() => {}}
        placeholder='[{"name":"search","description":"Search the web","parameters":{...}}]'
        minHeight="100px"
        maxHeight="250px"
      />
    );
  }

  if (fieldKey === "maxIterations" && nodeType === "ai-agent") {
    return (
      <input
        name={fieldKey}
        type="number"
        value={Number(value ?? 5)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={inputClass}
        min={1}
        max={20}
      />
    );
  }

  // --- IMAGE GEN ---
  if (fieldKey === "size" && nodeType === "image-gen") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "1024x1024")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="1024x1024">1024 x 1024 (Square)</option>
        <option value="1024x1792">1024 x 1792 (Portrait)</option>
        <option value="1792x1024">1792 x 1024 (Landscape)</option>
      </select>
    );
  }

  if (fieldKey === "quality" && nodeType === "image-gen") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "standard")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="standard">Standard</option>
        <option value="hd">HD</option>
      </select>
    );
  }

  if (fieldKey === "style" && nodeType === "image-gen") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "vivid")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="vivid">Vivid</option>
        <option value="natural">Natural</option>
      </select>
    );
  }

  // --- MQTT NODES ---
  if (fieldKey === "action" && nodeType === "mqtt") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "publish")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="publish">Publish</option>
        <option value="subscribe">Subscribe</option>
      </select>
    );
  }

  if (fieldKey === "broker" && nodeType === "mqtt") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "localhost")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="localhost"
        className={inputClass}
      />
    );
  }

  if (fieldKey === "port" && nodeType === "mqtt") {
    return (
      <input
        name={fieldKey}
        type="number"
        value={Number(value ?? 1883)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={inputClass}
        min={1}
        max={65535}
      />
    );
  }

  if (fieldKey === "topic" && nodeType === "mqtt") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "automat/default")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="automat/default"
        className={inputClass}
      />
    );
  }

  if (fieldKey === "qos" && nodeType === "mqtt") {
    return (
      <select
        name={fieldKey}
        value={Number(value ?? 0)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={selectClass}
      >
        <option value={0}>0 - At most once</option>
        <option value={1}>1 - At least once</option>
        <option value={2}>2 - Exactly once</option>
      </select>
    );
  }

  if (fieldKey === "clientId" && nodeType === "mqtt") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="auto-generated"
        className={inputClass}
      />
    );
  }

  if (fieldKey === "username" && nodeType === "mqtt") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="optional"
        className={inputClass}
      />
    );
  }

  if (fieldKey === "password" && nodeType === "mqtt") {
    return (
      <VaultCredentialField
        value={String(value ?? "")}
        onChange={(v) => onChange(v)}
        placeholder="MQTT password (optional)"
        suggestedKeyName="mqtt-password"
      />
    );
  }

  if (fieldKey === "keepAlive" && nodeType === "mqtt") {
    return (
      <div className="flex items-center gap-1.5">
        <input
          name={fieldKey}
          type="number"
          value={Number(value ?? 30)}
          onChange={(e) => onChange(Number(e.target.value))}
          className={`${inputClass} flex-1`}
          min={1}
          step={1}
        />
        <span className="text-[10px] text-ui-subtle shrink-0">s</span>
      </div>
    );
  }

  // Vision toggle for LLM node
  if (fieldKey === "vision" && nodeType === "llm") {
    return (
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          name={fieldKey}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="rounded border-ui-input bg-ui-hover text-blue-700 dark:text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
        />
        <span className="text-[11px] text-ui-secondary">
          Enable image analysis (GPT-4o, Claude, LLaVA)
        </span>
      </label>
    );
  }

  // --- STT ---
  const STT_TTS_NODES = ["stt", "tts"];

  if (fieldKey === "provider" && STT_TTS_NODES.includes(nodeType)) {
    const providers =
      nodeType === "stt"
        ? [
            { value: "openai", label: "OpenAI (Whisper)" },
            { value: "deepgram", label: "Deepgram" },
            { value: "google", label: "Google Cloud" },
          ]
        : [
            { value: "openai", label: "OpenAI TTS" },
            { value: "elevenlabs", label: "ElevenLabs" },
            { value: "google", label: "Google Cloud" },
          ];
    const providerListId = `automat-speech-provider-${nodeType}`;
    return (
      <div className="space-y-1">
        <input
          name={fieldKey}
          list={providerListId}
          value={String(value ?? "openai")}
          onChange={(e) => {
          const newProvider = e.target.value;
          const defaults: Record<string, Record<string, string>> = {
            stt: { openai: "whisper-1", deepgram: "nova-2", google: "default" },
            tts: {
              openai: "tts-1",
              elevenlabs: "eleven_monolingual_v1",
              google: "en-US-Standard-A",
            },
          };
          if (onBatchConfigChange) {
            onBatchConfigChange({
              provider: newProvider,
              model: defaults[nodeType]?.[newProvider] ?? "",
            });
          } else {
            onChange(newProvider);
          }
        }}
          className={selectClass}
          placeholder="Type a service name"
        />
        <datalist id={providerListId}>
          {providers.map((p) => (
            <option key={p.value} value={p.value} label={p.label} />
          ))}
        </datalist>
        <p className="text-[9px] text-ui-subtle">
          Custom services use the OpenAI-compatible audio API. Set Base URL below.
        </p>
      </div>
    );
  }

  if (fieldKey === "apiKey" && STT_TTS_NODES.includes(nodeType)) {
    return (
      <VaultCredentialField
        value={String(value ?? "")}
        onChange={(v) => onChange(v)}
        placeholder="API Key"
        suggestedKeyName={`${String(allConfig?.provider ?? nodeType)}-api-key`}
      />
    );
  }

  if (fieldKey === "baseUrl" && STT_TTS_NODES.includes(nodeType)) {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://api.provider.com/v1"
        className={inputClass}
      />
    );
  }

  if (fieldKey === "model" && STT_TTS_NODES.includes(nodeType)) {
    const provider = String(allConfig?.provider ?? "openai");
    const models: Record<
      string,
      Record<string, { value: string; label: string }[]>
    > = {
      stt: {
        openai: [{ value: "whisper-1", label: "Whisper 1" }],
        deepgram: [
          { value: "nova-2", label: "Nova 2" },
          { value: "nova", label: "Nova" },
          { value: "base", label: "Base" },
        ],
        google: [
          { value: "default", label: "Default" },
          { value: "latest_long", label: "Latest Long" },
          { value: "latest_short", label: "Latest Short" },
        ],
      },
      tts: {
        openai: [
          { value: "tts-1", label: "TTS-1" },
          { value: "tts-1-hd", label: "TTS-1 HD" },
        ],
        elevenlabs: [
          { value: "eleven_monolingual_v1", label: "Monolingual v1" },
          { value: "eleven_multilingual_v2", label: "Multilingual v2" },
          { value: "eleven_turbo_v2", label: "Turbo v2" },
        ],
        google: [
          { value: "en-US-Standard-A", label: "Standard A" },
          { value: "en-US-Standard-B", label: "Standard B" },
          { value: "en-US-Wavenet-A", label: "WaveNet A" },
          { value: "en-US-Neural2-A", label: "Neural2 A" },
        ],
      },
    };
    return (
      <ModelPicker
        key={provider}
        value={String(value ?? "")}
        models={models[nodeType]?.[provider] ?? []}
        onChange={onChange}
      />
    );
  }

  // TTS voice selector
  if (fieldKey === "voice" && nodeType === "tts") {
    const provider = String(allConfig?.provider ?? "openai");
    const voices: Record<string, { value: string; label: string }[]> = {
      openai: [
        { value: "alloy", label: "Alloy" },
        { value: "echo", label: "Echo" },
        { value: "fable", label: "Fable" },
        { value: "onyx", label: "Onyx" },
        { value: "nova", label: "Nova" },
        { value: "shimmer", label: "Shimmer" },
      ],
      elevenlabs: [
        { value: "21m00Tcm4TlvDq8ikWAM", label: "Rachel" },
        { value: "AZnzlk1XvdvUeBnXmlld", label: "Domi" },
        { value: "EXAVITQu4vr4xnSDxMaL", label: "Bella" },
        { value: "ErXwobaYiN019PkySvjV", label: "Antoni" },
        { value: "MF3mGyEYCl7XYWbV9V6O", label: "Elli" },
        { value: "TxGEqnHWrfWFTfGW9XjX", label: "Josh" },
      ],
      google: [
        { value: "en-US-Standard-A", label: "Female A" },
        { value: "en-US-Standard-B", label: "Male B" },
        { value: "en-US-Standard-C", label: "Female C" },
        { value: "en-US-Standard-D", label: "Male D" },
      ],
    };
    const list = voices[provider] ?? voices.openai ?? [];
    return (
      <>
        <input
          name={fieldKey}
          list={`automat-tts-voices-${provider}`}
          value={String(value ?? list[0]?.value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          className={selectClass}
          placeholder="Type a voice ID"
        />
        <datalist id={`automat-tts-voices-${provider}`}>
          {list.map((v) => (
            <option key={v.value} value={v.value} label={v.label} />
          ))}
        </datalist>
      </>
    );
  }

  // --- IF/ELSE node ---
  if (fieldKey === "field" && nodeType === "if-else") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="payload.status"
        className={`${inputClass} font-mono`}
      />
    );
  }
  if (fieldKey === "operator" && nodeType === "if-else") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "==")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="==">== (equals)</option>
        <option value="!=">!= (not equal)</option>
        <option value=">">&gt; (greater than)</option>
        <option value="<">&lt; (less than)</option>
        <option value=">=">&gt;= (greater or equal)</option>
        <option value="<=">&lt;= (less or equal)</option>
        <option value="contains">contains</option>
        <option value="not_contains">not contains</option>
        <option value="starts_with">starts with</option>
        <option value="ends_with">ends with</option>
        <option value="matches">matches (regex)</option>
        <option value="exists">exists</option>
        <option value="not_exists">not exists</option>
        <option value="is_empty">is empty</option>
        <option value="is_not_empty">is not empty</option>
      </select>
    );
  }
  if (fieldKey === "value" && nodeType === "if-else") {
    const op = String(allConfig?.operator ?? "==");
    // No value needed for existence/empty checks
    if (["exists", "not_exists", "is_empty", "is_not_empty"].includes(op)) {
      return (
        <span className="text-[10px] text-ui-subtle italic">
          No value needed for this operator
        </span>
      );
    }
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Compare value"
        className={inputClass}
      />
    );
  }

  // --- IF/ELSE transform expressions ---
  if (fieldKey === "trueExpression" && nodeType === "if-else") {
    return (
      <div className="space-y-1">
        <textarea
          name={fieldKey}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`Example:\n{ "amount": ".amount * 10" }`}
          rows={3}
          spellCheck={false}
          className={`${inputClass} font-mono resize-y`}
        />
        <div className="text-[9px] text-ui-subtle">
          JSON mapping for True branch. Use ".field" to reference input values,
          supports * + - /
        </div>
      </div>
    );
  }
  if (fieldKey === "falseExpression" && nodeType === "if-else") {
    return (
      <div className="space-y-1">
        <textarea
          name={fieldKey}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`Example:\n{ "amount": ".amount * 5" }`}
          rows={3}
          spellCheck={false}
          className={`${inputClass} font-mono resize-y`}
        />
        <div className="text-[9px] text-ui-subtle">
          JSON mapping for False branch. Use ".field" to reference input values,
          supports * + - /
        </div>
      </div>
    );
  }

  // --- FILTER transform expressions ---
  if (fieldKey === "passExpression" && nodeType === "filter") {
    return (
      <div className="space-y-1">
        <input
          name={fieldKey}
          type="text"
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder='{"score": ".age * 2"}'
          className={`${inputClass} font-mono`}
        />
        <div className="text-[9px] text-ui-subtle">
          Transform for Pass output. Use ".field" refs + math operators
        </div>
      </div>
    );
  }
  if (fieldKey === "rejectExpression" && nodeType === "filter") {
    return (
      <div className="space-y-1">
        <input
          name={fieldKey}
          type="text"
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder='{"reason": "rejected"}'
          className={`${inputClass} font-mono`}
        />
        <div className="text-[9px] text-ui-subtle">
          Transform for Reject output. Use ".field" refs + math operators
        </div>
      </div>
    );
  }

  // --- LOOP node ---
  if (fieldKey === "field" && nodeType === "loop") {
    return (
      <input
        name={fieldKey}
        type="text"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        placeholder="payload.items"
        className={`${inputClass} font-mono`}
      />
    );
  }
  if (fieldKey === "itemExpression" && nodeType === "loop") {
    return (
      <div className="space-y-1">
        <input
          name={fieldKey}
          type="text"
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder='{"name": ".name", "total": ".price * .qty"}'
          className={`${inputClass} font-mono`}
        />
        <div className="text-[9px] text-ui-subtle">
          Transform each item. ".field" references item properties
        </div>
      </div>
    );
  }

  // --- CRON TRIGGER ---
  if (fieldKey === "cron" && nodeType === "cron-trigger") {
    return (
      <div className="space-y-1">
        <input
          name={fieldKey}
          type="text"
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0 * * * *"
          className={`${inputClass} font-mono`}
        />
        <div className="text-[9px] text-ui-subtle">
          Format: min hour dom month dow (e.g. "0 9 * * 1-5" = weekdays 9am)
        </div>
      </div>
    );
  }
  if (fieldKey === "timezone" && nodeType === "cron-trigger") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "UTC")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="UTC">UTC</option>
        <option value="America/New_York">America/New_York</option>
        <option value="America/Chicago">America/Chicago</option>
        <option value="America/Denver">America/Denver</option>
        <option value="America/Los_Angeles">America/Los_Angeles</option>
        <option value="America/Bogota">America/Bogota</option>
        <option value="America/Sao_Paulo">America/Sao_Paulo</option>
        <option value="America/Mexico_City">America/Mexico_City</option>
        <option value="Europe/London">Europe/London</option>
        <option value="Europe/Berlin">Europe/Berlin</option>
        <option value="Europe/Madrid">Europe/Madrid</option>
        <option value="Asia/Tokyo">Asia/Tokyo</option>
        <option value="Asia/Shanghai">Asia/Shanghai</option>
      </select>
    );
  }

  if (fieldKey === "authToken" && nodeType === "webhook-trigger") {
    const authType = String(allConfig?.authType ?? "none");
    if (authType === "none") {
      return (
        <span className="text-[10px] text-ui-subtle italic">
          No auth required
        </span>
      );
    }
    const placeholders: Record<string, string> = {
      bearer: "Bearer token (e.g. sk-abc123...)",
      basic: "username:password",
      hmac: "HMAC secret key",
    };
    return (
      <VaultCredentialField
        value={String(value ?? "")}
        onChange={(v) => onChange(v)}
        placeholder={placeholders[authType] ?? "Auth token"}
        suggestedKeyName={`webhook-${authType}-token`}
      />
    );
  }
  // ── Mapper node ───────────────────────────────────────────────
  if (nodeType === "mapper" && fieldKey === "mappings") {
    const mappings: { from: string; to: string }[] = Array.isArray(value)
      ? (value as { from: string; to: string }[])
      : [{ from: "", to: "" }];

    const updateMapping = (idx: number, field: "from" | "to", val: string) => {
      const updated = mappings.map((m, i) =>
        i === idx ? { ...m, [field]: val } : m,
      );
      onChange(updated);
    };

    const addMapping = () => {
      onChange([...mappings, { from: "", to: "" }]);
    };

    const removeMapping = (idx: number) => {
      if (mappings.length <= 1) return;
      onChange(mappings.filter((_, i) => i !== idx));
    };

    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-[9px] text-ui-subtle px-1">
          <span className="flex-1">Source (input path)</span>
          <span className="w-4" />
          <span className="flex-1">Target (output key)</span>
          <span className="w-6" />
        </div>
        {mappings.map((m, idx) => (
          <div
            key={`mapping-${m.from}-${m.to}-${idx}`}
            className="flex items-center gap-1.5"
          >
            <input
              name={fieldKey}
              type="text"
              value={m.from}
              onChange={(e) => updateMapping(idx, "from", e.target.value)}
              placeholder="body.name"
              className={`${inputClass} flex-1 font-mono text-[11px]`}
            />
            <span className="text-ui-subtle text-xs">→</span>
            <input
              name={fieldKey}
              type="text"
              value={m.to}
              onChange={(e) => updateMapping(idx, "to", e.target.value)}
              placeholder="name"
              className={`${inputClass} flex-1 font-mono text-[11px]`}
            />
            <button
              type="button"
              onClick={() => removeMapping(idx)}
              disabled={mappings.length <= 1}
              className="p-1 text-ui-subtle hover:text-red-800 dark:hover:text-red-400 disabled:opacity-30
                disabled:cursor-not-allowed transition-colors"
              title="Remove mapping"
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={addMapping}
          className="flex items-center gap-1 text-[10px] text-accent-700 dark:text-accent-400 hover:text-accent-800 dark:hover:text-accent-300
            transition-colors mt-1"
        >
          <Plus size={12} />
          Add field mapping
        </button>
      </div>
    );
  }

  if (nodeType === "mapper" && fieldKey === "passThrough") {
    return (
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          name={fieldKey}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="rounded border-ui-input bg-ui-surface text-accent-700 dark:text-accent-500 focus:ring-accent-500"
        />
        <span className="text-xs text-ui-secondary">
          Include all original fields (merge mode)
        </span>
      </label>
    );
  }

  // ── Sanitize node ──────────────────────────────────────────────
  if (nodeType === "sanitize" && fieldKey === "fields") {
    return (
      <div>
        <textarea
          name={fieldKey}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder="headers.authorization, body.password, body.ssn"
          className={`${inputClass} font-mono resize-none`}
          rows={3}
        />
        <p className="text-[9px] text-ui-subtle mt-1">
          Comma-separated dot-notation paths to sanitize
        </p>
      </div>
    );
  }

  if (nodeType === "sanitize" && fieldKey === "strategy") {
    return (
      <select
        name={fieldKey}
        value={String(value ?? "mask")}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="mask">Mask (sk-***x8Y)</option>
        <option value="redact">Redact ([REDACTED])</option>
        <option value="hash">Hash (SHA-256)</option>
        <option value="remove">Remove (set null)</option>
      </select>
    );
  }

  if (nodeType === "sanitize" && fieldKey === "detectPatterns") {
    return (
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          name={fieldKey}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="rounded border-ui-input bg-ui-surface text-accent-700 dark:text-accent-500 focus:ring-accent-500"
        />
        <span className="text-xs text-ui-secondary">
          Auto-detect sensitive patterns in all values
        </span>
      </label>
    );
  }

  if (nodeType === "sanitize" && fieldKey === "patterns") {
    const allPatterns = [
      { id: "credit_card", label: "Credit Cards" },
      { id: "email", label: "Email Addresses" },
      { id: "bearer_token", label: "Bearer Tokens" },
      { id: "phone", label: "Phone Numbers" },
      { id: "ip_address", label: "IP Addresses" },
    ];
    const current = String(value ?? "")
      .split(",")
      .map((s: string) => s.trim())
      .filter(Boolean);
    const toggle = (id: string) => {
      const newPatterns = current.includes(id)
        ? current.filter((p: string) => p !== id)
        : [...current, id];
      onChange(newPatterns.join(","));
    };
    return (
      <div className="space-y-1.5">
        {allPatterns.map((p) => (
          <label key={p.id} className="flex items-center gap-2 cursor-pointer">
            <input
              name={fieldKey}
              type="checkbox"
              checked={current.includes(p.id)}
              onChange={() => toggle(p.id)}
              className="rounded border-ui-input bg-ui-surface text-accent-700 dark:text-accent-500 focus:ring-accent-500"
            />
            <span className="text-xs text-ui-secondary">{p.label}</span>
          </label>
        ))}
      </div>
    );
  }

  // No smart field
  return null;
}

/** Check if a key has a smart field renderer */
function hasSmartField(key: string, nodeType: string): boolean {
  // Registry-driven fields
  if (lookupField(nodeType, key)) return true;

  const AI_NODES = [
    "llm",
    "embeddings",
    "structured-output",
    "ai-agent",
    "image-gen",
  ];
  return (
    (nodeType === "http-request" && key === "headers") ||
    ["method", "statusCode", "url", "timeout", "code"].includes(key) ||
    (key === "action" &&
      [
        "json",
        "mqtt",
        "csv",
      ].includes(nodeType)) ||
    (nodeType === "csv" && ["delimiter", "hasHeaders"].includes(key)) ||
    (nodeType === "aggregator" &&
      ["operation", "field", "groupBy"].includes(key)) ||
    (nodeType === "batch" && ["size", "field"].includes(key)) ||
    key === "unit" ||
    (nodeType === "database" &&
      [
        "dbType",
        "host",
        "port",
        "database",
        "user",
        "password",
        "query",
      ].includes(key)) ||
    (AI_NODES.includes(nodeType) &&
      [
        "provider",
        "model",
        "apiKey",
        "baseUrl",
        "systemPrompt",
        "temperature",
        "maxTokens",
        "vision",
      ].includes(key)) ||
    (nodeType === "prompt-template" && ["template"].includes(key)) ||
    (nodeType === "text-splitter" &&
      ["strategy", "chunkSize", "overlap"].includes(key)) ||
    (nodeType === "structured-output" && ["schema", "retries"].includes(key)) ||
    (nodeType === "ai-agent" && ["tools", "maxIterations"].includes(key)) ||
    (nodeType === "image-gen" && ["size", "quality", "style"].includes(key)) ||
    (nodeType === "mqtt" &&
      [
        "action",
        "broker",
        "port",
        "topic",
        "qos",
        "clientId",
        "username",
        "password",
        "keepAlive",
      ].includes(key)) ||
    (["stt", "tts"].includes(nodeType) &&
      ["provider", "model", "apiKey", "voice"].includes(key)) ||
    (nodeType === "if-else" &&
      [
        "field",
        "operator",
        "value",
        "trueExpression",
        "falseExpression",
      ].includes(key)) ||
    (nodeType === "filter" &&
      ["passExpression", "rejectExpression"].includes(key)) ||
    (nodeType === "loop" && ["field", "itemExpression"].includes(key)) ||
    (nodeType === "cron-trigger" && ["cron", "timezone"].includes(key)) ||
    (nodeType === "webhook-trigger" && key === "authToken") ||
    (nodeType === "sanitize" &&
      ["fields", "strategy", "detectPatterns", "patterns"].includes(key)) ||
    (nodeType === "mapper" && ["mappings", "passThrough"].includes(key))
  );
}

/** Available switch operators with human-friendly labels */
const SWITCH_OPERATORS: { value: string; label: string }[] = [
  { value: "eq", label: "== (equals)" },
  { value: "neq", label: "!= (not equal)" },
  { value: "gt", label: "> (greater)" },
  { value: "lt", label: "< (less)" },
  { value: "gte", label: ">= (greater or equal)" },
  { value: "lte", label: "<= (less or equal)" },
  { value: "contains", label: "contains" },
  { value: "regex", label: "matches regex" },
  { value: "empty", label: "is empty" },
  { value: "notempty", label: "is not empty" },
  { value: "true", label: "is truthy" },
  { value: "false", label: "is falsy" },
];

interface SwitchRule {
  type: string;
  value?: string;
  port: string;
  transform?: string;
}

/** Inline rules editor for Switch nodes */
function SwitchRulesEditor({
  rules,
  outputs,
  onChange,
}: {
  rules: SwitchRule[];
  outputs: { id: string; name: string }[];
  onChange: (rules: SwitchRule[]) => void;
}) {
  const updateRule = (index: number, field: keyof SwitchRule, val: string) => {
    const updated = rules.map((r, i) =>
      i === index ? { ...r, [field]: val } : r,
    );
    onChange(updated);
  };

  const addRule = () => {
    const nextPort = outputs.find(
      (o) => o.id !== "default" && !rules.some((r) => r.port === o.id),
    );
    onChange([
      ...rules,
      { type: "eq", value: "", port: nextPort?.id ?? outputs[0]?.id ?? "out1" },
    ]);
  };

  const removeRule = (index: number) => {
    onChange(rules.filter((_, i) => i !== index));
  };

  // Operators that don't need a value input
  const noValueOps = new Set(["empty", "notempty", "true", "false"]);

  return (
    <div className="space-y-2">
      {rules.map((rule, i) => (
        <div
          key={`rule-${rule.type}-${rule.port}-${i}`}
          className="bg-ui-surface/60 rounded-md p-2 space-y-1.5 border border-ui-line/50"
        >
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-ui-subtle shrink-0 w-4">
              {i + 1}.
            </span>
            <select
              value={rule.type}
              onChange={(e) => updateRule(i, "type", e.target.value)}
              className="flex-1 bg-ui-surface border border-ui-line rounded px-2 py-1
                text-[11px] text-ui-text focus:outline-none focus:border-accent-500"
            >
              {SWITCH_OPERATORS.map((op) => (
                <option key={op.value} value={op.value}>
                  {op.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => removeRule(i)}
              className="p-1 hover:bg-ui-hover rounded transition-colors"
            >
              <Trash2
                size={11}
                className="text-ui-subtle hover:text-red-800 dark:hover:text-red-400"
              />
            </button>
          </div>
          <div className="flex items-center gap-1.5 ml-4">
            {!noValueOps.has(rule.type) && (
              <input
                type="text"
                value={rule.value ?? ""}
                onChange={(e) => updateRule(i, "value", e.target.value)}
                placeholder="value"
                className="flex-1 bg-ui-surface border border-ui-line rounded px-2 py-1
                  text-[11px] text-ui-text font-mono focus:outline-none focus:border-accent-500"
              />
            )}
            <span className="text-[10px] text-ui-subtle shrink-0">→</span>
            <select
              value={rule.port}
              onChange={(e) => updateRule(i, "port", e.target.value)}
              className="w-24 bg-ui-surface border border-ui-line rounded px-2 py-1
                text-[11px] text-ui-text focus:outline-none focus:border-accent-500"
            >
              {outputs
                .filter((o) => o.id !== "default")
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="ml-4 mt-1">
            <input
              type="text"
              value={rule.transform ?? ""}
              onChange={(e) => updateRule(i, "transform", e.target.value)}
              placeholder='Transform: {"amount":".amount * 2"}'
              className="w-full bg-ui-surface border border-ui-line rounded px-2 py-1
                text-[10px] text-ui-text font-mono focus:outline-none focus:border-accent-500
                placeholder:text-ui-subtle"
            />
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={addRule}
        className="flex items-center gap-1.5 text-[11px] text-ui-subtle hover:text-accent-400
          px-2 py-1 hover:bg-ui-surface rounded transition-colors w-full"
      >
        <Plus size={12} />
        <span>Add rule</span>
      </button>
    </div>
  );
}

export function ConfigPanel() {
  const selectedNodeId = useUIStore((s) => s.selectedNodeId);
  const configPanelOpen = useUIStore((s) => s.configPanelOpen);
  const closeConfigPanel = useUIStore((s) => s.closeConfigPanel);
  const nodes = useFlowStore((s) => s.nodes);
  const updateNodeData = useFlowStore((s) => s.updateNodeData);

  const [view, setView] = useState<{ node: string | null; tab: string }>({ node: null, tab: "Settings" });
  const tab = view.node === selectedNodeId ? view.tab : "Settings";
  const logs = useEngineStore((s) => s.logs);
  const nodeMap = useEngineStore((s) => s.nodeMap);
  const dataEvent = [...logs].reverse().find(({ event }) => tab === "Input"
    ? event.type === "message_sent" && !!event.to_node && nodeMap[event.to_node] === selectedNodeId
    : event.type === "node_completed" && !!event.node_id && nodeMap[event.node_id] === selectedNodeId);
  const preview = tab === "Input" ? dataEvent?.event.payload : dataEvent?.event.output;

  if (!configPanelOpen || !selectedNodeId) return null;

  const node = nodes.find((n) => n.id === selectedNodeId);
  if (!node) return null;

  const data = node.data as unknown as Z8NodeData;
  const color = CATEGORY_COLORS[data.category] ?? "#6366f1";
  const inputs = data.inputs ?? [];
  const outputs = data.outputs ?? [];
  const status: NodeStatus = data.status ?? "idle";
  const statusBadge = STATUS_BADGES[status] ?? STATUS_BADGES.idle;
  const nodeType = String(data.nodeType ?? data.type ?? "unknown");
  const config: Record<string, unknown> = nodeType === "cron-trigger"
    ? { ...CRON_TRIGGER_DEFAULTS, ...data.config }
    : data.config ?? {};


  const editableFields =
    nodeType === "http-request" && Array.isArray(data.editableFields)
      ? data.editableFields
      : undefined;
  const configEntries = Object.entries(config).filter(([key]) => {
    if (nodeType === "cron-trigger") {
      return config.scheduleMode === "interval"
        ? key !== "cron" && key !== "timezone"
        : key !== "interval" && key !== "intervalUnit";
    }
    return editableFields?.includes(key) ?? true;
  });

  const handleConfigChange = (key: string, value: unknown) => {
    updateNodeData(selectedNodeId, {
      config: { ...config, [key]: value },
    } as Partial<Z8NodeData>);
  };

  const handleBatchConfigChange = (updates: Record<string, unknown>) => {
    updateNodeData(selectedNodeId, {
      config: { ...config, ...updates },
    } as Partial<Z8NodeData>);
  };

  return (
    <div className="absolute inset-y-0 right-0 z-30 flex h-full w-[min(340px,100%)] flex-col border-l border-ui-line bg-ui-panel shadow-xl lg:static lg:shrink-0 lg:shadow-none">
      {/* Header with color accent */}
      <div className="border-b border-ui-line">
        <div className="h-1 w-full" style={{ backgroundColor: color }} />
        <div className="flex items-center justify-between p-3">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{
                backgroundColor: `${color}20`,
                border: `1px solid ${color}40`,
              }}
            >
              <Zap size={16} style={{ color }} />
            </div>
            <div>
              <div className="text-sm font-medium text-ui-text">
                {data.label}
              </div>
              <div className="text-[10px] text-ui-subtle font-mono">
                {nodeType}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={closeConfigPanel}
            className="p-1.5 hover:bg-ui-hover rounded-lg transition-colors"
          >
            <X size={16} className="text-ui-muted" />
          </button>
        </div>

        {/* Status badge */}
        <div className="px-3 pb-2.5 flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 text-[11px] ${statusBadge.color}`}
          >
            <statusBadge.Icon
              size={12}
              className={status === "running" ? "animate-spin" : ""}
            />
            <span>{statusBadge.label}</span>
          </div>
        </div>
      </div>

      {/* Config form */}
      <nav aria-label="Node inspector" className="flex gap-1 border-b border-ui-divider px-3">
        {["Settings", "Input", "Output"].map((item) => (
          <button key={item} type="button" aria-pressed={tab === item}
            className={`border-b-2 px-3 py-2 text-sm ${tab === item ? "border-emerald-600 font-semibold text-ui-strong" : "border-transparent text-ui-muted"}`}
            onClick={() => setView({ node: selectedNodeId, tab: item })}>{item}</button>
        ))}
      </nav>
      {tab !== "Settings" ? (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          {preview === undefined
            ? <p className="text-sm text-ui-muted">No {tab.toLowerCase()} captured yet.</p>
            : <pre className="whitespace-pre-wrap break-all rounded-lg bg-ui-surface p-3 text-xs">{JSON.stringify(preview, null, 2)}</pre>}
        </div>
      ) : (
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Node Name */}
        <div>
          <label
            htmlFor="config-node-name"
            className="text-[10px] font-semibold text-ui-subtle uppercase tracking-wider block mb-1"
          >
            Node Name
          </label>
          <input
            id="config-node-name"
            type="text"
            value={data.label}
            onChange={(e) =>
              updateNodeData(selectedNodeId, {
                label: e.target.value,
              } as Partial<Z8NodeData>)
            }
            className="w-full bg-ui-surface border border-ui-line rounded-md px-3 py-1.5
              text-xs text-ui-text focus:outline-none focus:border-accent-500 transition-colors"
          />
        </div>

        {nodeType === "http-request" && !editableFields && (
          <SaveCustomHttpNode
            key={selectedNodeId}
            label={data.label}
            config={config}
          />
        )}
        {editableFields && configEntries.length === 0 && (
          <p className="text-xs text-ui-muted">
            This custom node has no editable request fields.
          </p>
        )}

        {/* Configuration section */}
        {configEntries.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Settings size={12} className="text-ui-subtle" />
              <span className="text-[10px] font-semibold text-ui-subtle uppercase tracking-wider">
                Configuration
              </span>
            </div>
            <div className="space-y-2.5">
              {configEntries.map(([key, value]) => {
                // Hide language field when it's paired with a code field (handled by CodeEditor)
                if (key === "language" && config.code !== undefined) {
                  return null;
                }

                // Switch rules get a dedicated editor
                if (
                  key === "rules" &&
                  nodeType === "switch" &&
                  Array.isArray(value)
                ) {
                  return (
                    <div key={key}>
                      <span className="text-[10px] font-medium text-ui-muted block mb-1.5">
                        Rules
                      </span>
                      <SwitchRulesEditor
                        rules={value as SwitchRule[]}
                        outputs={outputs}
                        onChange={(newRules) =>
                          handleConfigChange("rules", newRules)
                        }
                      />
                    </div>
                  );
                }

                // Only associate the label with a control when this branch
                // renders a native input carrying `id={`config-${key}`}`.
                // SmartConfigField and the boolean toggle don't, so pointing a
                // `for` at them would be an invalid label reference.
                const usesNativeInput =
                  !hasSmartField(key, nodeType) && typeof value !== "boolean";

                return (
                  <div key={key}>
                    <label
                      htmlFor={usesNativeInput ? `config-${key}` : undefined}
                      className="text-[10px] font-medium text-ui-muted block mb-1"
                    >
                      {nodeType === "cron-trigger" && key === "scheduleMode"
                        ? "Schedule"
                        : humanizeKey(key)}
                    </label>
                    {hasSmartField(key, nodeType) ? (
                      <SmartConfigField
                        key={
                          key === "model" || key === "headers"
                            ? selectedNodeId
                            : undefined
                        }
                        fieldKey={key}
                        value={value}
                        nodeType={nodeType}
                        onChange={(val) => handleConfigChange(key, val)}
                        allConfig={config}
                        onConfigChange={handleConfigChange}
                        onBatchConfigChange={handleBatchConfigChange}
                        nodeLabel={data.label}
                      />
                    ) : typeof value === "string" &&
                      (key === "code" || value.length > 50) ? (
                      <textarea
                        id={`config-${key}`}
                        value={String(value)}
                        onChange={(e) =>
                          handleConfigChange(key, e.target.value)
                        }
                        rows={key === "code" ? 6 : 3}
                        className="w-full bg-ui-surface border border-ui-line rounded-md px-3 py-1.5
                        text-xs text-ui-text font-mono focus:outline-none focus:border-accent-500
                        transition-colors resize-y"
                        spellCheck={false}
                      />
                    ) : typeof value === "number" ? (
                      <input
                        id={`config-${key}`}
                        type="number"
                        value={Number(value)}
                        onChange={(e) =>
                          handleConfigChange(key, Number(e.target.value))
                        }
                        className="w-full bg-ui-surface border border-ui-line rounded-md px-3 py-1.5
                        text-xs text-ui-text focus:outline-none focus:border-accent-500 transition-colors"
                      />
                    ) : typeof value === "boolean" ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleConfigChange(key, !value)}
                          className={`
                          w-9 h-5 rounded-full transition-colors relative shrink-0
                          ${value ? "bg-accent-600" : "bg-ui-hover"}
                        `}
                        >
                          <div
                            className={`
                            w-3.5 h-3.5 bg-white rounded-full absolute top-[3px] transition-transform
                            ${value ? "translate-x-[19px]" : "translate-x-[3px]"}
                          `}
                          />
                        </button>
                        <span className="text-[10px] text-ui-subtle">
                          {value ? "Enabled" : "Disabled"}
                        </span>
                      </div>
                    ) : typeof value === "object" && value !== null ? (
                      <textarea
                        id={`config-${key}`}
                        value={JSON.stringify(value, null, 2)}
                        onChange={(e) => {
                          try {
                            handleConfigChange(key, JSON.parse(e.target.value));
                          } catch {
                            // Don't update if invalid JSON - user is still typing
                          }
                        }}
                        rows={4}
                        className="w-full bg-ui-surface border border-ui-line rounded-md px-3 py-1.5
                        text-xs text-ui-text font-mono focus:outline-none focus:border-accent-500
                        transition-colors resize-y"
                        spellCheck={false}
                      />
                    ) : (
                      <input
                        id={`config-${key}`}
                        type="text"
                        value={String(value)}
                        onChange={(e) =>
                          handleConfigChange(key, e.target.value)
                        }
                        className="w-full bg-ui-surface border border-ui-line rounded-md px-3 py-1.5
                        text-xs text-ui-text font-mono focus:outline-none focus:border-accent-500
                        transition-colors"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Test / Mock panel */}
        <NodeTestPanel
          key={selectedNodeId}
          nodeType={nodeType}
          config={config}
        />

        {/* Ports section */}
        {(inputs.length > 0 || outputs.length > 0) && (
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Zap size={12} className="text-ui-subtle" />
              <span className="text-[10px] font-semibold text-ui-subtle uppercase tracking-wider">
                Ports
              </span>
            </div>

            {inputs.length > 0 && (
              <div className="mb-2">
                <div className="text-[10px] text-ui-subtle mb-1">Inputs</div>
                <div className="space-y-1">
                  {inputs.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center gap-2 px-2 py-1 bg-ui-surface/50 rounded text-xs"
                    >
                      <div
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: PORT_COLORS[p.type] ?? "#94A3B8",
                        }}
                      />
                      <span className="text-ui-secondary">{p.name}</span>
                      <span className="text-ui-subtle font-mono text-[10px] ml-auto">
                        {p.type}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {outputs.length > 0 && (
              <div>
                <div className="text-[10px] text-ui-subtle mb-1">Outputs</div>
                <div className="space-y-1">
                  {outputs.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center gap-2 px-2 py-1 bg-ui-surface/50 rounded text-xs"
                    >
                      <div
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: PORT_COLORS[p.type] ?? "#94A3B8",
                        }}
                      />
                      <span className="text-ui-secondary">{p.name}</span>
                      <span className="text-ui-subtle font-mono text-[10px] ml-auto">
                        {p.type}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      )}
      {/* Footer */}
      <div className="p-3 border-t border-ui-line">
        <div className="text-[10px] text-ui-subtle font-mono truncate">
          {outputs.length === 1 && (
            <button type="button" className="w-full rounded-lg border border-ui-line px-3 py-2 font-sans text-sm text-ui-strong hover:bg-ui-hover"
              onClick={() => useUIStore.getState().setPicker({ nodeId: selectedNodeId, portId: outputs[0]!.id })}>
              + Add next step
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
