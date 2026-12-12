import { resolve } from 'node:path';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { build, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const rootDir = __dirname;
const outDir = resolve(rootDir, 'dist');

function copyStaticExtensionAssets(): void {
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }

  const manifestSrc = resolve(rootDir, 'manifest.json');
  if (existsSync(manifestSrc)) {
    copyFileSync(manifestSrc, resolve(outDir, 'manifest.json'));
  }

  const iconsSrcDir = resolve(rootDir, 'icons');
  const iconsDestDir = resolve(outDir, 'icons');
  if (existsSync(iconsSrcDir)) {
    if (!existsSync(iconsDestDir)) {
      mkdirSync(iconsDestDir, { recursive: true });
    }
    for (const file of readdirSync(iconsSrcDir)) {
      if (file.endsWith('.png') || file.endsWith('.svg')) {
        copyFileSync(resolve(iconsSrcDir, file), resolve(iconsDestDir, file));
      }
    }
  }
}

function nexoraMv3Plugin(): Plugin {
  return {
    name: 'nexora-mv3-bundle',
    apply: 'build',
    async closeBundle() {
      const sharedAlias = {
        '@': resolve(rootDir, 'src')
      };

      const sharedDefine = {
        'process.env.NODE_ENV': JSON.stringify('production')
      };

      // Build background service worker as a single self-contained ES module bundle.
      await build({
        configFile: false,
        publicDir: false,
        resolve: { alias: sharedAlias },
        define: sharedDefine,
        logLevel: 'warn',
        build: {
          outDir,
          emptyOutDir: false,
          sourcemap: false,
          target: 'es2022',
          lib: {
            entry: resolve(rootDir, 'src/background/service-worker.ts'),
            name: 'NexoraServiceWorker',
            formats: ['es'],
            fileName: () => 'service-worker.js'
          },
          rollupOptions: {
            output: {
              inlineDynamicImports: true
            }
          }
        }
      });

      // Build content script as a self-contained classic IIFE so chrome.scripting and content_scripts
      // execute reliably on any webpage without module import errors.
      await build({
        configFile: false,
        publicDir: false,
        resolve: { alias: sharedAlias },
        define: sharedDefine,
        logLevel: 'warn',
        build: {
          outDir,
          emptyOutDir: false,
          sourcemap: false,
          target: 'es2022',
          lib: {
            entry: resolve(rootDir, 'src/content/index.ts'),
            name: 'NexoraContentScript',
            formats: ['iife'],
            fileName: () => 'content-script.js'
          },
          rollupOptions: {
            output: {
              inlineDynamicImports: true
            }
          }
        }
      });

      copyStaticExtensionAssets();
    }
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  resolve: {
    alias: {
      '@': resolve(rootDir, 'src')
    }
  },
  esbuild: {
    jsx: 'automatic'
  },
  plugins: [nexoraMv3Plugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        popup: resolve(rootDir, 'popup.html'),
        sidepanel: resolve(rootDir, 'sidepanel.html'),
        options: resolve(rootDir, 'options.html'),
        viewer: resolve(rootDir, 'viewer.html')
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]'
      }
    }
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}']
  }
});
