/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx,ts,tsx}",
    "../packages/**/src/**/*.{js,jsx,ts,tsx}"
  ],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"]
      },
      colors: {
        saare: {
          bg: "#05070a",
          panel: "#0a0e14",
          elevated: "#111722",
          border: "#1e293b",
          accent: "#06b6d4",
          accentHover: "#0891b2",
          emerald: "#10b981",
          amber: "#f59e0b",
          crimson: "#f43f5e"
        }
      },
      boxShadow: {
        panel: "0 10px 30px -10px rgba(0, 0, 0, 0.65)",
        glowCyan: "0 0 24px -4px rgba(6, 182, 212, 0.25)"
      }
    }
  },
  plugins: []
};