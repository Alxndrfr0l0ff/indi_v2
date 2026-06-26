/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy:       "#0a1628",
        navy2:      "#1a2d4a",
        accent:     "#1447e6",
        green:      "#0d7a4e",
        "green-bg": "#edfaf4",
        red:        "#c5251a",
        "red-bg":   "#fef2f1",
        muted:      "#6b7a8d",
        muted2:     "#9aa3af",
        border:     "#e2e6ec",
        border2:    "#edf0f4",
        surface:    "#f9fafb",
        zebra:      "#f4f6f9",
      },
      fontFamily: {
        sans:  ["'Nunito Sans'", "sans-serif"],
        mono:  ["'JetBrains Mono'", "monospace"],
      },
    },
  },
  plugins: [],
};
