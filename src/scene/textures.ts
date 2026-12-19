import * as THREE from 'three';

export interface ProceduralTextureSet {
  greyBrickMap: THREE.CanvasTexture;
  courtyardTileMap: THREE.CanvasTexture;
  flagstoneMap: THREE.CanvasTexture;
  flagstoneBump: THREE.CanvasTexture;
  carvedStoneMap: THREE.CanvasTexture;
  roofTileMap: THREE.CanvasTexture;
  roofTileBump: THREE.CanvasTexture;
  woodRedMap: THREE.CanvasTexture;
  darkTimberMap: THREE.CanvasTexture;
  pineWoodMap: THREE.CanvasTexture;
  latticeWindowMap: THREE.CanvasTexture;
  latticeWindowEmissive: THREE.CanvasTexture;
  paintedBeamMap: THREE.CanvasTexture;
  plaqueMap: THREE.CanvasTexture;
  yingbiMedallionMap: THREE.CanvasTexture;
  hutongGroundMap: THREE.CanvasTexture;
  plowedSoilMap: THREE.CanvasTexture;
  fieldGrassMap: THREE.CanvasTexture;
  treeBarkMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  chessBoardMap: THREE.CanvasTexture;
  marketAwningMap: THREE.CanvasTexture;
  marketBannerMap: THREE.CanvasTexture;
  hammerSickleMap: THREE.CanvasTexture;
  communistFlagMap: THREE.CanvasTexture;
  kmtEmblemMap: THREE.CanvasTexture;
  kmtFlagMap: THREE.CanvasTexture;
  kmtPartyFlagMap: THREE.CanvasTexture;
  nraArmyFlagMap: THREE.CanvasTexture;
  fabricWeaveBump: THREE.CanvasTexture;
  fabricWeaveNormal: THREE.CanvasTexture;
  fabricRoughnessMap: THREE.CanvasTexture;
  softGlowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function configureTexture(
  tex: THREE.CanvasTexture,
  isColor: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const allTextures: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    allTextures.push(t);
    return t;
  };

  // 1. Qingzhuan (Beijing Grey Brick) Wall Texture (crisp kiln contrast baked into diffuse)
  const brickCanvas = document.createElement('canvas');
  brickCanvas.width = 512;
  brickCanvas.height = 512;
  const bCtx = brickCanvas.getContext('2d')!;

  // Recessed lime mortar bed (sunlit weathered lime grey)
  bCtx.fillStyle = '#5a606b';
  bCtx.fillRect(0, 0, 512, 512);

  const randBrick = seededRandom(101);
  const rows = 16;
  const cols = 8;
  const rowH = 512 / rows;
  const colW = 512 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const y = r * rowH;
      const tone = 136 + Math.floor((randBrick() - 0.5) * 28);
      const blueShift = 3 + Math.floor(randBrick() * 9);
      const warmTint = Math.floor((randBrick() - 0.5) * 8);

