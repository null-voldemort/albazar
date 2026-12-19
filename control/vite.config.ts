import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig, loadEnv} from 'vite';

const controlDir = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(controlDir, '..');

function requireHttpsOrigin(name: string, value: string): void {
  let parsed: URL;
  try { parsed = new URL(value); } catch {
    throw new Error(`${name} is required and must be a valid HTTPS origin for a production Control build.`);
  }
  if (
    parsed.protocol !== 'https:' || !parsed.hostname || parsed.origin !== value ||
    parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password
  ) {
    throw new Error(`${name} must be an HTTPS origin without a path, query, fragment, or credentials.`);
  }
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, controlDir, 'VITE_');
  const apiOrigin = (process.env.VITE_API_BASE_URL || env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const storefrontOrigin = (process.env.VITE_STOREFRONT_URL || env.VITE_STOREFRONT_URL || '').trim().replace(/\/+$/, '');

  if (mode === 'production') {
    requireHttpsOrigin('VITE_API_BASE_URL', apiOrigin);
    requireHttpsOrigin('VITE_STOREFRONT_URL', storefrontOrigin);
  }

  return {
    root: controlDir,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'write-control-origin-aware-htaccess',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          if (mode !== 'production') return;
          const templatePath = path.join(controlDir, 'htaccess.template');
          const outputPath = path.join(repositoryRoot, 'build', 'control', '.htaccess');
          const template = fs.readFileSync(templatePath, 'utf8');
          if (!template.includes('__CONTROL_API_ORIGIN__')) {
            throw new Error('Control .htaccess template is missing its API-origin placeholder.');
          }
          const generated = template.replaceAll('__CONTROL_API_ORIGIN__', apiOrigin);
          if (generated.includes('__CONTROL_API_ORIGIN__')) {
            throw new Error('Control .htaccess contains an unresolved API-origin placeholder.');
          }
          fs.writeFileSync(outputPath, generated, {encoding: 'utf8', mode: 0o644});
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(controlDir, 'src'),
      },
    },
    build: {
      outDir: path.resolve(repositoryRoot, 'build', 'control'),
      emptyOutDir: true,
      sourcemap: false,
    },
    server: {
      host: '127.0.0.1',
      port: 4174,
      strictPort: true,
    },
  };
});
