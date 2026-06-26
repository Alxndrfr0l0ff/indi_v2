/* eslint-env node */      // <-- підказує ESLint, що це Node-файл

const { defineConfig } = require("vite");
const react = require("@vitejs/plugin-react");
const path = require("path");         // ← додайте !

module.exports = defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),   // тепер path визначено
    },
  },
});
