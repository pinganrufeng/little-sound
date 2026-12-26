import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The page on the singer's and the band's tablets. It goes inside the engine, which serves it.
export default defineConfig({
  plugins: [react()],
  base: "./",
  publicDir: "public-stage",
  build: { target: "es2020", outDir: "../engine/littlesound_engine/stage_web", emptyOutDir: true, rollupOptions: { input: "stage.html" } },
});
