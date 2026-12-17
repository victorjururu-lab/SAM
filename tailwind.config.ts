import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sam-sans)", "Inter", "system-ui", "sans-serif"],
        serif: ["var(--font-sam-serif)", "Newsreader", "Georgia", "serif"],
        mono: ["var(--font-sam-mono)", "JetBrains Mono", "monospace"],
      },
      colors: {
        sam: {
          canvas: "hsl(var(--sam-canvas))",
          surface: "hsl(var(--sam-surface))",
          elevated: "hsl(var(--sam-elevated))",
          subtle: "hsl(var(--sam-subtle))",
          border: "hsl(var(--sam-border))",
          borderStrong: "hsl(var(--sam-border-strong))",
          ink: {
            primary: "hsl(var(--sam-ink-primary))",
            secondary: "hsl(var(--sam-ink-secondary))",
            muted: "hsl(var(--sam-ink-muted))",
            faint: "hsl(var(--sam-ink-faint))",
          },
          accent: {
            DEFAULT: "hsl(var(--sam-accent))",
            hover: "hsl(var(--sam-accent-hover))",
            soft: "hsl(var(--sam-accent-soft))",
            foreground: "hsl(var(--sam-accent-fg))",
            fg: "hsl(var(--sam-accent-fg))",
          },
          ai: {
            DEFAULT: "hsl(var(--sam-ai))",
            soft: "hsl(var(--sam-ai-soft))",
            glow: "hsl(var(--sam-ai-glow))",
          },
          danger: "hsl(var(--sam-danger))",
          warning: "hsl(var(--sam-warning))",
          success: "hsl(var(--sam-success))",
        },
      },
      borderRadius: {
        "sam-sm": "var(--sam-radius-sm, 6px)",
        "sam-md": "var(--sam-radius-md, 10px)",
        "sam-lg": "var(--sam-radius-lg, 14px)",
        "sam-xl": "var(--sam-radius-xl, 20px)",
      },
      boxShadow: {
        "sam-float":
          "var(--sam-shadow-float, 0 12px 32px -8px rgba(12, 15, 24, 0.16), 0 2px 6px -1px rgba(12, 15, 24, 0.08))",
        "sam-ai-halo": "0 0 0 1px hsl(var(--sam-ai) / 0.35), 0 8px 28px -6px hsl(var(--sam-ai) / 0.25)",
      },
      keyframes: {
        "sam-spring-in": {
          "0%": { opacity: "0", transform: "translateY(4px) scale(0.985)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "sam-ai-pulse": {
          "0%, 100%": { opacity: "0.55" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "sam-spring-in": "sam-spring-in 180ms cubic-bezier(0.22, 1, 0.36, 1)",
        "sam-ai-pulse": "sam-ai-pulse 2.2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
