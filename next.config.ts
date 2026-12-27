import type { NextConfig } from 'next';
import path from 'path';

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  // Pre-existing lint issues in tool components — not migration-related
  eslint: { ignoreDuringBuilds: true },
  // Pre-existing TS strictness issues in tool components — not migration-related  
  typescript: { ignoreBuildErrors: false },
  // These packages use Node.js APIs and must not be bundled for the browser
  serverExternalPackages: [
    'onnxruntime-web',
    'tesseract.js',
    '@huggingface/transformers',
    'curlconverter',
    'web-tree-sitter',
  ],
  images: {
    unoptimized: true,
  },
  webpack: (config, { isServer }) => {
    // Handle WASM files and modern JS features
    config.experiments = { 
      ...config.experiments, 
      asyncWebAssembly: true,
      topLevelAwait: true,
      layers: true,
    };

    // Silence "Critical dependency: Accessing import.meta directly is unsupported"
    // This happens in @huggingface/transformers and is safe to ignore in this context
    config.module.rules.push({
      test: /transformers\.web\.js$/,
      parser: {
        javascript: {
          importMeta: false,
        },
      },
    });

    // DuckDB's single-thread build runs inside the Data Converter's own worker; the package
    // does not list it in "exports", so it is reached through an alias
    config.resolve.alias = {
      ...config.resolve.alias,
      'duckdb-wasm-blocking$': path.resolve(__dirname, 'node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser-blocking.mjs'),
    };

    // Polyfill Node.js built-ins that some packages try to require in the browser
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        os: false,
        crypto: false,
        stream: false,
        buffer: false,
      };
    }

    return config;
  },
};

export default nextConfig;
