import { buildZipBlob } from './zipBuilder';

const LAUNCHER_CS =
  '\uFEFF' +
  `using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

namespace SiheyuanLauncher
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string htmlPath = Path.Combine(baseDir, "siheyuan-3d.html");

            if (!File.Exists(htmlPath))
            {
                using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("siheyuan-3d.html"))
                {
                    if (resStream != null)
                    {
                        string tempDir = Path.Combine(Path.GetTempPath(), "Siheyuan3D");
                        if (!Directory.Exists(tempDir))
                        {
                            Directory.CreateDirectory(tempDir);
                        }
                        htmlPath = Path.Combine(tempDir, "siheyuan-3d.html");
                        bool needsWrite = !File.Exists(htmlPath) || new FileInfo(htmlPath).Length != resStream.Length;
                        if (needsWrite)
                        {
                            using (FileStream fs = new FileStream(htmlPath, FileMode.Create, FileAccess.Write))
                            {
                                resStream.CopyTo(fs);
                            }
                        }
                    }
                }
            }

            if (!File.Exists(htmlPath))
            {
                MessageBox.Show(
                    "找不到 siheyuan-3d.html，請重新執行 build_exe.bat 或將 HTML 放在同一資料夾。",
                    "京華四合院 3D",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                return;
            }

            string fileUri = new Uri(htmlPath).AbsoluteUri;
            string appArgs = "--app=" + '"' + fileUri + '"' + " --window-size=1440,900";

            string[] browserCandidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google", "Chrome", "Application", "chrome.exe")
            };

            foreach (string exe in browserCandidates)
            {
                if (File.Exists(exe))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = exe,
                        Arguments = appArgs,
                        UseShellExecute = false
                    });
                    return;
                }
            }

            Process.Start(new ProcessStartInfo
            {
                FileName = fileUri,
                UseShellExecute = true
            });
        }
    }
}
`;

const BUILD_EXE_BAT = [
  '@echo off',
  'setlocal',
  'cd /d "%~dp0"',
  'set "CSC=%WINDIR%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe"',
  'if not exist "%CSC%" set "CSC=%WINDIR%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"',
  'if not exist "%CSC%" (',
  '  echo [ERROR] .NET Framework csc.exe not found on this PC.',
  '  echo Please see README.txt for Electron EXE packaging steps.',
  '  pause',
  '  exit /b 1',
  ')',
  'echo Building Siheyuan3D.exe ...',
  '"%CSC%" /nologo /target:winexe /out:"Siheyuan3D.exe" /r:System.Windows.Forms.dll /resource:siheyuan-3d.html,siheyuan-3d.html launcher.cs',
  'if errorlevel 1 (',
  '  echo Build failed.',
  '  pause',
  '  exit /b 1',
  ')',
  'echo Done! Created standalone Siheyuan3D.exe',
  'start "" "Siheyuan3D.exe"',
].join('\r\n');

const ELECTRON_MAIN_CJS = `const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    title: '京華四合院 · 3D 建築景觀模型',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const localHtml = path.join(__dirname, 'siheyuan-3d.html');
  const parentHtml = path.join(__dirname, '..', 'siheyuan-3d.html');
  win.loadFile(fs.existsSync(localHtml) ? localHtml : parentHtml);
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`;

const ELECTRON_PACKAGE_JSON = JSON.stringify(
  {
    name: 'siheyuan-3d-desktop',
    version: '1.0.0',
    description: '京華四合院 · 3D 建築景觀模型桌面版',
    main: 'main.cjs',
    scripts: {
      start: 'electron .',
      'prebuild:exe':
        'node -e "const fs=require(\'fs\');if(!fs.existsSync(\'siheyuan-3d.html\')&&fs.existsSync(\'../siheyuan-3d.html\'))fs.copyFileSync(\'../siheyuan-3d.html\',\'siheyuan-3d.html\')"',
      'build:exe': 'electron-builder --win portable',
    },
    build: {
      appId: 'com.siheyuan.3d',
      productName: 'Siheyuan3D',
      files: ['main.cjs', 'siheyuan-3d.html'],
      win: {
        target: ['portable'],
      },
    },
    devDependencies: {
      electron: '^33.0.0',
      'electron-builder': '^25.1.8',
    },
  },
  null,
  2,
);

const README_TXT =
  '\uFEFF' +
  [
    '京華四合院 3D — Windows EXE 打包說明',
    '==========================================',
    '',
    '※ 由於網頁環境無法直接在瀏覽器內編譯 100MB+ 的 Windows 執行檔，',
    '   本套件提供兩種在 Windows 本機產生 .exe 的方式：',
    '',
    '【方式一：免安裝任何環境，一秒生成輕量 EXE（推薦）】',
    '1. 先將整個壓縮檔解壓縮到電腦資料夾（勿直接在壓縮檔內執行）。',
    '2. 雙擊「build_exe.bat」。',
    '3. 腳本會自動呼叫 Windows 內建工具編譯出「Siheyuan3D.exe」。',
    '4. 之後雙擊「Siheyuan3D.exe」即可在獨立桌面視窗開啟 3D 四合院',
    '   （請將 Siheyuan3D.exe 與 siheyuan-3d.html 放在同一資料夾）。',
    '',
    '【方式二：打包完全獨立的單檔免瀏覽器 Portable EXE（需安裝 Node.js）】',
    '1. 進入「electron」資料夾。',
    '2. 在該資料夾開啟終端機執行：',
    '      npm install',
    '      npm run build:exe',
    '3. 完成後會在 electron\\dist\\ 內產生完全獨立的單檔「Siheyuan3D.exe」。',
  ].join('\r\n');

export function buildWindowsExeKitZip(standaloneHtmlBytes: Uint8Array): Blob {
  return buildZipBlob([
    { name: 'siheyuan-3d.html', data: standaloneHtmlBytes },
    { name: 'build_exe.bat', data: BUILD_EXE_BAT },
    { name: 'launcher.cs', data: LAUNCHER_CS.replace(/\n/g, '\r\n') },
    { name: 'README.txt', data: README_TXT },
    { name: 'electron/main.cjs', data: ELECTRON_MAIN_CJS },
    { name: 'electron/package.json', data: ELECTRON_PACKAGE_JSON },
  ]);
}
