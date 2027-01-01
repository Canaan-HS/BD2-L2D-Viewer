import { fileURLToPath, URL } from "node:url";

import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import externalModelsPlugin from "./scripts/vite-plugin-external-models.ts";

// https://vite.dev/config/
export default defineConfig({
    // Relative base keeps assets working on both the root and /<repo>/ GitHub Pages subpath.
    base: "./",
    plugins: [vue(), tailwindcss(), externalModelsPlugin()],
    resolve: {
        alias: {
            "@": fileURLToPath(new URL("./src", import.meta.url))
        }
    },
    server: {
        watch: {
            ignored: ["**/public/**", "**/dist/**", "**/tools/**"]
        }
    }
});
