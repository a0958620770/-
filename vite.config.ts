import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {fileURLToPath} from 'url';
import {defineConfig, type Plugin} from 'vite';
import {viteSingleFile} from 'vite-plugin-singlefile';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

const ZIP_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function zipCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = ZIP_CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildDeflatedZip(entries: Array<{name: string; data: Buffer}>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf-8');
    const rawBuf = entry.data;
    const compBuf = zlib.deflateRawSync(rawBuf, {level: 4});
    const useDeflate = compBuf.length < rawBuf.length;
    const payload = useDeflate ? compBuf : rawBuf;
    const method = useDeflate ? 8 : 0;
    const crc = zipCrc32(rawBuf);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, payload);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function standaloneExportPlugin(): Plugin {
  return {
    name: 'standalone-html-export',
    closeBundle() {
      const distDir = path.resolve(ROOT_DIR, 'dist');
      const distIndex = path.join(distDir, 'index.html');
      if (!fs.existsSync(distIndex)) return;

      let html = fs.readFileSync(distIndex, 'utf-8');

      // Only transform the small <head> section instead of running regexes across the entire 20+ MB bundle.
      const headEnd = html.indexOf('</head>');
      if (headEnd !== -1) {
        const cleanHead = html
          .slice(0, headEnd)
          .replace(/<!--DEV_FILE_REDIRECT_START-->[\s\S]*?<!--DEV_FILE_REDIRECT_END-->\s*/g, '')
          .replace(/<link[^>]+fonts\.(?:googleapis|gstatic)\.com[^>]*\/?>\s*/gi, '')
          .replace('<script type="module" crossorigin>', '<script type="module">');
        html = cleanHead + html.slice(headEnd);
      }
      // Also rewrite the opening module script tag if Vite emitted it immediately after </head>.
      const headEndAfter = html.indexOf('</head>');
      const searchStart = headEndAfter === -1 ? 0 : headEndAfter;
      const scriptTagPos = html.indexOf('<script type="module" crossorigin>', searchStart);
      if (scriptTagPos !== -1 && scriptTagPos - searchStart < 512) {
        html =
          html.slice(0, scriptTagPos) +
          '<script type="module">' +
          html.slice(scriptTagPos + '<script type="module" crossorigin>'.length);
      }

      // Inline any emitted hology-native-*.js pthread worker via linear indexOf search (zero regex backtracking).
      const distFiles = fs.readdirSync(distDir);
      for (const fileName of distFiles) {
        if (!/^hology-native-.*\.js$/.test(fileName)) continue;
        const idx = html.indexOf(fileName);
        if (idx === -1) continue;
        const winStart = html.lastIndexOf('new Worker(', idx);
        if (winStart === -1 || idx - winStart > 260) continue;
        const winEnd = html.indexOf('})', idx);
        if (winEnd === -1 || winEnd - idx > 220) continue;
        const closeParen = winEnd + 1;
        const snippet = html.slice(winStart, closeParen + 1);
        if (!snippet.includes('em-pthread')) continue;
        const workerB64 = fs.readFileSync(path.join(distDir, fileName)).toString('base64');
        const workerExpr = `new Worker(URL.createObjectURL(new Blob([Uint8Array.from(atob("${workerB64}"),function(c){return c.charCodeAt(0)})],{type:"text/javascript"})),{type:"module",name:"em-pthread"})`;
        html = html.slice(0, winStart) + workerExpr + html.slice(closeParen + 1);
      }

      const standaloneDir = path.resolve(ROOT_DIR, 'standalone');
      fs.mkdirSync(standaloneDir, {recursive: true});
      const standaloneHtmlPath = path.join(standaloneDir, 'siheyuan-3d.html');
      const htmlBuf = Buffer.from(html, 'utf-8');
      html = '';
      fs.writeFileSync(standaloneHtmlPath, htmlBuf);
      fs.copyFileSync(standaloneHtmlPath, path.join(distDir, 'siheyuan-standalone.html'));
      fs.copyFileSync(standaloneHtmlPath, path.join(distDir, 'Siheyuan3D.html'));

      const standaloneZipPath = path.join(standaloneDir, 'Siheyuan3D_HTML.zip');
      const zipBuf = buildDeflatedZip([
        {name: 'Siheyuan3D.html', data: htmlBuf},
      ]);
      fs.writeFileSync(standaloneZipPath, zipBuf);
      fs.copyFileSync(standaloneZipPath, path.join(distDir, 'Siheyuan3D_HTML.zip'));
    },
    configureServer(server) {
      const serveStandaloneHtml = (
        asAttachment: boolean,
        res: import('http').ServerResponse,
        next: () => void,
      ) => {
        const filePath = path.resolve(ROOT_DIR, 'standalone/siheyuan-3d.html');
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
      server.middlewares.use('/Siheyuan3D_HTML.zip', (_req, res, next) => {
        const zipPath = path.resolve(ROOT_DIR, 'standalone/Siheyuan3D_HTML.zip');
        if (!fs.existsSync(zipPath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="Siheyuan3D_HTML.zip"');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(zipPath).pipe(res);
      });
      server.middlewares.use('/Siheyuan3D.html', (_req, res, next) => {
        serveStandaloneHtml(true, res, next);
      });
      server.middlewares.use('/siheyuan-standalone.html', (_req, res, next) => {
        serveStandaloneHtml(false, res, next);
      });
      server.middlewares.use('/Siheyuan3D.apk', (_req, res, next) => {
        const apkPath = path.resolve(ROOT_DIR, 'public/Siheyuan3D.apk');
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
        const exePath = path.resolve(ROOT_DIR, 'public/Siheyuan3D.exe');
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
        const pyPath = path.resolve(ROOT_DIR, 'public/Siheyuan3D.py');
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
    build: {
      reportCompressedSize: false,
      chunkSizeWarningLimit: 30000,
    },
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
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
