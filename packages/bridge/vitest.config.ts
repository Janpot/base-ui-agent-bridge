import react from "@vitejs/plugin-react"
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ["react", "react-dom"] },
  optimizeDeps: {
    include: [
      "react-dom/client", "@base-ui/react/accordion", "@base-ui/react/alert-dialog",
      "@base-ui/react/button", "@base-ui/react/field", "@base-ui/react/menu",
      "@base-ui/react/select", "@base-ui/react/switch", "@base-ui/react/tabs",
    ],
  },
  server: { fs: { allow: ["../.."] } },
  test: {
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      screenshotFailures: false,
      instances: [{ browser: "chromium" }],
    },
  },
})
