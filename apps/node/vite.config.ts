import { fileURLToPath } from "node:url";

export default {
  resolve: {
    alias: {
      "@roda/shared": fileURLToPath(
        new URL("../../packages/shared/dist/index.js", import.meta.url),
      ),
    },
  },
  ssr: { noExternal: true },
  build: { target: "node24" },
};