      const bGrad = bCtx.createLinearGradient(x, y + 2, x, y + rowH - 2);
      bGrad.addColorStop(0, `rgb(${tone + 14 + warmTint}, ${tone + 15}, ${tone + 16 + blueShift})`);
      bGrad.addColorStop(0.55, `rgb(${tone + warmTint}, ${tone}, ${tone + blueShift})`);
      bGrad.addColorStop(1, `rgb(${tone - 12 + warmTint}, ${tone - 11}, ${tone - 10 + blueShift})`);
      bCtx.fillStyle = bGrad;
      bCtx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);

      for (let p = 0; p < 7; p++) {
        const px = x + 4 + randBrick() * (colW - 9);
        const py = y + 4 + randBrick() * (rowH - 9);
        bCtx.fillStyle =
          randBrick() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(24,26,30,0.13)';
        bCtx.fillRect(px, py, 2 + randBrick() * 5, 1.5 + randBrick() * 2);
      }
    }
  }
  for (let s = 0; s < 24; s++) {
    const sx = randBrick() * 512;
    const sw = 3 + randBrick() * 11;
    bCtx.fillStyle = 'rgba(30, 34, 38, 0.065)';
    bCtx.fillRect(sx, 0, sw, 512);
  }

  const greyBrickMap = track(
    configureTexture(new THREE.CanvasTexture(brickCanvas), true, maxAnisotropy, 3, 2),
  );

  // 2. Courtyard Fangzhuan (Square Grey Floor Tiles)
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = 512;
  tileCanvas.height = 512;
  const tCtx = tileCanvas.getContext('2d')!;

  tCtx.fillStyle = '#484c4f';
  tCtx.fillRect(0, 0, 512, 512);

  const randTile = seededRandom(202);
  const gridN = 8;
  const cell = 512 / gridN;
  for (let r = 0; r < gridN; r++) {
    for (let c = 0; c < gridN; c++) {
      const x = c * cell;
      const y = r * cell;
      const base = 112 + Math.floor((randTile() - 0.5) * 24);
      const warm = Math.floor(randTile() * 8);

      const tileGrad = tCtx.createLinearGradient(x, y, x + cell, y + cell);
      tileGrad.addColorStop(0, `rgb(${base + 10 + warm}, ${base + 11}, ${base + 12})`);
      tileGrad.addColorStop(1, `rgb(${base - 8 + warm}, ${base - 6}, ${base - 4})`);
      tCtx.fillStyle = tileGrad;
      tCtx.fillRect(x + 2, y + 2, cell - 4, cell - 4);

      tCtx.strokeStyle = 'rgba(255,255,255,0.09)';
      tCtx.lineWidth = 1.5;
      tCtx.strokeRect(x + 3.5, y + 3.5, cell - 7, cell - 7);
      for (let p = 0; p < 10; p++) {
        tCtx.fillStyle = randTile() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(25,28,32,0.09)';
        tCtx.fillRect(
          x + 4 + randTile() * (cell - 8),
          y + 4 + randTile() * (cell - 8),
          2 + randTile() * 4,
          2 + randTile() * 3,
        );
      }

      if (randTile() > 0.62) {
        tCtx.fillStyle = 'rgba(66, 82, 56, 0.16)';
        tCtx.fillRect(x + 2, y + 2, cell - 4, 5);
        tCtx.fillRect(x + 2, y + 2, 5, cell - 4);
      }
    }
  }
  const courtyardTileMap = track(
    configureTexture(new THREE.CanvasTexture(tileCanvas), true, maxAnisotropy, 6, 6),
  );

  // 3. Flagstone Ceremonial Walkway (Yongdao) + Bump
  const flagCanvas = document.createElement('canvas');
  flagCanvas.width = 256;
  flagCanvas.height = 512;
  const fCtx = flagCanvas.getContext('2d')!;
  const flagBumpCanvas = document.createElement('canvas');
  flagBumpCanvas.width = 256;
  flagBumpCanvas.height = 512;
  const fbCtx = flagBumpCanvas.getContext('2d')!;

  fCtx.fillStyle = '#6c6e6b';
  fCtx.fillRect(0, 0, 256, 512);
  fbCtx.fillStyle = '#222222';
  fbCtx.fillRect(0, 0, 256, 512);
  const randFlag = seededRandom(303);
  for (let i = 0; i < 8; i++) {
    const y = i * 64;
    const v = 148 + Math.floor((randFlag() - 0.5) * 20);
    const fg = fCtx.createLinearGradient(0, y + 3, 256, y + 61);
    fg.addColorStop(0, `rgb(${v + 8}, ${v + 6}, ${v + 2})`);
    fg.addColorStop(1, `rgb(${v - 4}, ${v - 5}, ${v - 8})`);
    fCtx.fillStyle = fg;
    fCtx.fillRect(4, y + 3, 248, 58);
    fCtx.strokeStyle = 'rgba(55, 55, 52, 0.38)';
    fCtx.lineWidth = 3;
    fCtx.strokeRect(4, y + 3, 248, 58);
    for (let k = 0; k < 18; k++) {
      fCtx.fillStyle = randFlag() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(40,42,40,0.08)';
      fCtx.fillRect(8 + randFlag() * 236, y + 6 + randFlag() * 50, 3 + randFlag() * 6, 2);
    }
    const bv = 198 + Math.floor((randFlag() - 0.5) * 24);
    fbCtx.fillStyle = `rgb(${bv}, ${bv}, ${bv})`;
    fbCtx.fillRect(5, y + 4, 246, 56);
  }
  const flagstoneMap = track(
    configureTexture(new THREE.CanvasTexture(flagCanvas), true, maxAnisotropy, 1, 3),
  );
  const flagstoneBump = track(
    configureTexture(new THREE.CanvasTexture(flagBumpCanvas), false, maxAnisotropy, 1, 3),
  );

  // 3B. Carved Hanbaiyu Stone Plinth Texture
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = 256;
  stoneCanvas.height = 256;
  const stCtx = stoneCanvas.getContext('2d')!;
  stCtx.fillStyle = '#cfccc4';
  stCtx.fillRect(0, 0, 256, 256);
  const randStone = seededRandom(355);
  for (let i = 0; i < 420; i++) {
    const sx = randStone() * 256;
    const sy = randStone() * 256;
    const w = 2 + randStone() * 14;
    const h = 1.5 + randStone() * 5;
    stCtx.fillStyle = randStone() > 0.5 ? 'rgba(255,255,250,0.16)' : 'rgba(90,88,82,0.11)';
    stCtx.fillRect(sx, sy, w, h);
  }
  stCtx.strokeStyle = 'rgba(85, 82, 76, 0.28)';
  stCtx.lineWidth = 2;
  stCtx.strokeRect(1, 1, 254, 126);
  stCtx.strokeRect(1, 129, 254, 126);
  const carvedStoneMap = track(
    configureTexture(new THREE.CanvasTexture(stoneCanvas), true, maxAnisotropy, 2, 1),
  );

  // 4. Roof Tile (Tongwa / Banwa) Corrugated Grey Slate Texture + Lightweight 256px Bump
  const roofCanvas = document.createElement('canvas');
  roofCanvas.width = 512;
  roofCanvas.height = 512;
  const rCtx = roofCanvas.getContext('2d')!;

  const roofBumpCanvas = document.createElement('canvas');
  roofBumpCanvas.width = 256;
  roofBumpCanvas.height = 256;
  const rbCtx = roofBumpCanvas.getContext('2d')!;

  const randRoof = seededRandom(404);
  const fluteCount = 16;
  const fluteW = 512 / fluteCount;
  const bFluteW = 256 / fluteCount;
  for (let i = 0; i < fluteCount; i++) {
    const x = i * fluteW;
    const grad = rCtx.createLinearGradient(x, 0, x + fluteW, 0);
    grad.addColorStop(0, '#2e343c');
    grad.addColorStop(0.24, '#4e5762');
    grad.addColorStop(0.48, '#77828f');
    grad.addColorStop(0.56, '#656f7a');
    grad.addColorStop(0.78, '#48505a');
    grad.addColorStop(1, '#282d35');
    rCtx.fillStyle = grad;
    rCtx.fillRect(x, 0, fluteW, 512);

    const bx = i * bFluteW;
    const bGrad = rbCtx.createLinearGradient(bx, 0, bx + bFluteW, 0);
    bGrad.addColorStop(0, '#2c2c2c');
    bGrad.addColorStop(0.5, '#f2f2f2');
    bGrad.addColorStop(1, '#2c2c2c');
    rbCtx.fillStyle = bGrad;
    rbCtx.fillRect(bx, 0, bFluteW, 256);
  }
  const courseCount = 16;
  const courseH = 512 / courseCount;
  const bCourseH = 256 / courseCount;
  for (let j = 0; j < courseCount; j++) {
    const y = j * courseH;
    rCtx.fillStyle = 'rgba(16, 20, 24, 0.48)';
    rCtx.fillRect(0, y, 512, 3.5);
    rCtx.fillStyle = 'rgba(215, 225, 236, 0.16)';
    rCtx.fillRect(0, y + 3.5, 512, 2);
    rbCtx.fillStyle = '#141414';
    rbCtx.fillRect(0, j * bCourseH, 256, 2);
    if (randRoof() > 0.45) {
      rCtx.fillStyle = 'rgba(116, 130, 118, 0.09)';
      rCtx.fillRect(0, y + 4, 512, courseH - 6);
    }
  }
  const roofTileMap = track(
    configureTexture(new THREE.CanvasTexture(roofCanvas), true, maxAnisotropy, 3, 2),
  );
  const roofTileBump = track(
    configureTexture(new THREE.CanvasTexture(roofBumpCanvas), false, maxAnisotropy, 3, 2),
  );

  // 5. Vermilion Lacquered Wood Texture
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 256;
  woodCanvas.height = 256;
  const wCtx = woodCanvas.getContext('2d')!;

  const wGrad = wCtx.createLinearGradient(0, 0, 256, 0);
  wGrad.addColorStop(0, '#781c16');
  wGrad.addColorStop(0.5, '#92261d');
  wGrad.addColorStop(1, '#731914');
  wCtx.fillStyle = wGrad;
  wCtx.fillRect(0, 0, 256, 256);
  const randWood = seededRandom(505);
  for (let i = 0; i < 140; i++) {
    const x = randWood() * 256;
    const w = 1 + randWood() * 3.2;
    wCtx.fillStyle = randWood() > 0.48 ? 'rgba(166, 48, 34, 0.24)' : 'rgba(54, 11, 9, 0.28)';
    wCtx.fillRect(x, 0, w, 256);
  }
  const woodRedMap = track(
    configureTexture(new THREE.CanvasTexture(woodCanvas), true, maxAnisotropy, 1, 1),
  );

  // 5B. Dark Aged Timber & Raw Pine Timber Grain Textures
  const darkWoodCanvas = document.createElement('canvas');
  darkWoodCanvas.width = 256;
  darkWoodCanvas.height = 256;
  const dwCtx = darkWoodCanvas.getContext('2d')!;
  dwCtx.fillStyle = '#3c2119';
  dwCtx.fillRect(0, 0, 256, 256);
  const pineCanvas = document.createElement('canvas');
  pineCanvas.width = 256;
  pineCanvas.height = 256;
  const pnCtx = pineCanvas.getContext('2d')!;
  pnCtx.fillStyle = '#c89b62';
  pnCtx.fillRect(0, 0, 256, 256);
  const randTimber = seededRandom(555);
  for (let i = 0; i < 150; i++) {
    const x = randTimber() * 256;
    const w = 1 + randTimber() * 3.5;
    dwCtx.fillStyle = randTimber() > 0.5 ? 'rgba(86, 52, 38, 0.28)' : 'rgba(24, 12, 9, 0.34)';
    dwCtx.fillRect(x, 0, w, 256);
    pnCtx.fillStyle = randTimber() > 0.5 ? 'rgba(228, 190, 134, 0.28)' : 'rgba(148, 102, 54, 0.26)';
    pnCtx.fillRect(x, 0, w, 256);
  }
  const darkTimberMap = track(
    configureTexture(new THREE.CanvasTexture(darkWoodCanvas), true, maxAnisotropy, 1, 1),
  );
  const pineWoodMap = track(
    configureTexture(new THREE.CanvasTexture(pineCanvas), true, maxAnisotropy, 1, 1),
  );

  // 6. Traditional Lattice Window (Geshan / Linghua) Diffuse & Emissive Mask
  const winCanvas = document.createElement('canvas');
  winCanvas.width = 512;
  winCanvas.height = 512;
  const winCtx = winCanvas.getContext('2d')!;

  const winEmissiveCanvas = document.createElement('canvas');
  winEmissiveCanvas.width = 512;
  winEmissiveCanvas.height = 512;
  const weCtx = winEmissiveCanvas.getContext('2d')!;

  const paperGrad = winCtx.createRadialGradient(256, 256, 30, 256, 256, 320);
  paperGrad.addColorStop(0, '#f5eedc');
  paperGrad.addColorStop(1, '#dfd2b5');
  winCtx.fillStyle = paperGrad;
  winCtx.fillRect(0, 0, 512, 512);

  const glowGrad = weCtx.createRadialGradient(256, 260, 20, 256, 260, 300);
  glowGrad.addColorStop(0, '#ffd485');
  glowGrad.addColorStop(0.6, '#f4a242');
  glowGrad.addColorStop(1, '#b8621c');
  weCtx.fillStyle = glowGrad;
  weCtx.fillRect(0, 0, 512, 512);

  const drawMullions = (ctx: CanvasRenderingContext2D, color: string) => {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 24;
    ctx.strokeRect(12, 12, 488, 488);
    ctx.fillRect(12, 355, 488, 145);

    ctx.lineWidth = 9;
    const colsW = 4;
    const rowsH = 5;
    const innerW = 464;
    const innerH = 330;
    for (let i = 1; i < colsW; i++) {
      const x = 24 + (innerW / colsW) * i;
      ctx.beginPath();
      ctx.moveTo(x, 24);
      ctx.lineTo(x, 354);
      ctx.stroke();
    }
    for (let j = 1; j < rowsH; j++) {
      const y = 24 + (innerH / rowsH) * j;
      ctx.beginPath();
      ctx.moveTo(24, y);
      ctx.lineTo(488, y);
      ctx.stroke();
    }
    ctx.lineWidth = 6;
    ctx.strokeRect(72, 68, 368, 242);
    ctx.strokeRect(138, 114, 236, 150);
  };

  drawMullions(winCtx, '#521814');
  drawMullions(weCtx, '#000000');

  const latticeWindowMap = track(
    configureTexture(new THREE.CanvasTexture(winCanvas), true, maxAnisotropy, 1, 1),
  );
  const latticeWindowEmissive = track(
    configureTexture(new THREE.CanvasTexture(winEmissiveCanvas), true, maxAnisotropy, 1, 1),
  );

  // 7. Painted Efang Beam Frieze (蘇式彩畫)
  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = 512;
  beamCanvas.height = 128;
  const bmCtx = beamCanvas.getContext('2d')!;
  bmCtx.fillStyle = '#1b4f51';
  bmCtx.fillRect(0, 0, 512, 128);
  bmCtx.fillStyle = '#234378';
  bmCtx.fillRect(0, 14, 512, 32);
  bmCtx.fillRect(0, 82, 512, 32);
  bmCtx.strokeStyle = '#dfb254';
  bmCtx.lineWidth = 4;
  bmCtx.strokeRect(6, 10, 500, 108);
  for (let i = 0; i < 4; i++) {
    const cx = 64 + i * 128;
    bmCtx.fillStyle = '#e0b356';
    bmCtx.beginPath();
    bmCtx.arc(cx, 64, 16, 0, Math.PI * 2);
    bmCtx.fill();
    bmCtx.fillStyle = '#a32b22';
    bmCtx.beginPath();
    bmCtx.arc(cx, 64, 9, 0, Math.PI * 2);
    bmCtx.fill();
  }
  const paintedBeamMap = track(
    configureTexture(new THREE.CanvasTexture(beamCanvas), true, maxAnisotropy, 2, 1),
  );

  // 8. Carved Plaque (匾額: 敦睦堂)
  const plaqueCanvas = document.createElement('canvas');
  plaqueCanvas.width = 512;
  plaqueCanvas.height = 192;
  const pCtx = plaqueCanvas.getContext('2d')!;
  pCtx.fillStyle = '#162235';
  pCtx.fillRect(0, 0, 512, 192);
  pCtx.strokeStyle = '#dcb55a';
  pCtx.lineWidth = 14;
  pCtx.strokeRect(10, 10, 492, 172);
  pCtx.strokeStyle = '#9e7728';
  pCtx.lineWidth = 3;
  pCtx.strokeRect(24, 24, 464, 144);
  pCtx.fillStyle = '#f0cc6e';
  pCtx.font = 'bold 78px "Noto Serif TC", "STKaiti", serif';
  pCtx.textAlign = 'center';
  pCtx.textBaseline = 'middle';
  pCtx.fillText('敦 睦 堂', 256, 98);
  const plaqueMap = track(
    configureTexture(new THREE.CanvasTexture(plaqueCanvas), true, maxAnisotropy, 1, 1),
  );
  plaqueMap.wrapS = THREE.ClampToEdgeWrapping;
  plaqueMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Yingbi Spirit Wall Carved Medallion (影壁福字磚雕)
  const yingbiCanvas = document.createElement('canvas');
  yingbiCanvas.width = 512;
  yingbiCanvas.height = 384;
  const yCtx = yingbiCanvas.getContext('2d')!;
  yCtx.fillStyle = '#6f7378';
  yCtx.fillRect(0, 0, 512, 384);
  yCtx.strokeStyle = '#474b50';
  yCtx.lineWidth = 18;
  yCtx.strokeRect(22, 22, 468, 340);
  yCtx.strokeStyle = '#8e9298';
  yCtx.lineWidth = 6;
  yCtx.strokeRect(42, 42, 428, 300);
  yCtx.save();
  yCtx.translate(256, 192);
  yCtx.rotate(Math.PI / 4);
  yCtx.fillStyle = '#7e8287';
  yCtx.fillRect(-72, -72, 144, 144);
  yCtx.strokeStyle = '#4b4e53';
  yCtx.lineWidth = 8;
  yCtx.strokeRect(-72, -72, 144, 144);
  yCtx.restore();
  yCtx.fillStyle = '#474a4f';
  yCtx.font = 'bold 88px "Noto Serif TC", "STKaiti", serif';
  yCtx.textAlign = 'center';
  yCtx.textBaseline = 'middle';
  yCtx.fillText('福', 256, 196);
  const yingbiMedallionMap = track(
    configureTexture(new THREE.CanvasTexture(yingbiCanvas), true, maxAnisotropy, 1, 1),
  );
  yingbiMedallionMap.wrapS = THREE.ClampToEdgeWrapping;
  yingbiMedallionMap.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Outer Hutong Packed Earth & Cobble Paving
  const hutongCanvas = document.createElement('canvas');
  hutongCanvas.width = 512;
  hutongCanvas.height = 512;
  const hCtx = hutongCanvas.getContext('2d')!;

  hCtx.fillStyle = '#6a6a64';
  hCtx.fillRect(0, 0, 512, 512);
  const randHutong = seededRandom(808);
  for (let i = 0; i < 60; i++) {
    const x = randHutong() * 512;
    const y = randHutong() * 512;
    const r = 18 + randHutong() * 44;
    hCtx.fillStyle =
      randHutong() > 0.5 ? 'rgba(128, 124, 112, 0.14)' : 'rgba(72, 70, 64, 0.16)';
    hCtx.beginPath();
    hCtx.arc(x, y, r, 0, Math.PI * 2);
    hCtx.fill();
  }
  for (let i = 0; i < 820; i++) {
    const x = randHutong() * 512;
    const y = randHutong() * 512;
    const s = 2.5 + randHutong() * 9.5;
    const v = 86 + Math.floor(randHutong() * 46);
    hCtx.fillStyle = `rgba(${v + 5}, ${v + 2}, ${v - 2}, 0.42)`;
    hCtx.fillRect(x, y, s, s * 0.72);
  }
  const hutongGroundMap = track(
    configureTexture(new THREE.CanvasTexture(hutongCanvas), true, maxAnisotropy, 18, 18),
  );

  // 11. Tilled Farmland Soil Furrows (農田耕犁壟溝)
  const soilCanvas = document.createElement('canvas');
  soilCanvas.width = 512;
  soilCanvas.height = 512;
  const scCtx = soilCanvas.getContext('2d')!;

  const furrowCount = 12;
  const furrowH = 512 / furrowCount;
  for (let i = 0; i < furrowCount; i++) {
    const y = i * furrowH;
    const grad = scCtx.createLinearGradient(0, y, 0, y + furrowH);
    grad.addColorStop(0, '#302217');
    grad.addColorStop(0.35, '#594230');
    grad.addColorStop(0.55, '#6b503b');
    grad.addColorStop(1, '#2b1e15');
    scCtx.fillStyle = grad;
    scCtx.fillRect(0, y, 512, furrowH);
  }
  const randSoil = seededRandom(909);
  for (let i = 0; i < 850; i++) {
    const x = randSoil() * 512;
    const y = randSoil() * 512;
    const r = 1.5 + randSoil() * 4.5;
    scCtx.fillStyle = randSoil() > 0.5 ? 'rgba(122, 92, 66, 0.3)' : 'rgba(30, 21, 14, 0.34)';
    scCtx.fillRect(x, y, r, r * 0.7);
  }
  const plowedSoilMap = track(
    configureTexture(new THREE.CanvasTexture(soilCanvas), true, maxAnisotropy, 3, 3),
  );

  // 11B. Lush Organic Meadow Turf Grass Texture (田埂草地)
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 512;
  grassCanvas.height = 512;
  const grCtx = grassCanvas.getContext('2d')!;

  grCtx.fillStyle = '#58743d';
  grCtx.fillRect(0, 0, 512, 512);
  const randGrass = seededRandom(929);
  for (let i = 0; i < 65; i++) {
    const gx = randGrass() * 512;
    const gy = randGrass() * 512;
    const gr = 20 + randGrass() * 55;
    grCtx.fillStyle =
      randGrass() > 0.45 ? 'rgba(116, 146, 68, 0.18)' : 'rgba(66, 86, 42, 0.2)';
    grCtx.beginPath();
    grCtx.arc(gx, gy, gr, 0, Math.PI * 2);
    grCtx.fill();
  }
  for (let i = 0; i < 2400; i++) {
    const gx = randGrass() * 512;
    const gy = randGrass() * 512;
    const gw = 1.4 + randGrass() * 2.2;
    const gh = 5 + randGrass() * 9;
    const bright = randGrass();
    grCtx.fillStyle =
      bright > 0.72
        ? 'rgba(138, 168, 86, 0.42)'
        : bright > 0.35
          ? 'rgba(84, 114, 54, 0.42)'
          : 'rgba(54, 72, 36, 0.44)';
    grCtx.fillRect(gx, gy, gw, gh);
  }
  const fieldGrassMap = track(
    configureTexture(new THREE.CanvasTexture(grassCanvas), true, maxAnisotropy, 12, 12),
  );

  // 11C. Furrowed Tree Bark (樹幹縱紋)
  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = 256;
  barkCanvas.height = 256;
  const bkCtx = barkCanvas.getContext('2d')!;
  bkCtx.fillStyle = '#4b3a2e';
  bkCtx.fillRect(0, 0, 256, 256);
  const randBark = seededRandom(947);
  for (let i = 0; i < 220; i++) {
    const bx = randBark() * 256;
    const by = randBark() * 256;
    const bw = 2 + randBark() * 6;
    const bh = 18 + randBark() * 58;
    const ridge = randBark() > 0.45;
    bkCtx.fillStyle = ridge ? 'rgba(98, 78, 60, 0.42)' : 'rgba(34, 24, 18, 0.5)';
    bkCtx.fillRect(bx, by, bw, bh);
  }
  const treeBarkMap = track(
    configureTexture(new THREE.CanvasTexture(barkCanvas), true, maxAnisotropy, 1, 2),
  );

  // 12. Soft Radial Contact Shadow Texture
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const sGrad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(10, 12, 16, 0.55)');
  sGrad.addColorStop(0.55, 'rgba(10, 12, 16, 0.22)');
  sGrad.addColorStop(1, 'rgba(10, 12, 16, 0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = track(new THREE.CanvasTexture(shadowCanvas));
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;
  contactShadowMap.needsUpdate = true;

  // 13. Traditional 19x19 Go Chessboard (圍棋盤) Texture
  const chessCanvas = document.createElement('canvas');
  chessCanvas.width = 256;
  chessCanvas.height = 256;
  const cCtx = chessCanvas.getContext('2d')!;
  cCtx.fillStyle = '#dcb578';
  cCtx.fillRect(0, 0, 256, 256);
  cCtx.strokeStyle = '#3b2814';
  cCtx.lineWidth = 4;
  cCtx.strokeRect(10, 10, 236, 236);
  cCtx.lineWidth = 1.2;
  const pad = 22;
  const step = (256 - pad * 2) / 14;
  for (let i = 0; i < 15; i++) {
    const p = pad + i * step;
    cCtx.beginPath();
    cCtx.moveTo(pad, p);
    cCtx.lineTo(256 - pad, p);
    cCtx.stroke();
    cCtx.beginPath();
    cCtx.moveTo(p, pad);
    cCtx.lineTo(p, 256 - pad);
    cCtx.stroke();
  }
  cCtx.fillStyle = '#24180c';
  for (const sx of [3, 7, 11]) {
    for (const sy of [3, 7, 11]) {
      cCtx.beginPath();
      cCtx.arc(pad + sx * step, pad + sy * step, 2.8, 0, Math.PI * 2);
      cCtx.fill();
    }
  }
  const chessBoardMap = track(
    configureTexture(new THREE.CanvasTexture(chessCanvas), true, maxAnisotropy, 1, 1),
  );

  // 14. Striped Traditional Market Stall Awning (市集藍白布篷)
  const awnCanvas = document.createElement('canvas');
  awnCanvas.width = 256;
  awnCanvas.height = 256;
  const aCtx = awnCanvas.getContext('2d')!;
  const stripeW = 32;
  for (let i = 0; i < 8; i++) {
    aCtx.fillStyle = i % 2 === 0 ? '#e8dfd0' : '#2d4c6e';
    aCtx.fillRect(i * stripeW, 0, stripeW, 256);
  }
  aCtx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < 256; y += 8) {
    aCtx.fillRect(0, y, 256, 2);
  }
  const marketAwningMap = track(
    configureTexture(new THREE.CanvasTexture(awnCanvas), true, maxAnisotropy, 1, 1),
  );

  // 15. Traditional Tea & Market Cloth Pennant (酒茶招幌)
  const banCanvas = document.createElement('canvas');
  banCanvas.width = 128;
  banCanvas.height = 256;
  const bnCtx = banCanvas.getContext('2d')!;
  bnCtx.fillStyle = '#a82c22';
  bnCtx.fillRect(0, 0, 128, 256);
  bnCtx.strokeStyle = '#e8c468';
  bnCtx.lineWidth = 6;
  bnCtx.strokeRect(10, 10, 108, 236);
  bnCtx.fillStyle = '#f6e7c1';
  bnCtx.font = 'bold 54px serif';
  bnCtx.textAlign = 'center';
  bnCtx.textBaseline = 'middle';
  bnCtx.fillText('茶', 64, 78);
  bnCtx.fillText('肆', 64, 174);
  const marketBannerMap = track(
    configureTexture(new THREE.CanvasTexture(banCanvas), true, maxAnisotropy, 1, 1),
  );

  // 16. Soft Radial Glow Sprite (for Snowflakes & Fireworks)
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 64;
  const gCtx = glowCanvas.getContext('2d')!;
  const gGrad = gCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  gGrad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  gGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.82)');
  gGrad.addColorStop(0.7, 'rgba(255, 255, 255, 0.25)');
  gGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  gCtx.fillStyle = gGrad;
  gCtx.fillRect(0, 0, 64, 64);
  const softGlowMap = track(new THREE.CanvasTexture(glowCanvas));
  softGlowMap.colorSpace = THREE.SRGBColorSpace;
  softGlowMap.wrapS = THREE.ClampToEdgeWrapping;
  softGlowMap.wrapT = THREE.ClampToEdgeWrapping;
  softGlowMap.needsUpdate = true;

  // 17. Authentic Communist Emblem (Red Hammer & Sickle + Red Star + Wheat Wreath)
  const drawFivePointStar = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    innerR: number,
    color: string,
  ) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawClassicHammerSickle = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
    color: string,
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;

    ctx.beginPath();
    ctx.moveTo(-22, -78);
    ctx.bezierCurveTo(60, -90, 102, -16, 62, 48);
    ctx.bezierCurveTo(34, 88, -26, 86, -54, 52);
    ctx.lineTo(-36, 36);
    ctx.bezierCurveTo(-12, 62, 28, 60, 44, 30);
    ctx.bezierCurveTo(70, -14, 38, -60, -22, -66);
    ctx.closePath();
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(-44, 44);
    ctx.lineTo(-82, 82);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-84, 84, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(78, 80);
    ctx.lineTo(-46, -44);
    ctx.stroke();

    ctx.save();
    ctx.translate(-44, -42);
    ctx.rotate(-Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(-42, -17);
    ctx.lineTo(28, -17);
    ctx.lineTo(44, -4);
    ctx.lineTo(26, 15);
    ctx.lineTo(-42, 15);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  };

  const hsCanvas = document.createElement('canvas');
  hsCanvas.width = 512;
  hsCanvas.height = 512;
  const hsCtx = hsCanvas.getContext('2d')!;
  hsCtx.fillStyle = '#ba0e0e';
  hsCtx.fillRect(0, 0, 512, 512);

  const discGrad = hsCtx.createRadialGradient(256, 256, 30, 256, 256, 210);
  discGrad.addColorStop(0, '#ffe47a');
  discGrad.addColorStop(0.75, '#f2be35');
  discGrad.addColorStop(1, '#d19219');
  hsCtx.fillStyle = discGrad;
  hsCtx.beginPath();
  hsCtx.arc(256, 256, 204, 0, Math.PI * 2);
  hsCtx.fill();

  hsCtx.strokeStyle = '#c40f0f';
  hsCtx.lineWidth = 22;
  hsCtx.beginPath();
  hsCtx.arc(256, 256, 224, 0, Math.PI * 2);
  hsCtx.stroke();

  hsCtx.strokeStyle = '#c40f0f';
  hsCtx.lineWidth = 5;
  hsCtx.beginPath();
  hsCtx.arc(256, 256, 192, 0, Math.PI * 2);
  hsCtx.stroke();

  for (const side of [-1, 1]) {
    for (let k = 0; k < 7; k++) {
      const ang = Math.PI * 0.56 + side * (0.28 + k * 0.19);
      const gx = 256 + Math.cos(ang) * 165;
      const gy = 256 + Math.sin(ang) * 165;
      hsCtx.save();
      hsCtx.translate(gx, gy);
      hsCtx.rotate(ang + Math.PI / 2);
      hsCtx.fillStyle = k % 2 === 0 ? '#c40f0f' : '#9c0909';
      hsCtx.beginPath();
      hsCtx.ellipse(0, 0, 8, 17, 0, 0, Math.PI * 2);
      hsCtx.fill();
      hsCtx.restore();
    }
  }

  drawFivePointStar(hsCtx, 256, 76, 34, 14, '#d10c0c');
  drawClassicHammerSickle(hsCtx, 256, 266, 1.48, '#cc0a0a');

  const hammerSickleMap = track(
    configureTexture(new THREE.CanvasTexture(hsCanvas), true, maxAnisotropy, 1, 1),
  );

  // 18. Classic Revolutionary Crimson Red Flag Texture (紅旗＋金黃鐮刀槌子與紅星)
  const cfCanvas = document.createElement('canvas');
  cfCanvas.width = 512;
  cfCanvas.height = 320;
  const cfCtx = cfCanvas.getContext('2d')!;
  const flagGrad = cfCtx.createLinearGradient(0, 0, 512, 320);
  flagGrad.addColorStop(0, '#d61111');
  flagGrad.addColorStop(0.5, '#bd0c0c');
  flagGrad.addColorStop(1, '#990808');
  cfCtx.fillStyle = flagGrad;
  cfCtx.fillRect(0, 0, 512, 320);

  cfCtx.strokeStyle = '#f5c736';
  cfCtx.lineWidth = 8;
  cfCtx.strokeRect(8, 8, 496, 304);

  drawFivePointStar(cfCtx, 118, 62, 26, 11, '#ffd43b');
  drawClassicHammerSickle(cfCtx, 118, 162, 0.72, '#ffd43b');

  const drawWovenFlagFinish = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const scaleX = w / 512;
    const scaleY = h / 340;
    const rand = seededRandom(Math.round(w * 13 + h * 7));

    ctx.save();
    // 1. Subtle organic cotton/wool dye mottling so flat colors breathe like real cloth
    for (let i = 0; i < 28; i++) {
      const gx = rand() * w;
      const gy = rand() * h;
      const gr = (60 + rand() * 140) * scaleX;
      const bright = rand() > 0.45;
      const g = ctx.createRadialGradient(gx, gy, gr * 0.1, gx, gy, gr);
      g.addColorStop(0, bright ? 'rgba(255,248,236,0.032)' : 'rgba(18,12,10,0.038)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
    }

    // 2. Ultra-fine warp & weft woven bunting threads
    const step = Math.max(3, Math.round(4 * scaleX));
    ctx.lineWidth = Math.max(1, scaleX * 0.7);
    ctx.strokeStyle = 'rgba(255,255,255,0.026)';
    for (let x = 0; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.034)';
    for (let y = 0; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 3. Subtle woven double-stitched hem rows along top, bottom, and fly edge
    const hemInset = Math.max(4, Math.round(5 * scaleX));
    const hemInset2 = Math.max(8, Math.round(9 * scaleX));
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = Math.max(1, 1.2 * scaleX);
    ctx.setLineDash([4 * scaleX, 3 * scaleX]);
    ctx.beginPath();
    ctx.moveTo(hemInset, hemInset);
    ctx.lineTo(w - hemInset, hemInset);
    ctx.lineTo(w - hemInset, h - hemInset);
    ctx.lineTo(hemInset, h - hemInset);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,250,240,0.14)';
    ctx.beginPath();
    ctx.moveTo(hemInset2, hemInset2);
    ctx.lineTo(w - hemInset2, hemInset2);
    ctx.lineTo(w - hemInset2, h - hemInset2);
    ctx.lineTo(hemInset2, h - hemInset2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 4. Crisp subtle reinforced fabric crease along the fly end (wind wear)
    const flyGrad = ctx.createLinearGradient(w - 18 * scaleX, 0, w, 0);
    flyGrad.addColorStop(0, 'rgba(0,0,0,0)');
    flyGrad.addColorStop(1, 'rgba(0,0,0,0.09)');
    ctx.fillStyle = flyGrad;
    ctx.fillRect(w - 18 * scaleX, 0, 18 * scaleX, h);

    // 5. Authentic narrow reinforced canvas hoist heading tape (~1.4% width) + stitched seam
    const tapeW = Math.max(6, Math.round(7.5 * scaleX));
    const tapeGrad = ctx.createLinearGradient(0, 0, tapeW, 0);
    tapeGrad.addColorStop(0, '#ebe3cf');
    tapeGrad.addColorStop(0.65, '#f6f0e2');
    tapeGrad.addColorStop(1, '#cfc5ad');
    ctx.fillStyle = tapeGrad;
    ctx.fillRect(0, 0, tapeW, h);

    // Subtle hoist stitch line & tiny contact shadow onto main flag field
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(tapeW, 0, Math.max(1.5, 1.5 * scaleX), h);
    ctx.strokeStyle = 'rgba(120,105,82,0.45)';
    ctx.lineWidth = Math.max(0.8, 0.8 * scaleX);
    ctx.setLineDash([2.5 * scaleY, 2.5 * scaleY]);
    ctx.beginPath();
    ctx.moveTo(tapeW - 1.5 * scaleX, 0);
    ctx.lineTo(tapeW - 1.5 * scaleX, h);
    ctx.stroke();
    ctx.setLineDash([]);

    // 6. Antique brass hoist grommets (top & bottom eyelets)
    for (const gy of [h * 0.065, h * 0.935]) {
      const gx = tapeW * 0.5;
      const outerR = Math.max(2.4, 2.6 * scaleX);
      const innerR = outerR * 0.48;
      ctx.fillStyle = '#c89b44';
      ctx.beginPath();
      ctx.arc(gx, gy, outerR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6f511b';
      ctx.lineWidth = Math.max(0.6, 0.65 * scaleX);
      ctx.stroke();
      ctx.fillStyle = '#2c251c';
      ctx.beginPath();
      ctx.arc(gx, gy, innerR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  drawWovenFlagFinish(cfCtx, 512, 320);

  const communistFlagMap = track(
    configureTexture(new THREE.CanvasTexture(cfCanvas), true, maxAnisotropy, 1, 1),
  );

  // 19. Kuomintang Blue Sky with a White Sun Emblem (青天白日國徽)
  // Exact ROC National Emblem Law geometry: 12 sharp 30-deg rays (outerR = 2 * discR),
  // separating deep-blue ring width = (2 * discR) / 15 => ringOuterR = outerR * (17 / 30).
  const drawKmtSun = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
  ) => {
    const discR = outerR * 0.5;
    const ringOuterR = outerR * (17 / 30);
    // Exact 30-deg apex valley radius: discR / cos(15 deg) = outerR * 0.517638
    const innerR = outerR * 0.517638;

    ctx.save();
    // 12-pointed crisp white sun rays (every 30 deg, starting at top -PI/2)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 12;
      const r = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // Separating deep navy blue ring (width = 1/15 of sun diameter)
    ctx.fillStyle = '#000095';
    ctx.beginPath();
    ctx.arc(cx, cy, ringOuterR, 0, Math.PI * 2);
    ctx.fill();

    // Central pure white sun disc
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, discR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const kmtCanvas = document.createElement('canvas');
  kmtCanvas.width = 512;
  kmtCanvas.height = 512;
  const kCtx = kmtCanvas.getContext('2d')!;
  kCtx.fillStyle = '#000095';
  kCtx.fillRect(0, 0, 512, 512);
  // Subtle circular border ring
  kCtx.strokeStyle = '#ffffff';
  kCtx.lineWidth = 14;
  kCtx.beginPath();
  kCtx.arc(256, 256, 240, 0, Math.PI * 2);
  kCtx.stroke();
  drawKmtSun(kCtx, 256, 256, 206);

  const kmtEmblemMap = track(
    configureTexture(new THREE.CanvasTexture(kmtCanvas), true, maxAnisotropy, 1, 1),
  );

  // 20. Authentic ROC National Flag (青天白日滿地紅, ultra-sharp 1024x680 exact 3:2 proportion)
  const kfCanvas = document.createElement('canvas');
  kfCanvas.width = 1024;
  kfCanvas.height = 680;
  const kfCtx = kfCanvas.getContext('2d')!;
  const kfGrad = kfCtx.createLinearGradient(0, 0, 1024, 680);
  kfGrad.addColorStop(0, '#ee0808');
  kfGrad.addColorStop(0.58, '#d90404');
  kfGrad.addColorStop(1, '#bd0303');
  kfCtx.fillStyle = kfGrad;
  kfCtx.fillRect(0, 0, 1024, 680);

  // Upper-left 1/4 deep navy canton (青天)
  kfCtx.fillStyle = '#000095';
  kfCtx.fillRect(0, 0, 512, 340);
  drawKmtSun(kfCtx, 256, 170, 128);

  drawWovenFlagFinish(kfCtx, 1024, 680);

  const kmtFlagMap = track(
    configureTexture(new THREE.CanvasTexture(kfCanvas), true, maxAnisotropy, 1, 1),
  );

  // 20A. Authentic Kuomintang Party Flag (中國國民黨黨旗 / 青天白日旗, 1024x680 exact 3:2 ratio)
  const kpCanvas = document.createElement('canvas');
  kpCanvas.width = 1024;
  kpCanvas.height = 680;
  const kpCtx = kpCanvas.getContext('2d')!;
  const kpGrad = kpCtx.createLinearGradient(0, 0, 1024, 680);
  kpGrad.addColorStop(0, '#0000ab');
  kpGrad.addColorStop(0.55, '#000095');
  kpGrad.addColorStop(1, '#00007a');
  kpCtx.fillStyle = kpGrad;
  kpCtx.fillRect(0, 0, 1024, 680);
  // Exact 3:2 party flag proportion: centered 12-ray White Sun (radius = 3/8 of flag height = 255px)
  drawKmtSun(kpCtx, 512, 340, 250);
  drawWovenFlagFinish(kpCtx, 1024, 680);

  const kmtPartyFlagMap = track(
    configureTexture(new THREE.CanvasTexture(kpCanvas), true, maxAnisotropy, 1, 1),
  );

  // 20B. Authentic National Revolutionary Army / ROC Army Flag (國民革命軍軍旗 / 中華民國陸軍旗)
  // Ultra-sharp 1024x680 3:2 scarlet field with centered 1/4-area #000095 blue canton & White Sun
  const nraCanvas = document.createElement('canvas');
  nraCanvas.width = 1024;
  nraCanvas.height = 680;
  const nraCtx = nraCanvas.getContext('2d')!;
  const nraGrad = nraCtx.createLinearGradient(0, 0, 1024, 680);
  nraGrad.addColorStop(0, '#ee0808');
  nraGrad.addColorStop(0.55, '#d90404');
  nraGrad.addColorStop(1, '#bd0303');
  nraCtx.fillStyle = nraGrad;
  nraCtx.fillRect(0, 0, 1024, 680);

  // Centered 1/4-area 3:2 Deep Navy Blue Canton (width = 1/2 W = 512, height = 1/2 H = 340)
  const cantonW = 512;
  const cantonH = 340;
  const cantonX = Math.round((1024 - cantonW) / 2);
  const cantonY = Math.round((680 - cantonH) / 2);
  nraCtx.fillStyle = '#000095';
  nraCtx.fillRect(cantonX, cantonY, cantonW, cantonH);
  drawKmtSun(nraCtx, 512, 340, 128);

  drawWovenFlagFinish(nraCtx, 1024, 680);

  const nraArmyFlagMap = track(
    configureTexture(new THREE.CanvasTexture(nraCanvas), true, maxAnisotropy, 1, 1),
  );

  // 21. Seamless High-Definition Woven Wool-Bunting Height, Tangent Normal & Roughness Maps
  const weaveSize = 256;
  const weaveHeight = new Float32Array(weaveSize * weaveSize);
  const fwRand = seededRandom(7731);
  // Precompute subtle yarn fiber variation per thread so woven fabric looks organic, not synthetic grid
  const warpJitter = new Float32Array(32);
  const weftJitter = new Float32Array(32);
  for (let i = 0; i < 32; i++) {
    warpJitter[i] = (fwRand() - 0.5) * 0.14;
    weftJitter[i] = (fwRand() - 0.5) * 0.14;
  }
  const threadPeriod = 8; // 32 threads per 256px tile
  const invPeriod = (Math.PI * 2) / threadPeriod;

  const fwCanvas = document.createElement('canvas');
  fwCanvas.width = weaveSize;
  fwCanvas.height = weaveSize;
  const fwCtx = fwCanvas.getContext('2d')!;
  const fwImg = fwCtx.createImageData(weaveSize, weaveSize);

  const frCanvas = document.createElement('canvas');
  frCanvas.width = weaveSize;
  frCanvas.height = weaveSize;
  const frCtx = frCanvas.getContext('2d')!;
  const frImg = frCtx.createImageData(weaveSize, weaveSize);

  for (let y = 0; y < weaveSize; y++) {
    const ty = Math.floor(y / threadPeriod) & 31;
    const py = y * invPeriod;
    const weftArc = 0.5 + 0.5 * Math.sin(py);
    for (let x = 0; x < weaveSize; x++) {
      const tx = Math.floor(x / threadPeriod) & 31;
      const px = x * invPeriod;
      const warpArc = 0.5 + 0.5 * Math.sin(px);
      // Plain-weave over/under alternation with subtle twill diagonal lift
      const over = (tx + ty) % 2 === 0;
      const warpH = warpArc * (over ? 0.92 : 0.42) + warpJitter[tx] * 0.25;
      const weftH = weftArc * (over ? 0.42 : 0.92) + weftJitter[ty] * 0.25;
      const microFuzz = (fwRand() - 0.5) * 0.08;
      const h = Math.max(0, Math.min(1, Math.max(warpH, weftH) * 0.85 + 0.08 + microFuzz));
      weaveHeight[y * weaveSize + x] = h;

      const idx4 = (y * weaveSize + x) * 4;
      const lum = Math.round(h * 255);
      fwImg.data[idx4] = lum;
      fwImg.data[idx4 + 1] = lum;
      fwImg.data[idx4 + 2] = lum;
      fwImg.data[idx4 + 3] = 255;

      // Matte bunting roughness: crests slightly smoother (0.83), valleys rougher/fuzzier (0.97)
      const rVal = Math.round((0.97 - h * 0.14) * 255);
      frImg.data[idx4] = rVal;
      frImg.data[idx4 + 1] = rVal;
      frImg.data[idx4 + 2] = rVal;
      frImg.data[idx4 + 3] = 255;
    }
  }
  fwCtx.putImageData(fwImg, 0, 0);
  frCtx.putImageData(frImg, 0, 0);

  // Derive seamless tangent-space normal map from weave heightfield
  const fnCanvas = document.createElement('canvas');
  fnCanvas.width = weaveSize;
  fnCanvas.height = weaveSize;
  const fnCtx = fnCanvas.getContext('2d')!;
  const fnImg = fnCtx.createImageData(weaveSize, weaveSize);
  const nStrength = 2.6;
  for (let y = 0; y < weaveSize; y++) {
    const yU = (y - 1 + weaveSize) & (weaveSize - 1);
    const yD = (y + 1) & (weaveSize - 1);
    for (let x = 0; x < weaveSize; x++) {
      const xL = (x - 1 + weaveSize) & (weaveSize - 1);
      const xR = (x + 1) & (weaveSize - 1);
      const dx = (weaveHeight[y * weaveSize + xL] - weaveHeight[y * weaveSize + xR]) * nStrength;
      const dy = (weaveHeight[yU * weaveSize + x] - weaveHeight[yD * weaveSize + x]) * nStrength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx4 = (y * weaveSize + x) * 4;
      fnImg.data[idx4] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      fnImg.data[idx4 + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      fnImg.data[idx4 + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      fnImg.data[idx4 + 3] = 255;
    }
  }
  fnCtx.putImageData(fnImg, 0, 0);

  const fabricWeaveBump = track(
    configureTexture(new THREE.CanvasTexture(fwCanvas), false, maxAnisotropy, 9, 6),
  );
  const fabricWeaveNormal = track(
    configureTexture(new THREE.CanvasTexture(fnCanvas), false, maxAnisotropy, 9, 6),
  );
  const fabricRoughnessMap = track(
    configureTexture(new THREE.CanvasTexture(frCanvas), false, maxAnisotropy, 9, 6),
  );

  return {
    greyBrickMap,
    courtyardTileMap,
    flagstoneMap,
    flagstoneBump,
    carvedStoneMap,
    roofTileMap,
    roofTileBump,
    woodRedMap,
    darkTimberMap,
    pineWoodMap,
    latticeWindowMap,
    latticeWindowEmissive,
    paintedBeamMap,
    plaqueMap,
    yingbiMedallionMap,
    hutongGroundMap,
    plowedSoilMap,
    fieldGrassMap,
    treeBarkMap,
    contactShadowMap,
    chessBoardMap,
    marketAwningMap,
    marketBannerMap,
    hammerSickleMap,
    communistFlagMap,
    kmtEmblemMap,
    kmtFlagMap,
    kmtPartyFlagMap,
    nraArmyFlagMap,
    fabricWeaveBump,
    fabricWeaveNormal,
    fabricRoughnessMap,
    softGlowMap,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
    },
  };
}
