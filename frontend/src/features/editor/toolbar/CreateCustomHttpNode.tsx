import type { CustomHttpNode } from "@/api/customHttpNodes";
import { extractErrorMessage } from "@/lib/extractError";
import { HTTP_REQUEST_DEFINITION } from "@/lib/nodeDefinitions";
import { inputClass } from "@/lib/styles";
import { X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useCustomHttpNodes } from "../CustomHttpNodes";

const editableFields: (keyof CustomHttpNode["config"])[] = [
  "url",
  "method",
  "headers",
  "bodyPath",
  "timeout",
];

export function CreateCustomHttpNode({ onClose }: { onClose: () => void }) {
  const { save } = useCustomHttpNodes();
  const [name, setName] = useState("");
  const [method, setMethod] = useState("POST");
  const [url, setUrl] = useState("");
  const [editable, setEditable] = useState<
    (keyof CustomHttpNode["config"])[]
  >(["url", "headers", "bodyPath"]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || !url.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const config = HTTP_REQUEST_DEFINITION.defaultConfig;
      await save({
        name: name.trim(),
        config: {
          ...config,
          method,
          url: url.trim(),
          headers: {},
          bodyPath: "req.body",
          timeout: 30000,
        },
        editable_fields: editable,
      });
      onClose();
    } catch (cause) {
      setError(await extractErrorMessage(cause, "Could not create the API node"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-api-node-title"
        className="w-full max-w-md rounded-xl border border-ui-line bg-ui-panel p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="create-api-node-title" className="text-base font-semibold text-ui-text">
              Create an API node
            </h2>
            <p className="mt-1 text-xs text-ui-muted">
              Name a reusable request, then drag it from Custom Nodes into this flow.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-md p-1 text-ui-muted hover:bg-ui-hover"
          >
            <X size={16} />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <label className="block space-y-1 text-xs text-ui-secondary">
            <span>Node name</span>
            <input
              autoFocus
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Attio · Create Contact"
              className={inputClass}
            />
          </label>
          <div className="grid grid-cols-[110px_1fr] gap-2">
            <label className="block space-y-1 text-xs text-ui-secondary">
              <span>Method</span>
              <select
                value={method}
                onChange={(event) => setMethod(event.target.value)}
                className={inputClass}
              >
                {["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 space-y-1 text-xs text-ui-secondary">
              <span>Request URL</span>
              <input
                required
                type="text"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://api.example.com/v1/contacts/{req.body.id}"
                className={inputClass}
              />
            </label>
          </div>
          <fieldset className="space-y-2 rounded-md border border-ui-line p-3 text-xs text-ui-secondary">
            <legend className="px-1 font-medium text-ui-text">Editable per node</legend>
            <p className="text-[10px] text-ui-muted">
              Keep action details fixed, or allow them to change when reused.
            </p>
            {editableFields.map((field) => (
              <label key={field} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editable.includes(field)}
                  onChange={(event) => {
                    setEditable((current) =>
                      event.target.checked
                        ? [...current, field]
                        : current.filter((item) => item !== field),
                    );
                  }}
                  className="accent-accent-600"
                />
                {{
                  url: "URL",
                  method: "Method",
                  headers: "Headers and authentication",
                  bodyPath: "Request body",
                  timeout: "Timeout",
                }[field]}
              </label>
            ))}
            <p className="pt-1 text-[10px] text-ui-muted">
              Headers stay blank in the reusable template. Add authentication after placing it.
            </p>
          </fieldset>
          {error && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-md px-3 py-2 text-xs text-ui-muted hover:bg-ui-hover">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim() || !url.trim()}
              className="rounded-md bg-accent-600 px-3 py-2 text-xs font-medium text-white hover:bg-accent-700 disabled:opacity-50"
            >
              {saving ? "Creating…" : "Create node"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
