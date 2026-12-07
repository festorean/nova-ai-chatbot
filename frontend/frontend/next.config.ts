import { readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/**
 * The canonical catalogue, read once when the site is BUILT and compiled into
 * the server code that uses it (src/lib/catalogue.ts). The running site, the
 * enquiry form included, then never needs the backend folder on disk. Only
 * public listing data; never put a secret in `env`.
 */
function catalogueAtBuild(): string {
  const file =
    process.env.NOVA_CATALOGUE_PATH ??
    path.join(process.cwd(), "..", "..", "backend", "data", "properties.json");
  try {
    return readFileSync(file, "utf8");
  } catch {
    return ""; // `next start` without the file is fine; a build fails in catalogue.ts
  }
}

const nextConfig: NextConfig = {
  env: { CATALOGUE_AT_BUILD: catalogueAtBuild() },
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // 75 is the default; 85 is reserved for large editorial photography.
    qualities: [75, 85],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
