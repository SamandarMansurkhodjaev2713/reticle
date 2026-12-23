import { defineConfig, type Plugin } from 'vite';
import { en } from './src/content/en';
import { ru } from './src/content/ru';
import { type Page, render } from './src/pages/render';

const PAGES: Record<string, Page> = {
  index: 'home',
  document: 'document',
  kit: 'kit',
  404: 'lost',
};

/** Both languages are written into the HTML at build time, so the text is there before any script. */
const pages = (): Plugin => ({
  name: 'reticle-pages',
  transformIndexHtml: {
    order: 'pre',
    handler(html, { path }) {
      const page = PAGES[path.split('/').pop()?.replace('.html', '') || 'index'];
      return page ? render(html, path.includes('/ru/') ? ru : en, page) : html;
    },
  },
});

export default defineConfig({
  base: './',
  plugins: [pages()],
  server: { port: 5109, strictPort: true },
  preview: { port: 5209, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: Object.fromEntries(
        Object.keys(PAGES).flatMap((name) => [
          [name, `${name}.html`],
          [`ru-${name}`, `ru/${name}.html`],
        ]),
      ),
    },
  },
});
