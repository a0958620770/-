import { buildZipBlob } from './zipBuilder';

const CAPACITOR_CONFIG_JSON = JSON.stringify(
  {
    appId: 'com.siheyuan.threed',
    appName: '京華四合院 3D',
    webDir: 'www',
    android: {
      allowMixedContent: true,
      backgroundColor: '#13161f',
    },
  },
  null,
  2,
);

const APK_PACKAGE_JSON = JSON.stringify(
  {
    name: 'siheyuan-3d-android',
    version: '1.0.0',
    description: '京華四合院 3D Android APK 打包專案',
    scripts: {
      'cap:init': 'npx cap add android',
      'cap:sync': 'npx cap sync android',
      'build:apk': 'npx cap sync android && cd android && gradlew assembleDebug',
    },
    dependencies: {
      '@capacitor/android': '^6.1.2',
      '@capacitor/core': '^6.1.2',
    },
    devDependencies: {
      '@capacitor/cli': '^6.1.2',
    },
  },
  null,
  2,
);

const BUILD_APK_BAT = [
  '@echo off',
  'setlocal',
  'cd /d "%~dp0"',
  'where node >nul 2>nul',
  'if errorlevel 1 (',
  '  echo [ERROR] Node.js not found. Please install Node.js 18+ first.',
  '  pause',
  '  exit /b 1',
  ')',
  'if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\\Android\\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\\Android\\Sdk"',
  'if not defined ANDROID_HOME if exist "%USERPROFILE%\\AppData\\Local\\Android\\Sdk" set "ANDROID_HOME=%USERPROFILE%\\AppData\\Local\\Android\\Sdk"',
  'if not exist "node_modules" (',
  '  echo Installing Capacitor packages ...',
  '  call npm install',
  '  if errorlevel 1 ( pause & exit /b 1 )',
  ')',
  'if not exist "android" (',
  '  echo Creating Android Gradle project ...',
  '  call npx cap add android',
  '  if errorlevel 1 ( pause & exit /b 1 )',
  ')',
  'echo Syncing 3D WebGL bundle to Android assets ...',
  'call npx cap sync android',
  'if errorlevel 1 ( pause & exit /b 1 )',
  'echo Building Debug APK ...',
  'pushd android',
  'call gradlew.bat assembleDebug',
  'set "BUILD_ERR=%ERRORLEVEL%"',
  'popd',
  'if not "%BUILD_ERR%"=="0" (',
  '  echo APK build failed. Make sure Android SDK and JDK 17+ are installed.',
  '  pause',
  '  exit /b 1',
  ')',
  'if exist "android\\app\\build\\outputs\\apk\\debug\\app-debug.apk" (',
  '  copy /y "android\\app\\build\\outputs\\apk\\debug\\app-debug.apk" "Siheyuan3D.apk" >nul',
  '  echo Done! Created Siheyuan3D.apk',
  ') else (',
  '  echo Done! Check android\\app\\build\\outputs\\apk\\debug\\app-debug.apk',
  ')',
  'pause',
].join('\r\n');

const BUILD_APK_SH = `#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -d "node_modules" ]; then
  npm install
fi
if [ ! -d "android" ]; then
  npx cap add android
fi
npx cap sync android
cd android
./gradlew assembleDebug
cd ..
cp android/app/build/outputs/apk/debug/app-debug.apk ./Siheyuan3D.apk
echo "Done! Created ./Siheyuan3D.apk"
`;

const README_APK_TXT =
  '\uFEFF' +
  [
    '京華四合院 3D — Android APK 打包說明',
    '==========================================',
    '',
    '※ 本套件已內建離線單檔 3D 網頁（www/index.html）與 Capacitor Android 設定，',
    '   支援手機單指旋轉、雙指縮放平移與完整觸控面板。',
    '',
    '【事前準備】',
    '1. 安裝 Node.js (建議 18+)。',
    '2. 安裝 Android Studio（內含 JDK 17+ 與 Android SDK）。',
    '',
    '【方式一：一鍵指令自動產生 Siheyuan3D.apk（推薦）】',
    '1. 先將整個壓縮檔解壓縮到電腦資料夾（路徑建議全英文）。',
    '2. Windows 雙擊執行「build_apk.bat」（macOS/Linux 執行「bash build_apk.sh」）。',
    '3. 等待編譯完成，即會在同一資料夾產生「Siheyuan3D.apk」，',
    '   傳到 Android 手機安裝即可！',
    '',
    '【方式二：使用 Android Studio 匯出簽章正式版 APK】',
    '1. 在此資料夾開啟終端機執行：',
    '      npm install',
    '      npx cap add android',
    '      npx cap sync android',
    '      npx cap open android',
    '2. 在 Android Studio 點選上方選單：Build -> Build Bundle(s) / APK(s) -> Build APK(s)。',
  ].join('\r\n');

export function buildAndroidApkKitZip(standaloneHtmlBytes: Uint8Array): Blob {
  return buildZipBlob([
    { name: 'www/index.html', data: standaloneHtmlBytes },
    { name: 'capacitor.config.json', data: CAPACITOR_CONFIG_JSON },
    { name: 'package.json', data: APK_PACKAGE_JSON },
    { name: 'build_apk.bat', data: BUILD_APK_BAT },
    { name: 'build_apk.sh', data: BUILD_APK_SH },
    { name: 'README_APK.txt', data: README_APK_TXT },
  ]);
}
