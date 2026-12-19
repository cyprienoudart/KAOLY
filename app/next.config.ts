import path from "node:path";
import type { NextConfig } from "next";

// The app reads the data contract written by data/recette/build.py (../data/out/recette)
// and one raw export for the dictation example. Tracing from the repo root lets Vercel
// (project root = app/) ship those files with the server functions.
const repoRoot = path.join(__dirname, "..");

const nextConfig: NextConfig = {
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/*": ["../data/out/recette/*.json"],
    "/action/*": ["../data/out/recette/*.json"],
    "/rejeu": ["../data/out/recette/*.json"],
    "/api/*": ["../data/out/recette/*.json", "../data/out/moteur/*.json"],
    "/rattrapage": ["../data/out/moteur/*.json"],
    "/regles": ["../data/out/moteur/*.json"],
    "/croissance": ["../data/out/moteur/*.json"],
    "/api/exemple": ["../data/raw/data/interventions/interventions_lyon.csv"],
    "/api/dictee": ["../data/raw/data/interventions/pieces_utilisees.csv", "../data/raw/data/interventions/interventions_idf.csv", "../data/raw/data/contrats/contrats_maintenance.csv"],
  },
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
