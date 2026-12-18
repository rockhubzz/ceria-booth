import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Relative base lets the static build work at the domain root or in a subfolder.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
});
