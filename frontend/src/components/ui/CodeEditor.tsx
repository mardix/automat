import { useThemeStore } from "@/stores/themeStore";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

/** Supported languages for the code editor */
export const CODE_LANGUAGES = [
  { value: "javascript", label: "JavaScript" },
  { value: "typescript", label: "TypeScript" },
  { value: "python", label: "Python" },
  { value: "sql", label: "SQL" },
  { value: "json", label: "JSON" },
  { value: "rust", label: "Rust" },
  { value: "shell", label: "Shell" },
  { value: "text", label: "Plain Text" },
] as const;

export type CodeLanguage = (typeof CODE_LANGUAGES)[number]["value"];

/** Auto-detect language from code content */
export function detectLanguage(code: string): CodeLanguage {
  const trimmed = code.trim();

  // JSON detection
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      // not valid JSON
    }
  }

  // SQL detection
  if (
    /^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH)\s/i.test(trimmed)
  ) {
    return "sql";
  }

  // Python detection
  if (
    /^(def |class |import |from |print\(|if __name__|#!.*python)/m.test(trimmed)
  ) {
    return "python";
  }

  // Shell detection
  if (/^(#!\/bin\/(ba)?sh|curl |wget |echo |export |source )/m.test(trimmed)) {
    return "shell";
  }

  // Rust detection
  if (/^(fn |let |use |mod |pub |struct |impl |enum )/m.test(trimmed)) {
    return "rust";
  }

  // TypeScript detection (before JS - checks for type annotations)
  if (
    /:\s*(string|number|boolean|any|void|never|Record|Promise)\b/.test(
      trimmed,
    ) ||
    /interface\s+\w+/.test(trimmed) ||
    /type\s+\w+\s*=/.test(trimmed)
  ) {
    return "typescript";
  }

  // Default: JavaScript (most common in Automat workflows)
  return "javascript";
}

/** Get CodeMirror language extension for a given language */
function getLanguageExtension(lang: CodeLanguage) {
  switch (lang) {
    case "javascript":
      return javascript();
    case "typescript":
      return javascript({ typescript: true });
    case "python":
      return python();
    case "sql":
      return sql();
    case "json":
      return json();
    case "rust":
      return rust();
    default:
      return [];
  }
}

const editorStyles = EditorView.theme({
  "&": {
    backgroundColor: "rgb(var(--ui-surface))",
    color: "rgb(var(--ui-text))",
    fontSize: "12px",
    borderRadius: "0 0 6px 6px",
    border: "1px solid rgb(var(--ui-line))",
    borderTop: "none",
  },
  ".cm-content": {
    fontFamily:
      'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
    padding: "8px 0",
    caretColor: "var(--code-accent)",
  },
  ".cm-cursor, &.cm-focused .cm-cursor": {
    borderLeftColor: "var(--code-accent)",
  },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: "rgb(var(--ui-hover) / 0.55)",
  },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
    backgroundColor: "rgb(var(--ui-muted) / 0.28) !important",
  },
  ".cm-gutters": {
    backgroundColor: "rgb(var(--ui-surface))",
    color: "rgb(var(--ui-subtle))",
    borderRight: "1px solid rgb(var(--ui-line))",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 8px 0 4px",
    fontSize: "10px",
  },
  ".cm-scroller": {
    overflow: "auto",
  },
  ".cm-matchingBracket": {
    backgroundColor: "rgb(var(--ui-muted) / 0.22)",
    color: "var(--code-accent) !important",
  },
});

const fullscreenStyles = EditorView.theme({
  "&": {
    fontSize: "14px",
    borderRadius: "0",
    border: "none",
  },
  ".cm-content": {
    padding: "12px 0",
  },
  ".cm-gutters": {
    backgroundColor: "rgb(var(--ui-panel))",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 12px 0 8px",
    fontSize: "12px",
  },
});

