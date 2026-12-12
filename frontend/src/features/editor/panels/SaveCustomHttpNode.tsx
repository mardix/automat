import type { CustomHttpNode } from "@/api/customHttpNodes";
import { extractErrorMessage } from "@/lib/extractError";
import { HTTP_REQUEST_DEFINITION } from "@/lib/nodeDefinitions";
import { inputClass } from "@/lib/styles";
import { type FormEvent, useState } from "react";
import { useCustomHttpNodes } from "../CustomHttpNodes";

const fields = {
  url: "URL",
  method: "Method",
  headers: "Headers",
  bodyPath: "Body path",
  timeout: "Timeout",
} satisfies Record<keyof CustomHttpNode["config"], string>;

type HttpField = keyof typeof fields;
const httpFields = Object.keys(fields) as HttpField[];

export function SaveCustomHttpNode({
  label,
  config,
}: {
  label: string;
  config: Record<string, unknown>;
}) {
  const { save } = useCustomHttpNodes();
  const [name, setName] = useState<string | null>(null);
  const [editable, setEditable] = useState<HttpField[]>(["url"]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = name?.trim();
    if (!trimmedName || saving) return;
    setError("");
    setSaving(true);
    try {
      const defaultConfig = HTTP_REQUEST_DEFINITION.defaultConfig;
      const template = await save({
        name: trimmedName,
        config: Object.fromEntries(
          httpFields.map((field) => [
            field,
            config[field] ?? defaultConfig[field],
          ]),
        ),
        editable_fields: editable,
      });
      setSaved(`Added “${template.name}” to Custom Nodes.`);
      setName(null);
    } catch (err) {
      setError(
        await extractErrorMessage(err, "Could not save the custom node"),
      );
    } finally {
      setSaving(false);
    }
  };

  if (name === null) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          className="w-full rounded-md border border-ui-line px-3 py-2 text-xs text-ui-text hover:bg-ui-surface"
          onClick={() => {
            setSaved("");
            setName(label.slice(0, 100));
          }}
        >
          Save as custom node
        </button>
        {saved && (
          <output className="block text-xs text-ui-muted">{saved}</output>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-md border border-ui-line p-3"
    >
      <label className="block space-y-1 text-xs text-ui-secondary">
        <span>Custom node name</span>
        <input
          className={inputClass}
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <fieldset className="space-y-2 text-xs text-ui-secondary">
        <legend className="font-medium text-ui-text">Editable fields</legend>
        <p className="text-ui-muted">
          Unchecked fields keep their current values.
        </p>
        {httpFields.map((field) => (
          <label key={field} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={editable.includes(field)}
              onChange={(event) => {
                const checked = event.target.checked;
                setEditable((current) =>
                  checked
                    ? [...current, field]
                    : current.filter((item) => item !== field),
                );
              }}
              className="accent-accent-600"
            />
            {fields[field]}
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving || !name.trim()}
          className="rounded-md bg-accent-600 px-3 py-2 text-xs font-medium text-white hover:bg-accent-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save custom node"}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            setName(null);
            setError("");
          }}
          className="rounded-md px-3 py-2 text-xs text-ui-muted hover:bg-ui-surface"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
