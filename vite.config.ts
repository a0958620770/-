import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {viteSingleFile} from 'vite-plugin-singlefile';

function standaloneExportPlugin(): Plugin {
  return {
    name: 'standalone-html-export',
    closeBundle() {
      const distIndex = path.resolve(__dirname, 'dist/index.html');
      if (!fs.existsSync(distIndex)) return;

      let html = fs
        .readFileSync(distIndex, 'utf-8')
        .replace('<script type="module" crossorigin>', '<script type="module">')
        .replace(
          /rel="stylesheet"\s*\n?\s*\/>/,
          'rel="stylesheet" media="print" onload="this.media=\'all\'" />',
        );

      const apkPath = path.resolve(__dirname, 'public/Siheyuan3D.apk');
      if (fs.existsSync(apkPath)) {
        const apkB64 = fs.readFileSync(apkPath).toString('base64');
        html = html.replace(
          '</body>',
          `<script id="embedded-siheyuan-apk" type="text/plain">${apkB64}</script></body>`,
        );
      }

      const standaloneDir = path.resolve(__dirname, 'standalone');
      fs.mkdirSync(standaloneDir, {recursive: true});
      fs.writeFileSync(path.join(standaloneDir, 'siheyuan-3d.html'), html, 'utf-8');
      fs.writeFileSync(path.resolve(__dirname, 'dist/siheyuan-standalone.html'), html, 'utf-8');
      fs.writeFileSync(path.resolve(__dirname, 'dist/Siheyuan3D.html'), html, 'utf-8');
    },
    configureServer(server) {
      const serveStandaloneHtml = (
        asAttachment: boolean,
        res: import('http').ServerResponse,
        next: () => void,
      ) => {
        const filePath = path.resolve(__dirname, 'standalone/siheyuan-3d.html');
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (asAttachment) {
          res.setHeader('Content-Disposition', 'attachment; filename="Siheyuan3D.html"');
        }
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(filePath).pipe(res);
      };
      server.middlewares.use('/Siheyuan3D.html', (_req, res, next) => {
        serveStandaloneHtml(true, res, next);
      });
      server.middlewares.use('/siheyuan-standalone.html', (_req, res, next) => {
        serveStandaloneHtml(false, res, next);
      });
      server.middlewares.use('/Siheyuan3D.apk', (_req, res, next) => {
        const apkPath = path.resolve(__dirname, 'public/Siheyuan3D.apk');
        if (!fs.existsSync(apkPath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="Siheyuan3D.apk"');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(apkPath).pipe(res);
      });
      server.middlewares.use('/Siheyuan3D.exe', (_req, res, next) => {
        const exePath = path.resolve(__dirname, 'public/Siheyuan3D.exe');
        if (!fs.existsSync(exePath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
        res.setHeader('Content-Disposition', 'attachment; filename="Siheyuan3D.exe"');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(exePath).pipe(res);
      });
      server.middlewares.use('/Siheyuan3D.py', (_req, res, next) => {
        const pyPath = path.resolve(__dirname, 'public/Siheyuan3D.py');
        if (!fs.existsSync(pyPath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="Siheyuan3D.py"');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(pyPath).pipe(res);
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), viteSingleFile(), standaloneExportPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
