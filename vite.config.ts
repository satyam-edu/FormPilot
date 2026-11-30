import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => mode === 'content' ? {
  publicDir: false,
  build: {
    emptyOutDir: false,
    rolldownOptions: {
      input: resolve(import.meta.dirname, 'src/scanner/entry.ts'),
      output: { entryFileNames: 'scanner.js', format: 'iife' },
    },
    // executeScript reads the final expression of the injected classic script.
  },
  plugins: [{
    name: 'formpilot-scan-result',
    generateBundle(_, bundle) {
      const scanner = bundle['scanner.js']
      if (scanner?.type !== 'chunk' || scanner.imports.length || scanner.dynamicImports.length || scanner.exports.length) {
        this.error('The content script must build as a standalone file.')
      }
      scanner.code += '\n(() => {\nconst result = globalThis.formPilotScanResult\n' +
        'delete globalThis.formPilotScanResult\nreturn result\n})()\n'
    },
  }],
} : {
  base: './',
  build: {
    rolldownOptions: {
      input: {
        options: resolve(import.meta.dirname, 'options.html'),
        popup: resolve(import.meta.dirname, 'popup.html'),
        background: resolve(import.meta.dirname, 'src/fill/background.ts'),
      },
      output: { entryFileNames: chunk => chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js' },
    },
  },
})
