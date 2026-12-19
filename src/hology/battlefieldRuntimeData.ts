export const BATTLEFIELD_SCENE_NAME = 'siheyuan-battlefield';

let cachedRuntimeDataUrl: string | null = null;

/**
 * Generates a self-contained data URI describing the Hology runtime bundle.
 * Keeps vite-plugin-singlefile standalone HTML/APK/EXE/PY exports 100% offline
 * with zero external `.json` network requests.
 */
export function getBattlefieldRuntimeDataUrl(): string {
  if (cachedRuntimeDataUrl) return cachedRuntimeDataUrl;
  const bundle = {
    asset: [],
    scene: [
      {
        id: BATTLEFIELD_SCENE_NAME,
        name: BATTLEFIELD_SCENE_NAME,
      },
    ],
    'scene-blob': [
      {
        id: BATTLEFIELD_SCENE_NAME,
        data: '[]',
      },
    ],
  };
  cachedRuntimeDataUrl =
    'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(bundle));
  return cachedRuntimeDataUrl;
}