/* ─── SVG icon paths ─── */
const ExpandIcon = () => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    className="w-3.5 h-3.5"
    aria-hidden="true"
  >
    <path
      d="M6 1H1v5M15 10v5h-5M1 1l5.5 5.5M15 15l-5.5-5.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ShrinkIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4" aria-hidden="true">
    <path
      d="M1 6h5V1M10 15v-5h5M6 6L0.5 0.5M10 10l5.5 5.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const BoltIcon = () => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    className="w-3.5 h-3.5 text-ui-subtle"
    aria-hidden="true"
  >
    <path
      d="M4 1L1 8h3l-1 7 9-10H8l2-5H4z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/* ─── Language selector bar (shared between inline and fullscreen) ─── */
function LanguageBar({
  language,
  code,
  onLanguageChange,
  rightContent,
  className,
}: {
  language: CodeLanguage;
  code: string;
  onLanguageChange: (lang: CodeLanguage) => void;
  rightContent?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between px-2 py-1.5 bg-ui-panel ${className ?? ""}`}
    >
      <div className="flex items-center gap-2">
        <BoltIcon />
        <select
          value={language}
          onChange={(e) => onLanguageChange(e.target.value as CodeLanguage)}
          className="bg-transparent text-[11px] text-ui-secondary border-none outline-none
            cursor-pointer hover:text-ui-strong transition-colors appearance-none pr-4"
          style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M3 5l3 3 3-3' fill='none' stroke='%2394a3b8' stroke-width='1.5'/%3E%3C/svg%3E")`,
            backgroundRepeat: "no-repeat",
            backgroundPosition: "right center",
          }}
        >
          {CODE_LANGUAGES.map((l) => (
            <option
              key={l.value}
              value={l.value}
              className="bg-ui-surface text-ui-text"
            >
              {l.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1">
        {/* Auto-detect button */}
        <button
          type="button"
          onClick={() => {
            const detected = detectLanguage(code);
            if (detected !== language) {
              onLanguageChange(detected);
            }
          }}
          className="text-[10px] text-ui-subtle hover:text-ui-muted transition-colors px-1.5 py-0.5
            hover:bg-ui-surface rounded"
          title="Auto-detect language"
        >
          detect
        </button>
        {rightContent}
      </div>
    </div>
  );
}

/* ─── Fullscreen modal overlay ─── */
function FullscreenEditor({
  code,
  language,
  onCodeChange,
  onLanguageChange,
  onClose,
  placeholder,
  nodeLabel,
}: {
  code: string;
  language: CodeLanguage;
  onCodeChange: (code: string) => void;
  onLanguageChange: (lang: CodeLanguage) => void;
  onClose: () => void;
  placeholder: string;
  nodeLabel?: string;
}) {
  const theme = useThemeStore((state) => state.theme);

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const extensions = useMemo(() => {
    const langExt = getLanguageExtension(language);
    return [
      ...(Array.isArray(langExt) ? langExt : [langExt]),
      EditorView.lineWrapping,
      fullscreenStyles,
      editorStyles,
    ];
  }, [language]);

  const handleChange = useCallback(
    (val: string) => onCodeChange(val),
    [onCodeChange],
  );

  // Count lines and characters for the status bar
  const lineCount = code.split("\n").length;
  const charCount = code.length;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex flex-col bg-ui-page">
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-ui-line bg-ui-panel">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <svg
              viewBox="0 0 16 16"
              fill="none"
              className="w-4 h-4 text-ui-muted"
              aria-hidden="true"
            >
              <path
                d="M5 12l-3-3 3-3M11 4l3 3-3 3"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="text-sm font-medium text-ui-text">
              {nodeLabel ? `${nodeLabel} - Code Editor` : "Code Editor"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-ui-muted hover:text-ui-strong
              bg-ui-surface hover:bg-ui-hover rounded-md transition-colors border border-ui-line"
          >
            <ShrinkIcon />
            <span>Minimize</span>
            <kbd className="ml-1 text-[10px] text-ui-subtle bg-ui-panel px-1 py-0.5 rounded">
              Esc
            </kbd>
          </button>
        </div>
      </div>

      {/* Language bar */}
      <LanguageBar
        language={language}
        code={code}
        onLanguageChange={onLanguageChange}
        className="border-b border-ui-divider px-4"
      />

      {/* Editor area - fills remaining space */}
      <div className="flex-1 overflow-hidden">
        <CodeMirror
          value={code}
          onChange={handleChange}
          extensions={extensions}
          theme={theme}
          placeholder={placeholder}
          height="100%"
          basicSetup={{
            lineNumbers: true,
            highlightActiveLine: true,
            bracketMatching: true,
            closeBrackets: true,
            autocompletion: false,
            foldGutter: true,
            highlightSelectionMatches: true,
            indentOnInput: true,
            searchKeymap: true,
          }}
        />
      </div>

      {/* Status bar */}
      <div className="flex items-center justify-between px-4 py-1.5 border-t border-ui-line bg-ui-panel text-[10px] text-ui-subtle">
        <div className="flex items-center gap-4">
          <span>
            {CODE_LANGUAGES.find((l) => l.value === language)?.label ??
              language}
          </span>
          <span>
            {lineCount} {lineCount === 1 ? "line" : "lines"}
          </span>
          <span>{charCount} chars</span>
        </div>
        <span className="text-ui-subtle">Ctrl+F to search · Esc to close</span>
      </div>
    </div>,
    document.body,
  );
}

/* ─── Main exported component ─── */

interface CodeEditorProps {
  code: string;
  language: CodeLanguage;
  onCodeChange: (code: string) => void;
  onLanguageChange: (lang: CodeLanguage) => void;
  minHeight?: string;
  maxHeight?: string;
  placeholder?: string;
  /** Optional node label shown in the fullscreen header */
  nodeLabel?: string;
}

export function CodeEditor({
  code,
  language,
  onCodeChange,
  onLanguageChange,
  minHeight = "120px",
  maxHeight = "300px",
  placeholder = "// Write your code here...",
  nodeLabel,
}: CodeEditorProps) {
  const theme = useThemeStore((state) => state.theme);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const extensions = useMemo(() => {
    const langExt = getLanguageExtension(language);
    return [
      ...(Array.isArray(langExt) ? langExt : [langExt]),
      EditorView.lineWrapping,
      editorStyles,
      EditorView.theme({
        ".cm-scroller": {
          minHeight,
          maxHeight,
        },
      }),
    ];
  }, [language, minHeight, maxHeight]);

  const handleChange = useCallback(
    (val: string) => {
      onCodeChange(val);
    },
    [onCodeChange],
  );

  return (
    <>
      <div className="rounded-md overflow-hidden">
        {/* Language selector bar with expand button */}
        <LanguageBar
          language={language}
          code={code}
          onLanguageChange={onLanguageChange}
          className="border border-ui-line rounded-t-md"
          rightContent={
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              className="text-ui-subtle hover:text-ui-secondary transition-colors p-1
                hover:bg-ui-surface rounded"
              title="Expand editor"
            >
              <ExpandIcon />
            </button>
          }
        />

        {/* CodeMirror editor */}
        <CodeMirror
          value={code}
          onChange={handleChange}
          extensions={extensions}
          theme={theme}
          placeholder={placeholder}
          basicSetup={{
            lineNumbers: true,
            highlightActiveLine: true,
            bracketMatching: true,
            closeBrackets: true,
            autocompletion: false,
            foldGutter: false,
            highlightSelectionMatches: true,
            indentOnInput: true,
          }}
        />
      </div>

      {/* Fullscreen modal */}
      {isFullscreen && (
        <FullscreenEditor
          code={code}
          language={language}
          onCodeChange={onCodeChange}
          onLanguageChange={onLanguageChange}
          onClose={() => setIsFullscreen(false)}
          placeholder={placeholder}
          nodeLabel={nodeLabel}
        />
      )}
    </>
  );
}
