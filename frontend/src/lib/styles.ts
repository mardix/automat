/** Shared Tailwind CSS class constants for Automat UI components. */

/** Compact input for config panels and editor UI (text-xs, smaller padding) */
export const inputClass =
  "w-full bg-ui-surface border border-ui-input rounded px-2 py-1.5 text-xs text-ui-text placeholder-ui-subtle focus:outline-none focus:border-accent-500";

/** Standard input for full-page forms (text-sm, more padding) */
export const formInputClass =
  "w-full bg-ui-surface border border-ui-line rounded-md px-3 py-2 text-sm text-ui-text placeholder-ui-subtle focus:outline-none focus:border-accent-500";

export const selectClass =
  "w-full bg-ui-surface border border-ui-input rounded px-2 py-1.5 text-xs text-ui-text focus:outline-none focus:border-accent-500";

/** Compact label for config panels (10px) */
export const labelClass = "text-[10px] font-medium text-ui-muted block mb-1";

/** Standard label for full-page forms (xs) */
export const formLabelClass = "block text-xs text-ui-muted mb-1.5";

export const textareaClass = `${inputClass} font-mono resize-none`;

export const errorBannerClass =
  "mb-6 bg-red-900/20 border border-red-700 rounded-lg p-4 flex items-start gap-3";
