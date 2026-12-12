import type { Config } from "tailwindcss";
import colors from "tailwindcss/colors";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ui: {
          page: "rgb(var(--ui-page) / <alpha-value>)",
          panel: "rgb(var(--ui-panel) / <alpha-value>)",
          surface: "rgb(var(--ui-surface) / <alpha-value>)",
          hover: "rgb(var(--ui-hover) / <alpha-value>)",
          raised: "rgb(var(--ui-raised) / <alpha-value>)",
          strong: "rgb(var(--ui-strong) / <alpha-value>)",
          text: "rgb(var(--ui-text) / <alpha-value>)",
          secondary: "rgb(var(--ui-secondary) / <alpha-value>)",
          muted: "rgb(var(--ui-muted) / <alpha-value>)",
          subtle: "rgb(var(--ui-subtle) / <alpha-value>)",
          divider: "rgb(var(--ui-divider) / <alpha-value>)",
          line: "rgb(var(--ui-line) / <alpha-value>)",
          input: "rgb(var(--ui-input) / <alpha-value>)",
        },
        accent: colors.slate,
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
    },
  },
  plugins: [],
} satisfies Config;
