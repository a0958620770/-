import * as THREE from 'three';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';
import { createHoistedFlagGeometry, type HoistedFlagCloth } from './flagAnimation';
import { ChiangShoeId, SHOE_BY_ID } from './shoeShopCatalog';

export type ChiangWeaponType =
  | 'c96'
  | 'deagle'
  | 'benelli_m4'
  | 'ak47'
  | 'soviet_ak47'
  | 'sten'
  | 'glock18'
  | 'ppsh'
  | 'mp40'
  | 'type73'
  | 'huochong';

// Shared procedural real-world Glock 18C Gen-3 molded polymer frame & beveled Tenifer slide builders
let _cachedGlockEngravingTex: THREE.CanvasTexture | null = null;
function getGlockSlideEngravingTex(): THREE.CanvasTexture {
  if (_cachedGlockEngravingTex) return _cachedGlockEngravingTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Laser-engraved Glock Perfection logo & Austrian proof stamps in crisp silver-white
    ctx.strokeStyle = 'rgba(232, 238, 248, 0.9)';
    ctx.fillStyle = 'rgba(238, 244, 252, 0.92)';
    ctx.lineWidth = 3.2;
    // Iconic squared "G" Glock logo box on left
    ctx.strokeRect(24, 22, 42, 46);
    ctx.fillRect(46, 44, 20, 4);
    ctx.fillRect(62, 44, 4, 24);
    ctx.font = 'bold 26px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('18C', 80, 55);
    ctx.font = 'bold 17px Arial, sans-serif';
    ctx.fillText('AUSTRIA', 166, 44);
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText('9×19', 166, 66);
    // Austrian Vienna proof marks near forward serration zone
    ctx.font = '13px monospace';
    ctx.fillStyle = 'rgba(218, 226, 238, 0.72)';
    ctx.fillText('NPv  AT', 292, 54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _cachedGlockEngravingTex = tex;
  return tex;
}

/**
 * Builds a single continuous molded Gen-3 Glock polymer lower frame + 22° angled grip
 * + subtle front-strap finger contours + curved palm-swell backstrap + undercut hollow
 * squared trigger guard using THREE.ExtrudeGeometry (centered on X = 0, facing +Z when
 * flipZ = 1 or -Z when flipZ = -1).
 */
function createRealGlockFrameGeo(
  scale: number,
  facingSign: 1 | -1,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.BufferGeometry {
  const s = scale;
  // 2D side profile in (z2d, y2d) where +z2d points toward muzzle!
  const shape = new THREE.Shape();
  // Start at top-rear flush with slide backplate
  shape.moveTo(-0.043 * s, 0.025 * s);
  // Top rail line running forward to muzzle dust cover tip
  shape.lineTo(0.168 * s, 0.025 * s);
  // Slight authentic Glock front dust-cover chamfer
  shape.lineTo(0.168 * s, 0.009 * s);
  shape.lineTo(0.162 * s, 0.005 * s);
  // Underside of accessory rail back to front of trigger guard
  shape.lineTo(0.088 * s, 0.005 * s);
  // Squared hooked Gen-3 trigger guard front face
  shape.lineTo(0.088 * s, -0.028 * s);
  shape.lineTo(0.083 * s, -0.032 * s);
  // Bottom bar of trigger guard back to undercut recess
  shape.lineTo(0.022 * s, -0.032 * s);
  // Undercut transition into 22° front-strap with subtle Gen-3 finger contours
  shape.lineTo(0.015 * s, -0.041 * s);
  shape.quadraticCurveTo(0.02 * s, -0.052 * s, 0.008 * s, -0.062 * s);
  shape.quadraticCurveTo(0.012 * s, -0.074 * s, -0.002 * s, -0.086 * s);
  shape.quadraticCurveTo(0.001 * s, -0.098 * s, -0.012 * s, -0.109 * s);
  // Bottom magwell lip (22° angle matching flush magazine floorplate)
  shape.lineTo(-0.062 * s, -0.123 * s);
  // Smooth ergonomic curved Glock backstrap rising flush to the slide rear
  shape.quadraticCurveTo(-0.045 * s, -0.072 * s, -0.036 * s, -0.014 * s);
  shape.quadraticCurveTo(-0.036 * s, 0.008 * s, -0.044 * s, 0.019 * s);
  shape.closePath();

  // Authentic hollow trigger guard cutout hole inside the continuous molded polymer frame!
  const tgHole = new THREE.Path();
  tgHole.moveTo(0.079 * s, 0.003 * s);
  tgHole.lineTo(0.079 * s, -0.024 * s);
  tgHole.lineTo(0.028 * s, -0.024 * s);
  tgHole.quadraticCurveTo(0.02 * s, -0.015 * s, 0.023 * s, 0.003 * s);
  tgHole.closePath();
  shape.holes.push(tgHole);

  const depth = 0.0265 * s;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0022 * s,
    bevelSize: 0.0018 * s,
    bevelSegments: 2,
    curveSegments: 8,
  });
  // ExtrudeGeometry builds in XY with extrusion along +Z -> center thickness on Z=0, then map 2D X->world Z!
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(facingSign > 0 ? -Math.PI / 2 : Math.PI / 2);
  return trackGeo(geo);
}

/**
 * Builds an authentic chamfered-shoulder Austrian Glock slide section along Z
 * (cross-section in XY: flat vertical sides, crisp 45° upper shoulders, flat top deck).
 */
function createRealGlockSlideSectionGeo(
  width: number,
  height: number,
  length: number,
  bevel: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh - bevel);
  shape.lineTo(hw - bevel, hh);
  shape.lineTo(-hw + bevel, hh);
  shape.lineTo(-hw, hh - bevel);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.0009,
    bevelSize: 0.0007,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  return trackGeo(geo);
}

/**
 * Populates a museum-grade, true-to-life South Korean Daewoo K2 5.56x45mm rifle assembly
 * matching the authentic K2 silhouette: solid swept polymer folding stock, charcoal-grey
 * contoured receiver with tall rounded rear sight dome & drum dial, reciprocating right-side
 * charging handle, curved fluted STANAG mag, 5-ribbed semi-gloss black polymer handguard,
 * exposed dual-tube gas system, tall hooded front sight arch, and slotted flash hider.
 */
function populateDaewooK2Assembly(
  root: THREE.Group,
  facingSign: 1 | -1,
  firstPerson: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): {
  boltGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const zS = (s: number) => facingSign * s;
  const xR = (off: number) => -facingSign * off; // right side of rifle (-X for +Z, +X for -Z)
  const makeProfileGeo = (
    shape: THREE.Shape,
    depth: number,
    bevelThickness = 0.0014,
    bevelSize = 0.0012,
    bevelSegments = 2,
    curveSegments = 12,
  ): THREE.BufferGeometry => {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments,
      curveSegments,
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.rotateY(facingSign > 0 ? -Math.PI / 2 : Math.PI / 2);
    return trackGeo(geo);
  };

  // Distinct PBR materials matching real-world anodized alloy, matte steel & ribbed polymer
  const receiverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b5158,
      roughness: 0.44,
      metalness: 0.72,
    }),
  );
  const receiverTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3a3f46,
      roughness: 0.38,
      metalness: 0.78,
    }),
  );
  const magMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x525861,
      roughness: 0.42,
      metalness: 0.76,
    }),
  );
  const stockPolyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x202328,
      roughness: 0.56,
      metalness: 0.06,
    }),
  );
  const handguardPolyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x171a1f,
      roughness: 0.4,
      metalness: 0.08,
    }),
  );
  const rubberCheckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x121417,
      roughness: 0.88,
      metalness: 0.03,
    }),
  );
  const parkerizedSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2b3036,
      roughness: 0.34,
      metalness: 0.86,
    }),
  );
  const boltCarrierMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b414a,
      roughness: 0.32,
      metalness: 0.88,
    }),
  );
  const darkSlotMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x0a0c0f,
    }),
  );

  // 1. Folding Stock Knuckle Hinge + Authentic One-Piece Solid Tapered/Swept Polymer Buttstock
  const hingeBlock = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.035, 0.056, 0.024)),
    receiverTrimMat,
  );
  hingeBlock.position.set(0, 0.019, zS(-0.056));
  root.add(hingeBlock);

  const hingePivotGeo = trackGeo(new THREE.CylinderGeometry(0.0068, 0.0068, 0.064, 10));
  const hingePivot = new THREE.Mesh(hingePivotGeo, parkerizedSteelMat);
  hingePivot.position.set(xR(0.016), 0.018, zS(-0.058));
  root.add(hingePivot);

  const hingeLockPin = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.01, 0.014, 0.022)),
    parkerizedSteelMat,
  );
  hingeLockPin.position.set(xR(0.018), 0.008, zS(-0.068));
  root.add(hingeLockPin);

  const stockShape = new THREE.Shape();
  stockShape.moveTo(-0.064, 0.044);
  stockShape.quadraticCurveTo(-0.145, 0.038, -0.255, 0.048);
  stockShape.quadraticCurveTo(-0.285, 0.052, -0.296, 0.044);
  stockShape.quadraticCurveTo(-0.298, -0.015, -0.289, -0.088);
  stockShape.quadraticCurveTo(-0.284, -0.097, -0.272, -0.094);
  stockShape.bezierCurveTo(-0.215, -0.036, -0.145, -0.017, -0.064, -0.01);
  stockShape.closePath();
  const stockMesh = new THREE.Mesh(
    makeProfileGeo(stockShape, 0.026, 0.0032, 0.0026, 2, 16),
    stockPolyMat,
  );
  root.add(stockMesh);

  // Subtle sculpted side cheek-weld relief ridge along both stock flanks
  const cheekWebShape = new THREE.Shape();
  cheekWebShape.moveTo(-0.082, 0.024);
  cheekWebShape.quadraticCurveTo(-0.175, 0.026, -0.264, 0.032);
  cheekWebShape.lineTo(-0.262, -0.022);
  cheekWebShape.quadraticCurveTo(-0.165, -0.004, -0.082, 0.004);
  cheekWebShape.closePath();
  const cheekWeb = new THREE.Mesh(
    makeProfileGeo(cheekWebShape, 0.0285, 0.001, 0.0008, 1, 10),
    rubberCheckMat,
  );
  root.add(cheekWeb);

  // Contoured rear rubber buttpad wrapping heel to toe
  const buttpadShape = new THREE.Shape();
  buttpadShape.moveTo(-0.288, 0.047);
  buttpadShape.quadraticCurveTo(-0.302, 0.049, -0.304, 0.036);
  buttpadShape.quadraticCurveTo(-0.303, -0.032, -0.294, -0.092);
  buttpadShape.quadraticCurveTo(-0.289, -0.101, -0.274, -0.095);
  buttpadShape.lineTo(-0.285, -0.086);
  buttpadShape.quadraticCurveTo(-0.293, -0.02, -0.288, 0.047);
  const buttpadMesh = new THREE.Mesh(
    makeProfileGeo(buttpadShape, 0.029, 0.002, 0.0018, 2, 12),
    rubberCheckMat,
  );
  root.add(buttpadMesh);

  // 2. Contoured Charcoal-Grey Anodized Lower Receiver + Hollow Trigger Guard + Checkered Polymer Grip
  const lowerShape = new THREE.Shape();
  lowerShape.moveTo(-0.048, 0.023);
  lowerShape.lineTo(0.162, 0.023);
  lowerShape.lineTo(0.162, 0.005);
  lowerShape.lineTo(0.154, -0.032);
  lowerShape.lineTo(0.146, -0.036);
  lowerShape.lineTo(0.088, -0.029);
  lowerShape.lineTo(0.082, -0.01);
  lowerShape.lineTo(0.015, -0.01);
  lowerShape.lineTo(-0.004, -0.022);
  lowerShape.lineTo(-0.042, -0.014);
  lowerShape.lineTo(-0.048, -0.004);
  lowerShape.closePath();
  const lowerMesh = new THREE.Mesh(
    makeProfileGeo(lowerShape, 0.033, 0.0014, 0.0012, 2, 10),
    receiverMat,
  );
  root.add(lowerMesh);

  // Flared beveled STANAG magwell rim collar
  const magwellRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.037, 0.0075, 0.064)),
    receiverMat,
  );
  magwellRim.position.set(0, -0.032, zS(0.118));
  magwellRim.rotation.x = facingSign * -0.11;
  root.add(magwellRim);

  // Slim curved K2 trigger guard loop (extruded with hollow cutout!)
  const trigGuardShape = new THREE.Shape();
  trigGuardShape.moveTo(0.081, -0.009);
  trigGuardShape.lineTo(0.076, -0.036);
  trigGuardShape.quadraticCurveTo(0.05, -0.04, 0.023, -0.036);
  trigGuardShape.lineTo(0.015, -0.009);
  trigGuardShape.closePath();
  const tgCutout = new THREE.Path();
  tgCutout.moveTo(0.072, -0.011);
  tgCutout.lineTo(0.069, -0.031);
  tgCutout.quadraticCurveTo(0.048, -0.034, 0.028, -0.031);
  tgCutout.lineTo(0.022, -0.011);
  tgCutout.closePath();
  trigGuardShape.holes.push(tgCutout);
  const trigGuardMesh = new THREE.Mesh(
    makeProfileGeo(trigGuardShape, 0.012, 0.0008, 0.0007, 1, 8),
    receiverTrimMat,
  );
  root.add(trigGuardMesh);

  const k2Trigger = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.005, 0.022, 0.0075)),
    parkerizedSteelMat,
  );
  k2Trigger.position.set(0, -0.022, zS(0.046));
  k2Trigger.rotation.x = facingSign * -0.25;
  root.add(k2Trigger);

  // Lower receiver pins, circular mag release button & left-side selector switch
  const pinGeo = trackGeo(new THREE.CylinderGeometry(0.0028, 0.0028, 0.0375, 8));
  pinGeo.rotateZ(Math.PI / 2);
  for (const [py, pz] of [
    [0.013, -0.038],
    [0.004, 0.016],
    [0.004, 0.042],
    [0.013, 0.074],
    [0.013, 0.148],
  ]) {
    const pin = new THREE.Mesh(pinGeo, parkerizedSteelMat);
    pin.position.set(0, py, zS(pz));
    root.add(pin);
  }
  const magReleaseBtn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0062, 0.0062, 0.006, 10)),
    receiverTrimMat,
  );
  magReleaseBtn.rotation.z = Math.PI / 2;
  magReleaseBtn.position.set(xR(0.018), 0.004, zS(0.095));
  root.add(magReleaseBtn);

  const selectorLever = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0055, 0.009, 0.026)),
    parkerizedSteelMat,
  );
  selectorLever.position.set(-xR(0.0195), 0.008, zS(-0.014));
  selectorLever.rotation.x = facingSign * 0.42;
  root.add(selectorLever);

  // Checkered semi-gloss black polymer Daewoo K2 pistol grip with flared heel cap
  const gripShape = new THREE.Shape();
  gripShape.moveTo(0.001, -0.019);
  gripShape.quadraticCurveTo(-0.008, -0.056, -0.024, -0.094);
  gripShape.lineTo(-0.019, -0.099);
  gripShape.lineTo(-0.064, -0.114);
  gripShape.lineTo(-0.066, -0.104);
  gripShape.quadraticCurveTo(-0.048, -0.056, -0.038, -0.014);
  gripShape.closePath();
  const gripMesh = new THREE.Mesh(
    makeProfileGeo(gripShape, 0.027, 0.0024, 0.0022, 2, 10),
    handguardPolyMat,
  );
  root.add(gripMesh);

  const gripPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.032, 0.068, 0.031)),
    rubberCheckMat,
  );
  gripPanel.position.set(0, -0.065, zS(-0.033));
  gripPanel.rotation.x = facingSign * 0.38;
  root.add(gripPanel);

  // 3. Contoured Charcoal-Grey Upper Receiver + Hollow Twin-Wing Rear Sight Dome + Outer Rotary Drum Dials
  const upperShape = new THREE.Shape();
  upperShape.moveTo(-0.048, 0.023);
  upperShape.lineTo(-0.05, 0.054);
  upperShape.lineTo(-0.042, 0.06);
  upperShape.lineTo(0.024, 0.068);
  upperShape.lineTo(0.024, 0.06);
  upperShape.lineTo(0.156, 0.06);
  upperShape.lineTo(0.162, 0.052);
  upperShape.lineTo(0.162, 0.023);
  upperShape.closePath();
  const upperMesh = new THREE.Mesh(
    makeProfileGeo(upperShape, 0.031, 0.002, 0.0018, 2, 12),
    receiverMat,
  );
  root.add(upperMesh);

  // Twin tall rounded protective rear sight dome wings (spaced at x = ±0.0125 so the ADS peep channel is cleanly open!)
  const rearWingShape = new THREE.Shape();
  rearWingShape.moveTo(-0.044, 0.057);
  rearWingShape.quadraticCurveTo(-0.032, 0.091, -0.012, 0.092);
  rearWingShape.quadraticCurveTo(0.008, 0.091, 0.022, 0.059);
  rearWingShape.closePath();
  const rearWingGeo = makeProfileGeo(rearWingShape, 0.0065, 0.0014, 0.0012, 2, 14);
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(rearWingGeo, receiverMat);
    wing.position.x = side * 0.0122;
    root.add(wing);
  }

  // Smooth semi-cylindrical upper receiver spine & small front gas-tube detent lug
  const upperSpineGeo = trackGeo(
    new THREE.CylinderGeometry(0.0168, 0.0168, 0.136, 14, 1, false, -Math.PI * 0.5, Math.PI),
  );
  upperSpineGeo.rotateX(-Math.PI / 2);
  const upperSpine = new THREE.Mesh(upperSpineGeo, receiverMat);
  upperSpine.position.set(0, 0.045, zS(0.09));
  root.add(upperSpine);

  const frontTopButton = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0052, 0.0052, 0.008, 8)),
    receiverTrimMat,
  );
  frontTopButton.position.set(0, 0.063, zS(0.153));
  root.add(frontTopButton);

  // Outer knurled rotary adjustment drum dials on the flanks + open center peep aperture ring at Y = +0.080
  const rearDrumCapGeo = trackGeo(new THREE.CylinderGeometry(0.0112, 0.0112, 0.0045, 16));
  rearDrumCapGeo.rotateZ(Math.PI / 2);
  const rearDrumPinGeo = trackGeo(new THREE.CylinderGeometry(0.0052, 0.0052, 0.006, 10));
  rearDrumPinGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const dial = new THREE.Mesh(rearDrumCapGeo, receiverTrimMat);
    dial.position.set(side * 0.016, 0.08, zS(-0.012));
    root.add(dial);
    const dialPin = new THREE.Mesh(rearDrumPinGeo, parkerizedSteelMat);
    dialPin.position.set(side * 0.0165, 0.08, zS(-0.012));
    root.add(dialPin);
  }

  const rearPeepPedestal = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.016, 0.01, 0.014)),
    parkerizedSteelMat,
  );
  rearPeepPedestal.position.set(0, 0.069, zS(-0.012));
  root.add(rearPeepPedestal);

  const rearPeepRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.0062, 0.0018, 6, 16)),
    parkerizedSteelMat,
  );
  rearPeepRing.position.set(0, 0.08, zS(-0.012));
  root.add(rearPeepRing);

  // Horizontal sculptural guide rib above lower seam + recessed charging handle track + open ejection port
  const seamGuideRib = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.006, 0.0065, 0.172)),
    receiverMat,
  );
  seamGuideRib.position.set(xR(0.0172), 0.028, zS(0.055));
  root.add(seamGuideRib);

  const cockTrackSlot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.007, 0.008, 0.128)),
    darkSlotMat,
  );
  cockTrackSlot.position.set(xR(0.016), 0.044, zS(0.062));
  root.add(cockTrackSlot);

  const ejectionPort = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.009, 0.016, 0.072)),
    darkSlotMat,
  );
  ejectionPort.position.set(xR(0.0155), 0.037, zS(0.084));
  root.add(ejectionPort);

  // Reciprocating bolt carrier & perpendicular cylindrical K2 charging handle
  const boltGroup = new THREE.Group();
  boltGroup.position.set(xR(0.018), 0.043, zS(0.11));
  const boltCarrier = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.008, 0.016, 0.066)),
    boltCarrierMat,
  );
  boltCarrier.position.set(-xR(0.003), -0.003, zS(-0.022));
  boltGroup.add(boltCarrier);

  const chargeShaftGeo = trackGeo(new THREE.CylinderGeometry(0.0056, 0.0064, 0.026, 12));
  chargeShaftGeo.rotateZ(Math.PI / 2);
  const chargeKnob = new THREE.Mesh(chargeShaftGeo, parkerizedSteelMat);
  chargeKnob.position.set(xR(0.011), 0.001, 0);
  boltGroup.add(chargeKnob);

  const chargeTipCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0034, 0.0034, 0.003, 10)),
    darkSlotMat,
  );
  chargeTipCup.rotation.z = Math.PI / 2;
  chargeTipCup.position.set(xR(0.0235), 0.001, 0);
  boltGroup.add(chargeTipCup);
  root.add(boltGroup);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(xR(0.028), 0.042, zS(0.088));
  root.add(ejectAnchor);

  // 4. Curved 30-Round Fluted Matte-Grey Steel STANAG 5.56mm Magazine
  const magShape = new THREE.Shape();
  magShape.moveTo(0.092, -0.02);
  magShape.lineTo(0.149, -0.02);
  magShape.quadraticCurveTo(0.156, -0.102, 0.178, -0.172);
  magShape.lineTo(0.121, -0.181);
  magShape.quadraticCurveTo(0.1, -0.108, 0.092, -0.02);
  magShape.closePath();
  const magMesh = new THREE.Mesh(
    makeProfileGeo(magShape, 0.022, 0.0009, 0.0008, 1, 12),
    magMat,
  );
  root.add(magMesh);

  // Three crisp vertical stamped ribs along both magazine flanks + flanged floorplate
  const magFluteGeo = trackGeo(new THREE.BoxGeometry(0.0246, 0.124, 0.009));
  for (const mf of [-0.016, 0.001, 0.017]) {
    const rib = new THREE.Mesh(magFluteGeo, receiverTrimMat);
    rib.position.set(0, -0.098, zS(0.133 + mf));
    rib.rotation.x = facingSign * -0.155;
    root.add(rib);
  }
  const magFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.026, 0.009, 0.062)),
    receiverTrimMat,
  );
  magFloor.position.set(0, -0.177, zS(0.15));
  magFloor.rotation.x = facingSign * -0.16;
  root.add(magFloor);

  // 5. Iconic Semi-Gloss Jet-Black 5-Ribbed Polymer Handguard + Matte-Grey Front Retainer Cap
  const hgCoreGeo = trackGeo(new THREE.CylinderGeometry(0.0235, 0.0255, 0.204, 16));
  hgCoreGeo.rotateX(Math.PI / 2);
  const hgCore = new THREE.Mesh(hgCoreGeo, handguardPolyMat);
  hgCore.scale.set(0.88, 1.04, 1);
  hgCore.position.set(0, 0.039, zS(0.264));
  root.add(hgCore);

  // Smooth flared collar ring at muzzle end of polymer handguard + slotted retainer screw
  const hgNoseCollarGeo = trackGeo(new THREE.CylinderGeometry(0.0225, 0.0238, 0.02, 16));
  hgNoseCollarGeo.rotateX(Math.PI / 2);
  const hgNoseCollar = new THREE.Mesh(hgNoseCollarGeo, handguardPolyMat);
  hgNoseCollar.scale.set(0.88, 1.04, 1);
  hgNoseCollar.position.set(0, 0.039, zS(0.372));
  root.add(hgNoseCollar);

  const hgScrewHead = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0032, 0.0032, 0.043, 8)),
    boltCarrierMat,
  );
  hgScrewHead.rotation.z = Math.PI / 2;
  hgScrewHead.position.set(0, 0.054, zS(0.374));
  root.add(hgScrewHead);

  // 5 Prominent Longitudinal Horizontal Polymer Handguard Ribs on BOTH flanks (exactly as in photo!)
  const ribCylGeo = trackGeo(new THREE.CylinderGeometry(0.0034, 0.0034, 0.186, 8));
  ribCylGeo.rotateX(Math.PI / 2);
  const ribOffsets: Array<[number, number]> = [
    [0.017, 0.056],
    [0.021, 0.0475],
    [0.0222, 0.039],
    [0.021, 0.0305],
    [0.017, 0.022],
  ];
  for (const [rx, ry] of ribOffsets) {
    for (const side of [-1, 1]) {
      const rib = new THREE.Mesh(ribCylGeo, handguardPolyMat);
      rib.position.set(side * rx, ry, zS(0.264));
      root.add(rib);
    }
  }

  // Matte-grey stamped front handguard retainer cap
  const hgRetainerGeo = trackGeo(new THREE.CylinderGeometry(0.0228, 0.0235, 0.015, 16));
  hgRetainerGeo.rotateX(Math.PI / 2);
  const hgRetainer = new THREE.Mesh(hgRetainerGeo, receiverTrimMat);
  hgRetainer.scale.set(0.88, 1.04, 1);
  hgRetainer.position.set(0, 0.039, zS(0.388));
  root.add(hgRetainer);

  // 6. Exposed Two-Tube Gas System, Tall Hooded Front Sight Arch, Long 465mm Barrel & Birdcage Flash Hider
  // Upper exposed dark steel gas tube (`導氣管`) clearly separated from the lower barrel!
  const gasTubeGeo = trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.156, 12));
  gasTubeGeo.rotateX(Math.PI / 2);
  const gasTube = new THREE.Mesh(gasTubeGeo, parkerizedSteelMat);
  gasTube.position.set(0, 0.052, zS(0.468));
  root.add(gasTube);

  // Lower exposed cold-hammer-forged 5.56mm barrel (`槍管`)
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.0064, 0.0074, 0.304, 14));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, parkerizedSteelMat);
  barrel.position.set(0, 0.025, zS(0.544));
  root.add(barrel);

  // Stepped barrel collar & hanging front sling swivel loop behind the front sight tower
  const slingCollarGeo = trackGeo(new THREE.CylinderGeometry(0.0094, 0.0094, 0.012, 12));
  slingCollarGeo.rotateX(Math.PI / 2);
  const slingCollar = new THREE.Mesh(slingCollarGeo, parkerizedSteelMat);
  slingCollar.position.set(0, 0.025, zS(0.51));
  root.add(slingCollar);

  const frontSlingLoop = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.008, 0.002, 5, 12)),
    parkerizedSteelMat,
  );
  frontSlingLoop.rotation.y = Math.PI / 2;
  frontSlingLoop.position.set(0, 0.013, zS(0.51));
  root.add(frontSlingLoop);

  // Vertical Gas Block + Bayonet Lug + Forward Gas Regulator Knob
  const gasBlock = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.018, 0.044, 0.028)),
    parkerizedSteelMat,
  );
  gasBlock.position.set(0, 0.038, zS(0.55));
  root.add(gasBlock);

  const bayoLug = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.011, 0.012, 0.018)),
    parkerizedSteelMat,
  );
  bayoLug.position.set(0, 0.012, zS(0.55));
  root.add(bayoLug);

  const gasPlugGeo = trackGeo(new THREE.CylinderGeometry(0.0062, 0.0068, 0.022, 10));
  gasPlugGeo.rotateX(Math.PI / 2);
  const gasPlug = new THREE.Mesh(gasPlugGeo, parkerizedSteelMat);
  gasPlug.position.set(0, 0.052, zS(0.566));
  root.add(gasPlug);

  // Signature Tall Rounded-Arch K2 Front Sight Hood: split Left/Right arched ears with side oval cutouts + open front hood ring + post!
  const frontHoodArchShape = new THREE.Shape();
  frontHoodArchShape.moveTo(0.538, 0.058);
  frontHoodArchShape.lineTo(0.562, 0.058);
  frontHoodArchShape.lineTo(0.56, 0.084);
  frontHoodArchShape.quadraticCurveTo(0.55, 0.097, 0.54, 0.084);
  frontHoodArchShape.closePath();
  const hoodCutout = new THREE.Path();
  hoodCutout.moveTo(0.544, 0.068);
  hoodCutout.lineTo(0.556, 0.068);
  hoodCutout.lineTo(0.555, 0.083);
  hoodCutout.quadraticCurveTo(0.55, 0.09, 0.545, 0.083);
  hoodCutout.closePath();
  frontHoodArchShape.holes.push(hoodCutout);
  const frontHoodEarGeo = makeProfileGeo(frontHoodArchShape, 0.0034, 0.0008, 0.0007, 1, 10);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(frontHoodEarGeo, parkerizedSteelMat);
    ear.position.x = side * 0.0092;
    root.add(ear);
  }

  // Protective top hood ring arching cleanly between the side ears at Y = +0.080
  const frontHoodRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.0102, 0.0022, 6, 16)),
    parkerizedSteelMat,
  );
  frontHoodRing.position.set(0, 0.08, zS(0.55));
  root.add(frontHoodRing);

  const frontPostBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.015, 0.006, 0.014)),
    parkerizedSteelMat,
  );
  frontPostBase.position.set(0, 0.064, zS(0.55));
  root.add(frontPostBase);

  const frontPost = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0025, 0.014, 0.0032)),
    receiverTrimMat,
  );
  frontPost.position.set(0, 0.074, zS(0.55));
  root.add(frontPost);

  // Slotted K2 Birdcage Flash Suppressor + Muzzle Step Ring + Dark Bore
  const muzzleShoulderGeo = trackGeo(new THREE.CylinderGeometry(0.0082, 0.0082, 0.012, 12));
  muzzleShoulderGeo.rotateX(Math.PI / 2);
  const muzzleShoulder = new THREE.Mesh(muzzleShoulderGeo, parkerizedSteelMat);
  muzzleShoulder.position.set(0, 0.025, zS(0.688));
  root.add(muzzleShoulder);

  const flashHiderGeo = trackGeo(new THREE.CylinderGeometry(0.0102, 0.0096, 0.044, 12));
  flashHiderGeo.rotateX(Math.PI / 2);
  const flashHider = new THREE.Mesh(flashHiderGeo, parkerizedSteelMat);
  flashHider.position.set(0, 0.025, zS(0.714));
  root.add(flashHider);

  const flashGrooveGeo = trackGeo(new THREE.TorusGeometry(0.0098, 0.0013, 5, 12));
  const flashGroove = new THREE.Mesh(flashGrooveGeo, darkSlotMat);
  flashGroove.position.set(0, 0.025, zS(0.703));
  root.add(flashGroove);

  const flashSlotGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.0036, 0.022));
  for (let sl = 0; sl < 2; sl++) {
    const slot = new THREE.Mesh(flashSlotGeo, darkSlotMat);
    slot.position.set(0, 0.025, zS(0.72));
    slot.rotation.z = sl * (Math.PI / 3) - Math.PI / 6;
    root.add(slot);
  }

  const muzzleBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0054, 10)), darkSlotMat);
  muzzleBore.rotation.y = facingSign < 0 ? Math.PI : 0;
  muzzleBore.position.set(0, 0.025, zS(0.7365));
  root.add(muzzleBore);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.025, zS(0.742));
  root.add(muzzleAnchor);

  const flashGeo = trackGeo(
    new THREE.ConeGeometry(firstPerson ? 0.11 : 0.13, firstPerson ? 0.36 : 0.48, 7),
  );
  flashGeo.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, muzzleMat);
  muzzleFlash.position.set(0, 0.025, zS(firstPerson ? 0.84 : 0.89));
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { boltGroup, muzzleAnchor, ejectAnchor, muzzleFlash };
}

/**
 * Shared Museum-Grade WWII German Erma Werke MP40 9×19mm Submachine Gun Assembly.
 * Features signature fluted cylindrical stamped-steel upper receiver, marbled dark brown
 * Bakelite lower handguard & pistol grip, tubular underfolding shoulder stock struts,
 * straight 32-round vertical box magazine in ribbed housing, hooked bolt handle,
 * hooded front blade sight, L-flip rear notch, and distinctive under-barrel resting bar.
 */
function populateMp40Assembly(
  root: THREE.Group,
  facingSign: 1 | -1,
  firstPerson: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): {
  boltGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const zS = (z: number) => facingSign * z;
  const xS = (x: number) => facingSign * x;

  const gunSteelMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0x262b32 }),
  );
  const darkMetalMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0x16191e }),
  );
  const boltSteelMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xc2cad6,
      specular: 0xffffff,
      shininess: 105,
    }),
  );
  const bakeliteMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0x4f2715 }),
  );
  const boreBlackMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x090a0d }),
  );
  const sightWhiteMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xeef3f8 }),
  );

  // 1. Cylindrical Stamped Upper Receiver + Barrel Collar + Ribbed Bakelite Lower Skirt
  const upperGeo = trackGeo(new THREE.CylinderGeometry(0.0225, 0.0225, 0.34, 14));
  upperGeo.rotateX(Math.PI / 2);
  const upperMesh = new THREE.Mesh(upperGeo, gunSteelMat);
  upperMesh.position.set(0, 0.036, zS(0.08));
  root.add(upperMesh);

  // Machined fluted ribs along upper receiver
  for (let rf = 0; rf < 5; rf++) {
    const fluteRing = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.047, 0.005, 0.16)),
      darkMetalMat,
    );
    fluteRing.position.set(0, 0.024 + rf * 0.006, zS(0.085));
    root.add(fluteRing);
  }

  // Deep reddish-brown Bakelite lower body skirt & fluted pistol grip
  const bakeliteLower = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.036, 0.036, 0.25)),
    bakeliteMat,
  );
  bakeliteLower.position.set(0, 0.011, zS(0.065));
  root.add(bakeliteLower);

  const gripMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.03, 0.105, 0.042)),
    bakeliteMat,
  );
  gripMesh.position.set(0, -0.056, zS(-0.018));
  gripMesh.rotation.x = zS(-0.24);
  root.add(gripMesh);

  const gripBackstrap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.102, 0.012)),
    gunSteelMat,
  );
  gripBackstrap.position.set(0, -0.056, zS(-0.038));
  gripBackstrap.rotation.x = zS(-0.24);
  root.add(gripBackstrap);

  // Oval Trigger Guard Loop + Trigger Blade
  const tgBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.005, 0.054)), gunSteelMat);
  tgBot.position.set(0, -0.042, zS(0.028));
  root.add(tgBot);
  const tgFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.032, 0.006)), gunSteelMat);
  tgFront.position.set(0, -0.026, zS(0.052));
  root.add(tgFront);
  const tgBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.022, 0.007)), boltSteelMat);
  tgBlade.position.set(0, -0.022, zS(0.026));
  tgBlade.rotation.x = zS(-0.24);
  root.add(tgBlade);

  // 2. Iconic Ribbed Vertical Magazine Well + Straight 32-Round 9mm Stick Magazine
  const magWell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.072, 0.056)), gunSteelMat);
  magWell.position.set(0, -0.022, zS(0.185));
  root.add(magWell);
  for (let m = 0; m < 3; m++) {
    const rib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.043, 0.008, 0.058)), darkMetalMat);
    rib.position.set(0, -0.004 - m * 0.02, zS(0.185));
    root.add(rib);
  }
  const magRelease = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.048, 8)), boltSteelMat);
  magRelease.rotation.z = Math.PI / 2;
  magRelease.position.set(0, -0.016, zS(0.155));
  root.add(magRelease);

  const stickMag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.215, 0.04)), darkMetalMat);
  stickMag.position.set(0, -0.155, zS(0.19));
  stickMag.rotation.x = zS(0.035);
  root.add(stickMag);
  const magFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.012, 0.045)), gunSteelMat);
  magFloor.position.set(0, -0.262, zS(0.194));
  root.add(magFloor);

  // 3. Tubular Underfolding Wireframe Stock (Twin Side Struts + Hinge Pivots + Skeleton Buttplate)
  const pivotGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.052, 10));
  pivotGeo.rotateZ(Math.PI / 2);
  const stockPivot = new THREE.Mesh(pivotGeo, darkMetalMat);
  stockPivot.position.set(0, 0.006, zS(-0.072));
  root.add(stockPivot);

  const strutGeo = trackGeo(new THREE.CylinderGeometry(0.0075, 0.008, 0.23, 8));
  strutGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(strutGeo, gunSteelMat);
    strut.position.set(side * 0.02, -0.004, zS(-0.185));
    strut.rotation.x = zS(0.08);
    root.add(strut);
  }
  const buttPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.098, 0.012)), darkMetalMat);
  buttPlate.position.set(0, -0.036, zS(-0.298));
  root.add(buttPlate);

  // 4. Exposed Tapered Barrel + Signature Under-Barrel Aluminum/Bakelite Resting Hook + Muzzle Nut
  const barrelShroudNut = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.021, 0.024, 0.032, 12)).rotateX(Math.PI / 2),
    darkMetalMat,
  );
  barrelShroudNut.position.set(0, 0.036, zS(0.258));
  root.add(barrelShroudNut);

  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.0105, 0.013, 0.27, 12));
  barrelGeo.rotateX(Math.PI / 2);
  const barrelMesh = new THREE.Mesh(barrelGeo, gunSteelMat);
  barrelMesh.position.set(0, 0.036, zS(0.395));
  root.add(barrelMesh);

  // Distinctive MP40 armored-vehicle hook bar underneath the barrel!
  const restBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.014, 0.165)), bakeliteMat);
  restBar.position.set(0, 0.016, zS(0.355));
  root.add(restBar);
  const restHook = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.026, 0.016)), gunSteelMat);
  restHook.position.set(0, 0.016, zS(0.436));
  root.add(restHook);

  const muzzleThread = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.022, 10)).rotateX(Math.PI / 2),
    darkMetalMat,
  );
  muzzleThread.position.set(0, 0.036, zS(0.528));
  root.add(muzzleThread);

  const muzzleBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0068, 10)), boreBlackMat);
  muzzleBore.rotation.y = facingSign > 0 ? 0 : Math.PI;
  muzzleBore.position.set(0, 0.036, zS(0.54));
  root.add(muzzleBore);

  // 5. Rear L-Flip Notch Sight + Hooded Front Sight Post (aligned at Y = +0.064 for crisp ADS!)
  const rearBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.01, 0.036)), darkMetalMat);
  rearBase.position.set(0, 0.056, zS(-0.042));
  root.add(rearBase);
  for (const sx of [-0.0075, 0.0075]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.014, 0.008)), darkMetalMat);
    ear.position.set(sx, 0.064, zS(-0.048));
    root.add(ear);
  }
  const frontBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.018, 0.024)), darkMetalMat);
  frontBase.position.set(0, 0.048, zS(0.495));
  root.add(frontBase);
  const frontHood = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.022, 12, 1, true)).rotateX(Math.PI / 2),
    gunSteelMat,
  );
  frontHood.position.set(0, 0.066, zS(0.495));
  root.add(frontHood);
  const frontBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0032, 0.014, 0.008)), sightWhiteMat);
  frontBlade.position.set(0, 0.064, zS(0.495));
  root.add(frontBlade);

  // 6. Ejection Port + Reciprocating MP40 Telescopic Bolt & Left-Side Hooked Charging Handle
  const ejCut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.016, 0.068)), boreBlackMat);
  ejCut.position.set(xS(-0.018), 0.046, zS(0.11));
  root.add(ejCut);

  const boltGroup = new THREE.Group();
  boltGroup.position.set(0, 0.045, zS(0.105));
  const boltSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.062, 10)).rotateX(Math.PI / 2),
    boltSteelMat,
  );
  boltGroup.add(boltSleeve);
  // Iconic left-side hooked bolt handle
  const chArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.008, 0.01)), gunSteelMat);
  chArm.position.set(xS(0.024), 0.0, zS(-0.018));
  boltGroup.add(chArm);
  const chKnob = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.02, 8)), darkMetalMat);
  chKnob.position.set(xS(0.036), -0.004, zS(-0.018));
  boltGroup.add(chKnob);
  root.add(boltGroup);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(xS(-0.026), 0.052, zS(0.115));
  root.add(ejectAnchor);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.036, zS(0.545));
  root.add(muzzleAnchor);

  const flashGeo = trackGeo(
    new THREE.ConeGeometry(firstPerson ? 0.11 : 0.13, firstPerson ? 0.34 : 0.44, 7),
  );
  flashGeo.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, muzzleMat);
  muzzleFlash.position.set(0, 0.036, zS(firstPerson ? 0.69 : 0.72));
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { boltGroup, muzzleAnchor, ejectAnchor, muzzleFlash };
}

/**
 * Shared Museum-Grade Type 73 / ZB-26 7.92x57mm Light Machine Gun Assembly (73式 / 捷克式輕機槍).
 * Signature milled steel receiver, top-mounted curved 30-round ribbed magazine, walnut stock
 * with steel buttplate & shoulder rest, quick-change carry handle, 7-fin cooling barrel,
 * gas cylinder, trumpet conical flash hider, left-offset iron sights & tucked front V-bipod.
 */
function populateType73Assembly(
  root: THREE.Group,
  facingSign: 1 | -1,
  firstPerson: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): {
  boltGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const zS = (z: number) => facingSign * z;
  const xS = (x: number) => facingSign * x;
  const s = firstPerson ? 0.78 : 0.94;

  const gunSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x363c44, roughness: 0.36, metalness: 0.82 }),
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.44, metalness: 0.76 }),
  );
  const boltSteelMat = trackMat(
    new THREE.MeshPhongMaterial({ color: 0xd0d7e2, specular: 0xffffff, shininess: 112 }),
  );
  const walnutMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0x5c391e }),
  );
  const handleWoodMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0x7a4f2b }),
  );
  const boreBlackMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x090a0d }),
  );
  const sightWhiteMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xf4f7fa }),
  );

  // 1. Milled steel receiver, top dust cover & wooden buttstock + grip
  const rec = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.068 * s, 0.088 * s, 0.42 * s)),
    gunSteelMat,
  );
  rec.position.set(0, 0.02 * s, zS(0.04 * s));
  root.add(rec);

  const recTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.056 * s, 0.02 * s, 0.32 * s)),
    darkMetalMat,
  );
  recTop.position.set(0, 0.068 * s, zS(0.035 * s));
  root.add(recTop);

  const stock = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.052 * s, 0.104 * s, 0.32 * s)),
    walnutMat,
  );
  stock.position.set(0, -0.015 * s, zS(-0.31 * s));
  stock.rotation.x = facingSign * -0.07;
  root.add(stock);

  const stockPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.056 * s, 0.11 * s, 0.016 * s)),
    darkMetalMat,
  );
  stockPlate.position.set(0, -0.026 * s, zS(-0.47 * s));
  stockPlate.rotation.x = facingSign * -0.07;
  root.add(stockPlate);

  const shoulderRest = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.052 * s, 0.01 * s, 0.09 * s)),
    gunSteelMat,
  );
  shoulderRest.position.set(0, 0.034 * s, zS(-0.42 * s));
  root.add(shoulderRest);

  const grip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.038 * s, 0.116 * s, 0.05 * s)),
    walnutMat,
  );
  grip.position.set(0, -0.08 * s, zS(-0.095 * s));
  grip.rotation.x = facingSign * 0.28;
  root.add(grip);

  const tgLoop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.016 * s, 0.008 * s, 0.08 * s)),
    darkMetalMat,
  );
  tgLoop.position.set(0, -0.062 * s, zS(-0.035 * s));
  root.add(tgLoop);

  // 2. Signature top-mounted curved 30-round ribbed box magazine + reinforced feed collar
  const magCollar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.054 * s, 0.03 * s, 0.084 * s)),
    darkMetalMat,
  );
  magCollar.position.set(0, 0.088 * s, zS(0.098 * s));
  root.add(magCollar);

  const magLower = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.04 * s, 0.148 * s, 0.068 * s)),
    gunSteelMat,
  );
  magLower.position.set(0, 0.16 * s, zS(0.106 * s));
  magLower.rotation.x = facingSign * -0.14;
  root.add(magLower);

  const magUpper = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.038 * s, 0.128 * s, 0.064 * s)),
    darkMetalMat,
  );
  magUpper.position.set(0, 0.272 * s, zS(0.136 * s));
  magUpper.rotation.x = facingSign * -0.34;
  root.add(magUpper);

  const magRib = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.045 * s, 0.14 * s, 0.016 * s)),
    boltSteelMat,
  );
  magRib.position.set(0, 0.205 * s, zS(0.118 * s));
  magRib.rotation.x = facingSign * -0.22;
  root.add(magRib);

  // 3. Wooden quick-change barrel carry handle + left-offset rear & front iron sights
  const handlePost = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.013 * s, 0.062 * s, 0.02 * s)),
    darkMetalMat,
  );
  handlePost.position.set(xS(-0.036 * s), 0.08 * s, zS(0.245 * s));
  root.add(handlePost);

  const handleGripGeo = trackGeo(new THREE.CylinderGeometry(0.014 * s, 0.014 * s, 0.108 * s, 8));
  handleGripGeo.rotateX(Math.PI / 2);
  const handleGrip = new THREE.Mesh(handleGripGeo, handleWoodMat);
  handleGrip.position.set(xS(-0.036 * s), 0.11 * s, zS(0.195 * s));
  root.add(handleGrip);

  // Offset left iron sights so player sights clearly past the top magazine!
  const rearSight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.018 * s, 0.038 * s, 0.026 * s)),
    darkMetalMat,
  );
  rearSight.position.set(xS(0.038 * s), 0.068 * s, zS(-0.05 * s));
  root.add(rearSight);
  const frontPostBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.016 * s, 0.048 * s, 0.022 * s)),
    darkMetalMat,
  );
  frontPostBase.position.set(xS(0.034 * s), 0.062 * s, zS(0.68 * s));
  root.add(frontPostBase);
  const frontBlade = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.005 * s, 0.018 * s, 0.01 * s)),
    sightWhiteMat,
  );
  frontBlade.position.set(xS(0.034 * s), 0.09 * s, zS(0.68 * s));
  root.add(frontBlade);

  // 4. Heavy Finned Quick-Change Cooling Barrel (7 machined radial fins) + gas tube + trumpet flash hider
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.017 * s, 0.021 * s, 0.64 * s, 10));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, gunSteelMat);
  barrel.position.set(0, 0.034 * s, zS(0.52 * s));
  root.add(barrel);

  const finGeo = trackGeo(new THREE.CylinderGeometry(0.031 * s, 0.031 * s, 0.012 * s, 10));
  finGeo.rotateX(Math.PI / 2);
  for (let fi = 0; fi < 7; fi++) {
    const fin = new THREE.Mesh(finGeo, darkMetalMat);
    fin.position.set(0, 0.034 * s, zS((0.28 + fi * 0.032) * s));
    root.add(fin);
  }

  const gasGeo = trackGeo(new THREE.CylinderGeometry(0.012 * s, 0.014 * s, 0.42 * s, 8));
  gasGeo.rotateX(Math.PI / 2);
  const gasTube = new THREE.Mesh(gasGeo, gunSteelMat);
  gasTube.position.set(0, -0.008 * s, zS(0.42 * s));
  root.add(gasTube);

  const gasBlock = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.03 * s, 0.064 * s, 0.042 * s)),
    darkMetalMat,
  );
  gasBlock.position.set(0, 0.02 * s, zS(0.61 * s));
  root.add(gasBlock);

  const flashGeo = trackGeo(new THREE.CylinderGeometry(0.028 * s, 0.015 * s, 0.11 * s, 10));
  flashGeo.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const flashHider = new THREE.Mesh(flashGeo, darkMetalMat);
  flashHider.position.set(0, 0.034 * s, zS(0.875 * s));
  root.add(flashHider);

  const muzzleBore = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.009 * s, 10)),
    boreBlackMat,
  );
  muzzleBore.rotation.y = facingSign > 0 ? 0 : Math.PI;
  muzzleBore.position.set(0, 0.034 * s, zS(0.931 * s));
  root.add(muzzleBore);

  // 5. Compact folded / tucked front V-bipod legs beneath gas cylinder
  const bipodGeo = trackGeo(new THREE.CylinderGeometry(0.01 * s, 0.008 * s, 0.31 * s, 6));
  const footGeo = trackGeo(new THREE.BoxGeometry(0.038 * s, 0.013 * s, 0.048 * s));
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(bipodGeo, darkMetalMat);
    leg.position.set(side * 0.072 * s, -0.105 * s, zS(0.46 * s));
    leg.rotation.z = side * 0.38;
    leg.rotation.x = facingSign * -0.46;
    root.add(leg);
    const foot = new THREE.Mesh(footGeo, gunSteelMat);
    foot.position.set(side * 0.128 * s, -0.22 * s, zS(0.39 * s));
    root.add(foot);
  }

  // 6. Reciprocating steel bolt & right-side charging handle
  const boltGroup = new THREE.Group();
  boltGroup.position.set(0, 0.032 * s, zS(0.02 * s));
  const boltBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.026 * s, 0.024 * s, 0.08 * s)),
    boltSteelMat,
  );
  boltGroup.add(boltBody);
  const chArm = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.036 * s, 0.014 * s, 0.02 * s)),
    darkMetalMat,
  );
  chArm.position.set(xS(-0.046 * s), 0.0, zS(-0.01 * s));
  boltGroup.add(chArm);
  root.add(boltGroup);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(xS(-0.04 * s), 0.038 * s, zS(0.05 * s));
  root.add(ejectAnchor);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.034 * s, zS(0.94 * s));
  root.add(muzzleAnchor);

  const flashGeoC = trackGeo(
    new THREE.ConeGeometry(firstPerson ? 0.14 : 0.17, firstPerson ? 0.44 : 0.56, 7),
  );
  flashGeoC.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeoC, muzzleMat);
  muzzleFlash.position.set(0, 0.034 * s, zS(firstPerson ? 1.1 : 1.15));
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { boltGroup, muzzleAnchor, ejectAnchor, muzzleFlash };
}

let _cachedRussianBirchTex: THREE.CanvasTexture | null = null;
function getRussianBirchWoodTex(): THREE.CanvasTexture {
  if (_cachedRussianBirchTex) return _cachedRussianBirchTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich amber-russet Soviet shellac laminated birch wood base
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#8d411c');
    grad.addColorStop(0.5, '#a65124');
    grad.addColorStop(1, '#753315');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);
    // Horizontal laminated birch plies & organic grain waves
    for (let y = 0; y < 128; y += 3) {
      const plyDark = ((y / 3) | 0) % 2 === 0;
      ctx.strokeStyle = plyDark ? 'rgba(54, 20, 6, 0.28)' : 'rgba(220, 128, 62, 0.16)';
      ctx.lineWidth = plyDark ? 1.6 : 1.0;
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 8) {
        const wave =
          Math.sin(x * 0.045 + y * 0.18) * 1.4 + Math.cos(x * 0.09 - y * 0.08) * 0.7;
        if (x === 0) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }
    // Subtle aged arsenal wear & darker oil streak near top/bottom edges
    const edgeShade = ctx.createLinearGradient(0, 0, 0, 128);
    edgeShade.addColorStop(0, 'rgba(28, 10, 4, 0.34)');
    edgeShade.addColorStop(0.18, 'rgba(0,0,0,0)');
    edgeShade.addColorStop(0.82, 'rgba(0,0,0,0)');
    edgeShade.addColorStop(1, 'rgba(28, 10, 4, 0.38)');
    ctx.fillStyle = edgeShade;
    ctx.fillRect(0, 0, 256, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _cachedRussianBirchTex = tex;
  return tex;
}

/**
 * Museum-grade Classic Soviet AK-47 (АК-47 Type-3 Milled Receiver, 7.62×39mm) Assembly.
 * Features amber-shellac Russian laminated birch wood stock & two-piece vented handguard,
 * blued milled receiver with iconic rectangular lightening cuts & rivets, stamped steel dust
 * cover, wide right-side selector lever (АВ/ОД), gleaming bare-steel reciprocating bolt carrier
 * with hooked charging handle, slanted checkered pistol grip, removable rock-and-lock curved
 * 30-rd ribbed steel banana magazine (inside magGroup), exposed gas tube with 45° gas block,
 * under-barrel cleaning rod, tangent notched rear sight, hooded A-frame front sight tower,
 * and iconic 45° slanted Soviet muzzle compensator.
 */
function populateSovietAk47Assembly(
  root: THREE.Group,
  facingSign: 1 | -1,
  firstPerson: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): {
  boltGroup: THREE.Group;
  magGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const zS = (s: number) => facingSign * s;
  const xR = (off: number) => -facingSign * off; // right side of rifle (-X for +Z, +X for -Z)
  const makeProfileGeo = (
    shape: THREE.Shape,
    depth: number,
    bevelThickness = 0.0014,
    bevelSize = 0.0012,
    bevelSegments = 2,
    curveSegments = 12,
  ): THREE.BufferGeometry => {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments,
      curveSegments,
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.rotateY(facingSign > 0 ? -Math.PI / 2 : Math.PI / 2);
    return trackGeo(geo);
  };

  // Distinct Soviet AK-47 PBR palette: Russian birch wood, blued milled steel, chrome bolt, Bakelite grip
  const woodTex = getRussianBirchWoodTex();
  const birchWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc27848,
      map: woodTex,
      roughness: 0.44,
      metalness: 0.05,
    }),
  );
  const darkWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8e4c28,
      map: woodTex,
      roughness: 0.52,
      metalness: 0.04,
    }),
  );
  const gripBakeliteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b2f1c,
      roughness: 0.46,
      metalness: 0.08,
    }),
  );
  const bluedSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262a2f,
      roughness: 0.34,
      metalness: 0.86,
    }),
  );
  const milledRecMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2f343b,
      roughness: 0.36,
      metalness: 0.84,
    }),
  );
  const magSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x34383e,
      roughness: 0.38,
      metalness: 0.82,
    }),
  );
  const magRibMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.32,
      metalness: 0.88,
    }),
  );
  const chromeBoltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbac3cd,
      roughness: 0.22,
      metalness: 0.94,
    }),
  );
  const darkSlotMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x090b0d }));

  // 1. Classic Downward-Angled Russian Laminated Birch Fixed Buttstock + Steel Buttplate + Sling Swivel
  const stockShape = new THREE.Shape();
  stockShape.moveTo(-0.048, 0.036);
  stockShape.lineTo(-0.278, -0.002);
  stockShape.quadraticCurveTo(-0.292, -0.006, -0.294, -0.02);
  stockShape.lineTo(-0.298, -0.108);
  stockShape.quadraticCurveTo(-0.296, -0.118, -0.284, -0.115);
  stockShape.quadraticCurveTo(-0.185, -0.056, -0.048, -0.004);
  stockShape.closePath();
  root.add(new THREE.Mesh(makeProfileGeo(stockShape, 0.031, 0.0028, 0.0022, 2, 12), birchWoodMat));

  // Upper & lower steel mounting tangs + rivets joining stock to Type-3 receiver
  const topTang = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.017, 0.005, 0.068)), bluedSteelMat);
  topTang.position.set(0, 0.035, zS(-0.078));
  topTang.rotation.x = facingSign * 0.16;
  root.add(topTang);
  const botTang = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.005, 0.056)), bluedSteelMat);
  botTang.position.set(0, -0.012, zS(-0.074));
  botTang.rotation.x = facingSign * 0.36;
  root.add(botTang);

  // Curved steel buttplate + recessed cleaning kit trapdoor
  const plateShape = new THREE.Shape();
  plateShape.moveTo(-0.292, -0.005);
  plateShape.lineTo(-0.301, -0.012);
  plateShape.lineTo(-0.304, -0.11);
  plateShape.lineTo(-0.293, -0.117);
  plateShape.lineTo(-0.29, -0.106);
  plateShape.lineTo(-0.288, -0.018);
  plateShape.closePath();
  root.add(new THREE.Mesh(makeProfileGeo(plateShape, 0.032, 0.0014, 0.0012, 1, 8), bluedSteelMat));

  // Left-side rear steel sling loop
  const rearSwivel = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.011, 0.0024, 6, 12)),
    bluedSteelMat,
  );
  rearSwivel.rotation.y = Math.PI / 2;
  rearSwivel.position.set(-xR(0.019), -0.048, zS(-0.215));
  root.add(rearSwivel);

  // 2. Iconic Milled Type-3 AK-47 Steel Receiver + Signature Rectangular Lightening Cuts + Rivets
  const recShape = new THREE.Shape();
  recShape.moveTo(-0.048, 0.038);
  recShape.lineTo(0.184, 0.038);
  recShape.lineTo(0.184, 0.0);
  recShape.lineTo(0.168, -0.01);
  recShape.lineTo(0.088, -0.01);
  recShape.lineTo(0.074, -0.004);
  recShape.lineTo(-0.048, -0.004);
  recShape.closePath();
  root.add(new THREE.Mesh(makeProfileGeo(recShape, 0.035, 0.0014, 0.0012, 2, 8), milledRecMat));

  // Signature milled rectangular lightening cuts above the magazine well on BOTH flanks!
  const cutGeo = trackGeo(new THREE.BoxGeometry(0.004, 0.014, 0.068));
  for (const side of [-1, 1]) {
    const cut = new THREE.Mesh(cutGeo, bluedSteelMat);
    cut.position.set(side * 0.0176, 0.018, zS(0.122));
    root.add(cut);
  }
  // Trunnion steel rivets
  const rivetGeo = trackGeo(new THREE.CylinderGeometry(0.0026, 0.0026, 0.039, 8));
  rivetGeo.rotateZ(Math.PI / 2);
  for (const [ry, rz] of [
    [0.025, 0.162],
    [0.009, 0.17],
    [0.022, -0.034],
    [0.008, -0.028],
    [0.007, 0.026],
    [0.007, 0.056],
  ]) {
    const r = new THREE.Mesh(rivetGeo, chromeBoltMat);
    r.position.set(0, ry, zS(rz));
    root.add(r);
  }

  // Hollow stamped AK trigger guard + curved trigger + rocking paddle magazine release latch
  const tgShape = new THREE.Shape();
  tgShape.moveTo(0.078, -0.004);
  tgShape.lineTo(0.072, -0.038);
  tgShape.quadraticCurveTo(0.044, -0.042, 0.016, -0.036);
  tgShape.lineTo(0.008, -0.004);
  tgShape.closePath();
  const tgHole = new THREE.Path();
  tgHole.moveTo(0.07, -0.008);
  tgHole.lineTo(0.065, -0.032);
  tgHole.quadraticCurveTo(0.044, -0.035, 0.022, -0.031);
  tgHole.lineTo(0.016, -0.008);
  tgHole.closePath();
  tgShape.holes.push(tgHole);
  root.add(new THREE.Mesh(makeProfileGeo(tgShape, 0.014, 0.0009, 0.0008, 1, 8), bluedSteelMat));

  const akTrigger = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.005, 0.024, 0.007)),
    bluedSteelMat,
  );
  akTrigger.position.set(0, -0.02, zS(0.04));
  akTrigger.rotation.x = facingSign * -0.32;
  root.add(akTrigger);

  const magLatch = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.012, 0.024, 0.008)),
    bluedSteelMat,
  );
  magLatch.position.set(0, -0.021, zS(0.08));
  magLatch.rotation.x = facingSign * 0.22;
  root.add(magLatch);

  // Classic wide stamped Soviet AK-47 Right-Side Fire Selector / Dust Cover Lever (АВ / ОД)
  const selShape = new THREE.Shape();
  selShape.moveTo(-0.024, 0.009);
  selShape.lineTo(0.082, 0.021);
  selShape.lineTo(0.086, 0.007);
  selShape.lineTo(-0.02, -0.005);
  selShape.closePath();
  const selectorMesh = new THREE.Mesh(
    makeProfileGeo(selShape, 0.0038, 0.0006, 0.0005, 1, 6),
    bluedSteelMat,
  );
  selectorMesh.position.x = xR(0.0195);
  root.add(selectorMesh);

  const selectorPivot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0058, 0.0058, 0.0055, 10)),
    bluedSteelMat,
  );
  selectorPivot.rotation.z = Math.PI / 2;
  selectorPivot.position.set(xR(0.0205), 0.004, zS(-0.016));
  root.add(selectorPivot);

  const selectorTab = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0085, 0.005, 0.016)),
    bluedSteelMat,
  );
  selectorTab.position.set(xR(0.0235), 0.008, zS(0.068));
  root.add(selectorTab);

  // Slanted reddish-brown checkered Bakelite/Wood Pistol Grip with top steel collar ferrule
  const gripFerrule = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.03, 0.009, 0.044)),
    bluedSteelMat,
  );
  gripFerrule.position.set(0, -0.006, zS(-0.024));
  root.add(gripFerrule);

  const gripShape = new THREE.Shape();
  gripShape.moveTo(-0.002, -0.006);
  gripShape.lineTo(-0.028, -0.098);
  gripShape.lineTo(-0.066, -0.109);
  gripShape.quadraticCurveTo(-0.052, -0.058, -0.042, -0.006);
  gripShape.closePath();
  root.add(new THREE.Mesh(makeProfileGeo(gripShape, 0.026, 0.0024, 0.002, 2, 10), gripBakeliteMat));

  // 3. Stamped Thick Domed Steel Dust Cover (solid rear arch + asymmetric front arch leaving right ejection port authentically open!)
  const makeArchCrossGeo = (
    openRight: boolean,
    length: number,
    zStart: number,
  ): THREE.BufferGeometry => {
    const outerR = 0.0186;
    const innerR = 0.0154;
    const baseY = 0.036;
    const crownY = 0.056;
    const shape = new THREE.Shape();
    const steps = 10;
    if (!openRight) {
      // Closed full U-arch cross section
      shape.moveTo(-outerR, baseY);
      for (let i = 0; i <= steps; i++) {
        const a = Math.PI - (i / steps) * Math.PI;
        shape.lineTo(Math.cos(a) * outerR, baseY + Math.sin(a) * (crownY - baseY));
      }
      shape.lineTo(outerR, baseY);
      shape.lineTo(innerR, baseY);
      for (let i = steps; i >= 0; i--) {
        const a = Math.PI - (i / steps) * Math.PI;
        shape.lineTo(Math.cos(a) * innerR, baseY + Math.sin(a) * (crownY - baseY - 0.003));
      }
      shape.closePath();
    } else {
      // Open-right-side arch: full left flank curving over top crown, stopping above the right-side chrome bolt carrier!
      // 3P (+Z forward): left flank = +X (a=0), right ejection port = -X (a=PI -> open 0.68PI..PI)
      // 1P (-Z forward): left flank = -X (a=PI), right ejection port = +X (a=0 -> open 0..0.32PI)
      const a0 = facingSign > 0 ? Math.PI * 0.68 : Math.PI;
      const a1 = facingSign > 0 ? 0.0 : Math.PI * 0.32;
      shape.moveTo(Math.cos(a0) * outerR, baseY + Math.sin(a0) * (crownY - baseY));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const a = a0 + (a1 - a0) * t;
        shape.lineTo(Math.cos(a) * outerR, baseY + Math.sin(a) * (crownY - baseY));
      }
      for (let i = steps; i >= 0; i--) {
        const t = i / steps;
        const a = a0 + (a1 - a0) * t;
        shape.lineTo(Math.cos(a) * innerR, baseY + Math.sin(a) * (crownY - baseY - 0.003));
      }
      shape.closePath();
    }
    const geo = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: length,
        bevelEnabled: true,
        bevelThickness: 0.0008,
        bevelSize: 0.0006,
        bevelSegments: 1,
        curveSegments: 8,
      }),
    );
    if (facingSign > 0) {
      geo.translate(0, 0, zStart);
    } else {
      geo.translate(0, 0, -zStart - length);
    }
    return geo;
  };

  // Solid rear dust-cover shell (z = -0.048 to +0.056)
  const dustRear = new THREE.Mesh(makeArchCrossGeo(false, 0.104, -0.048), milledRecMat);
  root.add(dustRear);

  // Front arch over breech & bolt carrier (z = +0.056 to +0.148) with authentic open right ejection port
  const dustFront = new THREE.Mesh(makeArchCrossGeo(true, 0.092, 0.056), milledRecMat);
  root.add(dustFront);

  // Solid domed rear cap closing the back face of the dust cover (visible cleanly in 1P ADS!)
  const capShape = new THREE.Shape();
  capShape.moveTo(-0.0184, 0.036);
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI - (i / 10) * Math.PI;
    capShape.lineTo(Math.cos(a) * 0.0184, 0.036 + Math.sin(a) * 0.02);
  }
  capShape.closePath();
  const capGeo = trackGeo(
    new THREE.ExtrudeGeometry(capShape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.0008,
      bevelSize: 0.0006,
      bevelSegments: 1,
    }),
  );
  capGeo.translate(0, 0, facingSign > 0 ? -0.051 : 0.045);
  root.add(new THREE.Mesh(capGeo, milledRecMat));

  // Subtle stamped AK dust-cover center ridge & twin rear reinforcement ribs
  const topRidge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0085, 0.0032, 0.188)),
    bluedSteelMat,
  );
  topRidge.position.set(0, 0.0565, zS(0.05));
  root.add(topRidge);

  // Rear dust-cover takedown latch button protruding cleanly through rear cap slot
  const takedownBtn = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.011, 0.011, 0.016)),
    bluedSteelMat,
  );
  takedownBtn.position.set(0, 0.044, zS(-0.054));
  root.add(takedownBtn);

  // Dark recessed interior cavity behind the gleaming chrome bolt carrier inside the ejection port
  const ejectionPort = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.014, 0.017, 0.092)),
    darkSlotMat,
  );
  ejectionPort.position.set(xR(0.007), 0.042, zS(0.098));
  root.add(ejectionPort);

  // Gleaming Bare-Chrome Steel Reciprocating Bolt Carrier + Hooked Upward-Curved AK Charging Handle
  const boltGroup = new THREE.Group();
  boltGroup.position.set(xR(0.015), 0.042, zS(0.095));
  const boltBodyGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.072, 10));
  boltBodyGeo.rotateX(Math.PI / 2);
  const boltBody = new THREE.Mesh(boltBodyGeo, chromeBoltMat);
  boltBody.position.set(0, 0, zS(-0.01));
  boltGroup.add(boltBody);

  const chargeStem = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.026, 0.0085, 0.013)),
    chromeBoltMat,
  );
  chargeStem.position.set(xR(0.015), -0.001, zS(0.018));
  boltGroup.add(chargeStem);

  const chargeHook = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.012, 0.017, 0.014)),
    chromeBoltMat,
  );
  chargeHook.position.set(xR(0.025), 0.007, zS(0.018));
  boltGroup.add(chargeHook);
  root.add(boltGroup);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(xR(0.032), 0.044, zS(0.085));
  root.add(ejectAnchor);

  // 4. Separate Rock-and-Lock Curved 30-Round 7.62×39mm Ribbed Steel Banana Magazine!
  // Pivoted directly at the front receiver locking lug so reload animation authentically rocks it forward & out!
  const magGroup = new THREE.Group();
  magGroup.position.set(0, -0.01, zS(0.152));
  const magShape = new THREE.Shape();
  magShape.moveTo(-0.064, 0.008);
  magShape.lineTo(0.002, 0.008);
  // Iconic sweeping 7.62×39mm banana curve
  magShape.quadraticCurveTo(0.026, -0.088, 0.086, -0.172);
  magShape.lineTo(0.03, -0.194);
  magShape.quadraticCurveTo(-0.03, -0.105, -0.064, 0.008);
  magShape.closePath();
  magGroup.add(new THREE.Mesh(makeProfileGeo(magShape, 0.025, 0.0012, 0.001, 1, 14), magSteelMat));

  // Signature stamped horizontal reinforcement ribs following the banana arc on BOTH flanks
  const ribStripGeo = trackGeo(new THREE.BoxGeometry(0.028, 0.0055, 0.056));
  for (let i = 0; i < 6; i++) {
    const t = (i + 1) / 7;
    const rib = new THREE.Mesh(ribStripGeo, magRibMat);
    rib.position.set(0, -0.018 - t * 0.145, zS(-0.024 + t * t * 0.072));
    rib.rotation.x = facingSign * (-0.12 - t * 0.42);
    magGroup.add(rib);
  }
  // Angled reinforced steel floorplate
  const floorPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.029, 0.009, 0.066)),
    bluedSteelMat,
  );
  floorPlate.position.set(0, -0.184, zS(0.058));
  floorPlate.rotation.x = facingSign * -0.44;
  magGroup.add(floorPlate);
  mergeStaticMeshesByMaterial(boltGroup, { trackGeo });
  mergeStaticMeshesByMaterial(magGroup, { trackGeo });
  root.add(magGroup);

  // 5. Elevated Sloped Rear Tangent Sight Block + Notched Open Iron Sight Leaf (crisp ADS!)
  const rsbShape = new THREE.Shape();
  rsbShape.moveTo(0.146, 0.038);
  rsbShape.lineTo(0.205, 0.038);
  rsbShape.lineTo(0.205, 0.063);
  rsbShape.lineTo(0.156, 0.068);
  rsbShape.lineTo(0.146, 0.054);
  rsbShape.closePath();
  root.add(new THREE.Mesh(makeProfileGeo(rsbShape, 0.026, 0.0012, 0.001, 1, 8), bluedSteelMat));

  // Twin side walls forming an authentic crisp U-notch rear sight leaf at Y = 0.069
  const rearWallGeo = trackGeo(new THREE.BoxGeometry(0.0085, 0.012, 0.012));
  for (const side of [-1, 1]) {
    const rw = new THREE.Mesh(rearWallGeo, bluedSteelMat);
    rw.position.set(side * 0.0072, 0.069, zS(0.158));
    root.add(rw);
  }

  // 6. Iconic Two-Piece Russian Birch Wood Handguard (Bulged Vented Lower + Curved Upper)
  const lowerHgGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.034, 0.168));
  const lowerHg = new THREE.Mesh(lowerHgGeo, birchWoodMat);
  lowerHg.position.set(0, 0.016, zS(0.278));
  root.add(lowerHg);

  // Palm-swell side bulges & dark cooling slots on both flanks of lower handguard
  const swellGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.158, 10));
  swellGeo.rotateX(Math.PI / 2);
  const slotGeo = trackGeo(new THREE.BoxGeometry(0.005, 0.0045, 0.036));
  for (const side of [-1, 1]) {
    const swell = new THREE.Mesh(swellGeo, birchWoodMat);
    swell.position.set(side * 0.016, 0.016, zS(0.278));
    swell.scale.set(0.55, 1.0, 1);
    root.add(swell);
    for (const sz of [0.242, 0.304]) {
      const vent = new THREE.Mesh(slotGeo, darkSlotMat);
      vent.position.set(side * 0.0225, 0.024, zS(sz));
      root.add(vent);
    }
  }

  // Curved upper wooden gas-tube handguard wrapped between dark steel retainer rings
  const upperHgGeo = trackGeo(new THREE.CylinderGeometry(0.0145, 0.015, 0.146, 12));
  upperHgGeo.rotateX(Math.PI / 2);
  const upperHg = new THREE.Mesh(upperHgGeo, darkWoodMat);
  upperHg.position.set(0, 0.048, zS(0.278));
  root.add(upperHg);

  // Front handguard stamped steel retainer cap + sling loop + upper gas-tube ferrule bands
  const retainerCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.039, 0.056, 0.014)),
    bluedSteelMat,
  );
  retainerCap.position.set(0, 0.028, zS(0.365));
  root.add(retainerCap);

  const upperRearBand = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0162, 0.0162, 0.014, 12)),
    bluedSteelMat,
  );
  upperRearBand.rotation.x = Math.PI / 2;
  upperRearBand.position.set(0, 0.048, zS(0.205));
  root.add(upperRearBand);

  const upperFrontBand = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0162, 0.0162, 0.014, 12)),
    bluedSteelMat,
  );
  upperFrontBand.rotation.x = Math.PI / 2;
  upperFrontBand.position.set(0, 0.048, zS(0.354));
  root.add(upperFrontBand);

  const frontSwivel = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.01, 0.0022, 6, 10)),
    bluedSteelMat,
  );
  frontSwivel.rotation.y = Math.PI / 2;
  frontSwivel.position.set(-xR(0.022), 0.012, zS(0.365));
  root.add(frontSwivel);

  // 7. Exposed Steel Gas Tube, 45° Angled Gas Block, Chrome-Lined Barrel & Cleaning Rod
  const gasTubeGeo = trackGeo(new THREE.CylinderGeometry(0.0108, 0.0108, 0.095, 10));
  gasTubeGeo.rotateX(Math.PI / 2);
  const gasTube = new THREE.Mesh(gasTubeGeo, bluedSteelMat);
  gasTube.position.set(0, 0.048, zS(0.405));
  root.add(gasTube);

  const gasBlockShape = new THREE.Shape();
  gasBlockShape.moveTo(0.422, 0.016);
  gasBlockShape.lineTo(0.456, 0.016);
  gasBlockShape.lineTo(0.464, 0.058);
  gasBlockShape.lineTo(0.442, 0.058);
  gasBlockShape.closePath();
  root.add(new THREE.Mesh(makeProfileGeo(gasBlockShape, 0.02, 0.001, 0.0008, 1, 6), bluedSteelMat));

  // Heavy exposed barrel running from receiver to muzzle
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.0085, 0.0095, 0.45, 12));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, bluedSteelMat);
  barrel.position.set(0, 0.025, zS(0.415));
  root.add(barrel);

  // Iconic steel cleaning rod running underneath the barrel back into handguard!
  const rodGeo = trackGeo(new THREE.CylinderGeometry(0.0028, 0.0028, 0.25, 8));
  rodGeo.rotateX(Math.PI / 2);
  const cleaningRod = new THREE.Mesh(rodGeo, bluedSteelMat);
  cleaningRod.position.set(0, 0.008, zS(0.478));
  root.add(cleaningRod);

  const rodTip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0046, 0.0038, 0.012, 8)),
    bluedSteelMat,
  );
  rodTip.rotation.x = Math.PI / 2;
  rodTip.position.set(0, 0.008, zS(0.602));
  root.add(rodTip);

  // 8. Signature Tall Swept A-Frame Front Sight Tower + Protective Ears + Steel Post (ADS aligned!)
  const fstShape = new THREE.Shape();
  fstShape.moveTo(0.562, 0.008);
  fstShape.lineTo(0.598, 0.008);
  fstShape.lineTo(0.594, 0.068);
  fstShape.lineTo(0.576, 0.068);
  fstShape.closePath();
  root.add(new THREE.Mesh(makeProfileGeo(fstShape, 0.016, 0.001, 0.0008, 1, 6), bluedSteelMat));

  // Protective semicircular AK-47 front sight ears (wide open top arch so sight picture is super crisp!)
  const earGeo = trackGeo(new THREE.BoxGeometry(0.0028, 0.024, 0.014));
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, bluedSteelMat);
    ear.position.set(side * 0.0085, 0.074, zS(0.585));
    ear.rotation.z = side * 0.16;
    root.add(ear);
  }
  const frontPost = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0026, 0.016, 0.003)),
    bluedSteelMat,
  );
  frontPost.position.set(0, 0.071, zS(0.585));
  root.add(frontPost);

  // 9. Iconic 45° Slanted Soviet Muzzle Brake / Compensator + Dark Bore + Anchor + Flash
  const compBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0112, 0.0112, 0.032, 12)),
    bluedSteelMat,
  );
  compBase.rotation.x = Math.PI / 2;
  compBase.position.set(0, 0.025, zS(0.648));
  root.add(compBase);

  const slantTip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.019, 0.014, 0.024)),
    bluedSteelMat,
  );
  slantTip.position.set(0, 0.02, zS(0.668));
  slantTip.rotation.x = facingSign * -0.52;
  root.add(slantTip);

  const muzzleBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.006, 10)), darkSlotMat);
  muzzleBore.rotation.y = facingSign < 0 ? Math.PI : 0;
  muzzleBore.position.set(0, 0.025, zS(0.666));
  root.add(muzzleBore);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.025, zS(0.684));
  root.add(muzzleAnchor);

  const flashGeo = trackGeo(
    new THREE.ConeGeometry(firstPerson ? 0.13 : 0.155, firstPerson ? 0.42 : 0.56, 7),
  );
  flashGeo.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, muzzleMat);
  muzzleFlash.position.set(0, 0.025, zS(firstPerson ? 0.8 : 0.86));
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { boltGroup, magGroup, muzzleAnchor, ejectAnchor, muzzleFlash };
}

/**
 * Museum-grade Ming Dynasty Bronze Hand-Cannon (大明青銅火銃 / 喇叭口黑火藥重銃) Assembly.
 * Features dark lacquered walnut tiller stock with brass butt-cap, cast verdigris-patinated
 * bronze barrel with 3 bamboo-node brass reinforcing rings (竹節箍), flared trumpet bell muzzle,
 * recessed touch-hole (火門) with glowing burning matchcord ember, and fiery wide blast cone.
 */
function populateHuochongAssembly(
  root: THREE.Group,
  facingSign: 1 | -1,
  firstPerson: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): {
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const zS = (s: number) => facingSign * s;
  const xR = (off: number) => -facingSign * off;

  const walnutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b2a14,
      roughness: 0.72,
      metalness: 0.06,
    }),
  );
  const bronzeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7d6237,
      roughness: 0.36,
      metalness: 0.76,
    }),
  );
  const brassBandMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4a348,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );
  const darkBoreMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x0b0805 }));
  const emberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff9f2e,
      emissive: new THREE.Color(0xff5b12),
      emissiveIntensity: 2.2,
      roughness: 0.4,
    }),
  );

  // Dark walnut tiller stock (木托) with curved butt and brass end-cap
  const stockGeo = trackGeo(new THREE.BoxGeometry(0.044, 0.064, 0.38));
  const stock = new THREE.Mesh(stockGeo, walnutMat);
  stock.position.set(0, -0.02, zS(-0.08));
  stock.rotation.x = facingSign * -0.14;
  root.add(stock);

  const buttCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.068, 0.028)), brassBandMat);
  buttCap.position.set(0, -0.046, zS(-0.27));
  buttCap.rotation.x = facingSign * -0.14;
  root.add(buttCap);

  // Heavy bronze hand-cannon chamber & tapered barrel (青銅銃管)
  const chamberGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.04, 0.22, 12));
  chamberGeo.rotateX(Math.PI / 2);
  const chamber = new THREE.Mesh(chamberGeo, bronzeMat);
  chamber.position.set(0, 0.026, zS(0.14));
  root.add(chamber);

  const tubeGeo = trackGeo(new THREE.CylinderGeometry(0.031, 0.036, 0.26, 12));
  tubeGeo.rotateX(Math.PI / 2);
  const tube = new THREE.Mesh(tubeGeo, bronzeMat);
  tube.position.set(0, 0.026, zS(0.36));
  root.add(tube);

  // Flared iconic trumpet bell muzzle (喇叭口)
  const bellGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.031, 0.14, 14));
  bellGeo.rotateX(Math.PI / 2);
  const bell = new THREE.Mesh(bellGeo, bronzeMat);
  bell.position.set(0, 0.026, zS(0.54));
  root.add(bell);

  const bellLipGeo = trackGeo(new THREE.TorusGeometry(0.055, 0.007, 6, 14));
  const bellLip = new THREE.Mesh(bellLipGeo, brassBandMat);
  bellLip.position.set(0, 0.026, zS(0.608));
  root.add(bellLip);

  const boreDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.048, 12)), darkBoreMat);
  boreDisc.rotation.y = facingSign < 0 ? Math.PI : 0;
  boreDisc.position.set(0, 0.026, zS(0.611));
  root.add(boreDisc);

  // 3 Raised bamboo-node brass reinforcing rings (竹節箍)
  const ringGeo = trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.02, 12));
  ringGeo.rotateX(Math.PI / 2);
  for (const rz of [0.1, 0.26, 0.42]) {
    const ring = new THREE.Mesh(ringGeo, brassBandMat);
    ring.position.set(0, 0.026, zS(rz));
    ring.scale.set(rz > 0.35 ? 0.92 : 1.0, rz > 0.35 ? 0.92 : 1.0, 1);
    root.add(ring);
  }

  // Touch-hole ignition port (火門) + glowing burning matchcord ember!
  const touchHole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 8)),
    brassBandMat,
  );
  touchHole.position.set(xR(0.018), 0.062, zS(0.14));
  root.add(touchHole);

  const ember = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.013, 8, 8)), emberMat);
  ember.position.set(xR(0.022), 0.074, zS(0.14));
  root.add(ember);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.026, zS(0.635));
  root.add(muzzleAnchor);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(xR(0.04), 0.072, zS(0.14));
  root.add(ejectAnchor);

  // Huge fiery black-powder trumpet blast cone!
  const flashGeo = trackGeo(
    new THREE.ConeGeometry(firstPerson ? 0.26 : 0.32, firstPerson ? 0.62 : 0.78, 8),
  );
  flashGeo.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, muzzleMat);
  muzzleFlash.position.set(0, 0.026, zS(firstPerson ? 0.88 : 0.96));
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { muzzleAnchor, ejectAnchor, muzzleFlash };
}

let _cachedDeagleSteelTex: THREE.CanvasTexture | null = null;
function getDesertEagleSteelTex(): THREE.CanvasTexture {
  if (_cachedDeagleSteelTex) return _cachedDeagleSteelTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Hard-chrome satin stainless reflection gradient matching bright studio photo finish
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0.0, '#eef3f8');
    grad.addColorStop(0.16, '#cfd7e2');
    grad.addColorStop(0.32, '#f4f7fb');
    grad.addColorStop(0.54, '#bac4d2');
    grad.addColorStop(0.78, '#d9e1ea');
    grad.addColorStop(1.0, '#828e9f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);
    // Ultra-fine brushed stainless micro grain
    for (let y = 0; y < 128; y++) {
      const seed = Math.sin(y * 12.9898) * 43758.5453;
      const frac = seed - Math.floor(seed);
      ctx.fillStyle =
        frac > 0.5
          ? `rgba(255, 255, 255, ${(0.03 + frac * 0.06).toFixed(3)})`
          : `rgba(42, 50, 62, ${(0.02 + (1 - frac) * 0.05).toFixed(3)})`;
      ctx.fillRect(0, y, 512, 1);
    }
    // Crisp horizontal sheen variation across the flat milled flank
    const sheen = ctx.createLinearGradient(0, 0, 512, 0);
    sheen.addColorStop(0.0, 'rgba(38,46,58,0.12)');
    sheen.addColorStop(0.24, 'rgba(255,255,255,0.18)');
    sheen.addColorStop(0.52, 'rgba(42,48,58,0.06)');
    sheen.addColorStop(0.78, 'rgba(255,255,255,0.20)');
    sheen.addColorStop(1.0, 'rgba(32,38,48,0.14)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 512, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  _cachedDeagleSteelTex = tex;
  return tex;
}

let _cachedDeagleGripTex: THREE.CanvasTexture | null = null;
function getDesertEagleGripTex(): THREE.CanvasTexture {
  if (_cachedDeagleGripTex) return _cachedDeagleGripTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#181a1e';
    ctx.fillRect(0, 0, 128, 128);
    // Dense pebbled/stippled black rubber texture matching IMI Desert Eagle wrap-around grip
    for (let i = 0; i < 1900; i++) {
      const s1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
      const s2 = Math.sin(i * 78.233 + 4.56) * 24634.6345;
      const f1 = s1 - Math.floor(s1);
      const f2 = s2 - Math.floor(s2);
      const x = f1 * 128;
      const y = f2 * 128;
      const r = 0.8 + f1 * 1.1;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(66, 70, 76, 0.52)' : 'rgba(6, 7, 9, 0.82)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _cachedDeagleGripTex = tex;
  return tex;
}

let _cachedDeagleEmblemTex: THREE.CanvasTexture | null = null;
function getDesertEagleEmblemTex(): THREE.CanvasTexture {
  if (_cachedDeagleEmblemTex) return _cachedDeagleEmblemTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = '#15171b';
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b4048';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#2c3037';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(64, 64, 41, 0, Math.PI * 2);
    ctx.stroke();
    // Stylized embossed black olive-branch/eagle crest inside circular medallion
    ctx.strokeStyle = '#474d57';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(46, 86);
    ctx.quadraticCurveTo(64, 52, 82, 38);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const ly = 78 - i * 10;
      const lx = 51 + i * 7;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - 11, ly - 9);
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 11, ly - 6);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _cachedDeagleEmblemTex = tex;
  return tex;
}

let _cachedDeagleMarkTex: THREE.CanvasTexture | null = null;
function getDesertEagleMarkTex(): THREE.CanvasTexture {
  if (_cachedDeagleMarkTex) return _cachedDeagleMarkTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 80);
    // Subtle embossed highlight behind dark stamped IMI rollmark letters
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 21px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText('DESERT EAGLE .50AE PISTOL', 256, 27);
    ctx.fillText('ISRAEL MILITARY INDUSTRIES LTD.(I.M.I)', 256, 54);
    ctx.fillStyle = 'rgba(34, 40, 50, 0.80)';
    ctx.fillText('DESERT EAGLE .50AE PISTOL', 255, 26);
    ctx.fillText('ISRAEL MILITARY INDUSTRIES LTD.(I.M.I)', 255, 53);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _cachedDeagleMarkTex = tex;
  return tex;
}

/**
 * Hard-Chrome IMI Desert Eagle .50 AE (matched closely to the classic IMI reference profile):
 * - Mirror-satin hard-chrome stainless steel frame, stepped lower flank rail & rear slide
 * - Backward-slanted front muzzle prow meeting flat dust cover & deep concave curve into
 *   a squared-off vertical-front combat trigger guard
 * - Long swept upturned chrome beavertail + exposed curved solid chrome hammer spur
 * - Matte-black pebbled wrap-around rubber grip showing exposed chrome frontstrap & heel rim,
 *   plus matte-black circular embossed IMI crest medallions (both flanks)
 * - Fixed triangular upper barrel shroud with elongated semicircular-ended concave upper flute,
 *   integral top rail cross-slots, matte-black triangular front sight & recessed .50 AE bore
 * - Exact 2-line stamped rollmark: DESERT EAGLE .50AE PISTOL / ISRAEL MILITARY INDUSTRIES LTD.(I.M.I)
 * - Exposed polished round barrel chamber hood between fixed barrel and reciprocating rear slide
 * - 8 slanted top-forward cocking serrations, large round chrome ambidextrous safety drum with
 *   slotted pivot screw, serrated paddle lever & crimson red dot, and matte-black dovetail rear sight
 */
function populateDesertEagleAssembly(
  root: THREE.Group,
  facingSign: 1 | -1,
  firstPerson: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): {
  slideGroup: THREE.Group;
  magGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const zS = (z: number) => z * facingSign;
  const xR = (x: number) => -facingSign * x; // true right side of weapon in BOTH 1P & 3P

  const makeSideGeo = (
    shape: THREE.Shape,
    depth: number,
    bevelThickness = 0.0014,
    bevelSize = 0.0011,
    bevelSegments = 2,
    curveSegments = 12,
  ): THREE.BufferGeometry => {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments,
      curveSegments,
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.rotateY(facingSign > 0 ? -Math.PI / 2 : Math.PI / 2);
    return trackGeo(geo);
  };

  const makeCrossGeo = (
    shape: THREE.Shape,
    length: number,
    zStart: number,
    bevelThickness = 0.0015,
    bevelSize = 0.0009,
    bevelSegments = 2,
  ): THREE.BufferGeometry => {
    const geo = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: length,
        bevelEnabled: true,
        bevelThickness,
        bevelSize,
        bevelSegments,
        curveSegments: 8,
      }),
    );
    geo.translate(0, 0, facingSign > 0 ? zStart : -zStart - length);
    return geo;
  };

  const steelTex = getDesertEagleSteelTex();
  const gripTex = getDesertEagleGripTex();
  const markTex = getDesertEagleMarkTex();
  const emblemTex = getDesertEagleEmblemTex();

  // Hard-chrome satin stainless steel palette (keepChrome preserves gleaming reflections even under aggressive scene optimization!)
  const chromeMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xdce4ee,
      map: steelTex,
      specular: 0xffffff,
      shininess: 142,
      emissive: 0x0b0e13,
      userData: { keepChrome: true },
    }),
  );
  const chromeBrightMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xcdd6e1,
      specular: 0xf6f9ff,
      shininess: 168,
      emissive: 0x040608,
      userData: { keepChrome: true },
    }),
  );
  const chromeShadowMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x768292,
      specular: 0xe3ecf7,
      shininess: 112,
      userData: { keepChrome: true },
    }),
  );
  const matteBlackMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x15171b,
    }),
  );
  const brassRoundMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xc9a34c,
      specular: 0xffeaa2,
      shininess: 110,
    }),
  );
  const gripRubberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x1d2025,
      map: gripTex,
    }),
  );
  const markDecalMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: markTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const emblemDecalMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: emblemTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const boreMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x07080a }));
  const redDotMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xc92620 }));
  const whiteDotMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf2fff8 }));

  // 1. Continuous Hard-Chrome Lower Frame + Backward-Slanted Muzzle Prow + Squared Combat Trigger Guard + Upturned Beavertail
  const frameShape = new THREE.Shape();
  frameShape.moveTo(-0.056, 0.022); // rear top rail under slide
  frameShape.lineTo(0.228, 0.022); // full-length horizontal rail forward to muzzle
  frameShape.lineTo(0.226, 0.015);
  frameShape.lineTo(0.214, 0.001); // iconic backward-sloping under-muzzle prow!
  frameShape.lineTo(0.118, 0.001); // flat dust cover underside
  frameShape.quadraticCurveTo(0.098, 0.001, 0.092, -0.009); // crisp concave swoop down into trigger guard
  frameShape.lineTo(0.088, -0.038); // squared vertical front wall of trigger guard
  frameShape.quadraticCurveTo(0.087, -0.042, 0.081, -0.042);
  frameShape.lineTo(0.036, -0.04); // flat lower guard rail
  frameShape.quadraticCurveTo(0.022, -0.042, 0.016, -0.053); // smooth rear transition to grip frontstrap
  frameShape.lineTo(0.003, -0.114); // crisp ~16° grip frontstrap (visible chrome rim!)
  frameShape.lineTo(-0.003, -0.123); // flared chrome bottom magwell heel rim
  frameShape.lineTo(-0.068, -0.123);
  frameShape.quadraticCurveTo(-0.056, -0.062, -0.048, -0.014); // rear backstrap
  frameShape.quadraticCurveTo(-0.056, 0.004, -0.078, 0.01); // long upturned chrome beavertail!
  frameShape.quadraticCurveTo(-0.066, 0.022, -0.056, 0.022);
  frameShape.closePath();

  const tgHole = new THREE.Path();
  tgHole.moveTo(0.081, -0.004);
  tgHole.lineTo(0.079, -0.033);
  tgHole.quadraticCurveTo(0.077, -0.036, 0.071, -0.036);
  tgHole.lineTo(0.039, -0.034);
  tgHole.quadraticCurveTo(0.03, -0.026, 0.032, -0.004);
  tgHole.closePath();
  frameShape.holes.push(tgHole);

  root.add(new THREE.Mesh(makeSideGeo(frameShape, 0.03, 0.0022, 0.0014, 2, 12), chromeMat));

  // Stepped full-length horizontal side flank rail (signature Desert Eagle mid-step bearing the IMI rollmark!)
  const midRailGeo = trackGeo(new THREE.BoxGeometry(0.0365, 0.019, 0.242));
  const midRail = new THREE.Mesh(midRailGeo, chromeMat);
  midRail.position.set(0, 0.03, zS(0.106));
  root.add(midRail);

  // Subtle recessed recoil-rod cap at the front chin face (flush flat muzzle underside, no protruding lower tube)
  const guideRodCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0056, 0.0056, 0.005, 12)),
    chromeShadowMat,
  );
  guideRodCap.rotation.x = Math.PI / 2;
  guideRodCap.position.set(0, 0.011, zS(0.22));
  root.add(guideRodCap);

  // Thin curved bright-chrome combat trigger
  const trigShape = new THREE.Shape();
  trigShape.moveTo(0.052, -0.001);
  trigShape.quadraticCurveTo(0.041, -0.018, 0.048, -0.032);
  trigShape.lineTo(0.054, -0.031);
  trigShape.quadraticCurveTo(0.049, -0.017, 0.059, -0.001);
  trigShape.closePath();
  root.add(new THREE.Mesh(makeSideGeo(trigShape, 0.007, 0.0007, 0.0005, 1, 10), chromeBrightMat));

  // Bright-chrome frame controls (matching reference photo!)
  // 1) Round takedown pin above front of trigger guard
  const tdPin = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0056, 0.0056, 0.038, 12)),
    chromeBrightMat,
  );
  tdPin.rotation.z = Math.PI / 2;
  tdPin.position.set(0, 0.011, zS(0.072));
  root.add(tdPin);
  // 2) Extended ribbed chrome slide-stop lever (both sides read cleanly in 3/4 view)
  const slideStopBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0046, 0.007, 0.035)),
    chromeBrightMat,
  );
  slideStopBase.position.set(-xR(0.019), 0.014, zS(0.025));
  root.add(slideStopBase);
  const slideStopTip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0048, 0.0052, 0.018)),
    chromeShadowMat,
  );
  slideStopTip.position.set(-xR(0.02), 0.0145, zS(0.014));
  root.add(slideStopTip);
  // 3) Round chrome mag release button at rear bottom corner of trigger guard
  const magBtn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0046, 0.0046, 0.0055, 10)),
    chromeBrightMat,
  );
  magBtn.rotation.z = Math.PI / 2;
  magBtn.position.set(-xR(0.0185), -0.034, zS(0.026));
  root.add(magBtn);

  // 2. Matte-Black Pebbled Wrap-Around Rubber Grip (leaving chrome frontstrap & heel rim clearly exposed!)
  const gripShape = new THREE.Shape();
  gripShape.moveTo(0.014, -0.044);
  gripShape.lineTo(-0.002, -0.112); // stops just inside chrome frontstrap edge
  gripShape.lineTo(-0.061, -0.112); // stops just above chrome heel lip
  gripShape.quadraticCurveTo(-0.071, -0.095, -0.056, -0.046); // ergonomic wrap-around swell
  gripShape.quadraticCurveTo(-0.048, -0.02, -0.044, -0.004);
  gripShape.lineTo(-0.022, -0.003);
  gripShape.quadraticCurveTo(-0.008, -0.012, 0.014, -0.044);
  gripShape.closePath();
  root.add(new THREE.Mesh(makeSideGeo(gripShape, 0.0345, 0.0038, 0.0024, 2, 10), gripRubberMat));

  // Matte-black embossed circular IMI crest medallions flush on BOTH grip flanks (NOT bright silver!)
  const embGeo = trackGeo(new THREE.PlaneGeometry(0.023, 0.023));
  const rEmb = new THREE.Mesh(embGeo, emblemDecalMat);
  rEmb.position.set(xR(0.0216), -0.064, zS(-0.026));
  rEmb.rotation.y = facingSign > 0 ? -Math.PI / 2 : Math.PI / 2;
  root.add(rEmb);
  const lEmb = new THREE.Mesh(embGeo, emblemDecalMat);
  lEmb.position.set(-xR(0.0216), -0.064, zS(-0.026));
  lEmb.rotation.y = facingSign > 0 ? Math.PI / 2 : -Math.PI / 2;
  root.add(lEmb);

  // Exposed sleek solid hard-chrome combat hammer spur peeking cleanly above the beavertail
  const hamShape = new THREE.Shape();
  hamShape.moveTo(-0.044, 0.02);
  hamShape.lineTo(-0.068, 0.047);
  hamShape.quadraticCurveTo(-0.074, 0.046, -0.069, 0.036);
  hamShape.quadraticCurveTo(-0.06, 0.022, -0.049, 0.016);
  hamShape.closePath();
  root.add(new THREE.Mesh(makeSideGeo(hamShape, 0.0082, 0.0008, 0.0005, 1, 8), chromeBrightMat));

  // 3. Heavy Fixed Triangular Upper Barrel Shroud + Concave Semicircular Flute + Integral Top Rail + Black Front Sight
  const barrelCross = new THREE.Shape();
  barrelCross.moveTo(-0.0185, 0.037);
  barrelCross.lineTo(0.0185, 0.037);
  barrelCross.lineTo(0.0185, 0.044);
  barrelCross.lineTo(0.0124, 0.059);
  barrelCross.lineTo(0.0126, 0.064); // integral flat top Weaver rail
  barrelCross.lineTo(-0.0126, 0.064);
  barrelCross.lineTo(-0.0124, 0.059);
  barrelCross.lineTo(-0.0185, 0.044);
  barrelCross.closePath();
  root.add(new THREE.Mesh(makeCrossGeo(barrelCross, 0.16, 0.068, 0.0018, 0.0009, 2), chromeMat));

  // Elongated dark-chrome concave side flute running cleanly along the upper barrel flank with rounded rear end!
  const fluteCapGeo = trackGeo(new THREE.CylinderGeometry(0.0046, 0.0046, 0.0022, 10));
  fluteCapGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const fluteBar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.002, 0.0092, 0.12)),
      chromeShadowMat,
    );
    fluteBar.position.set(side * 0.0156, 0.0525, zS(0.165));
    fluteBar.rotation.z = side * 0.34;
    root.add(fluteBar);
    const fluteCap = new THREE.Mesh(fluteCapGeo, chromeShadowMat);
    fluteCap.position.set(side * 0.0156, 0.0525, zS(0.105));
    fluteCap.rotation.z = side * 0.34;
    root.add(fluteCap);
  }

  // Exact 2-line stamped IMI rollmark decals flush on the flat stepped mid-rail flanks!
  const decalGeo = trackGeo(new THREE.PlaneGeometry(0.142, 0.019));
  const rDecal = new THREE.Mesh(decalGeo, markDecalMat);
  rDecal.position.set(xR(0.0196), 0.0305, zS(0.128));
  rDecal.rotation.y = facingSign > 0 ? -Math.PI / 2 : Math.PI / 2;
  root.add(rDecal);
  const lDecal = new THREE.Mesh(decalGeo, markDecalMat);
  lDecal.position.set(-xR(0.0196), 0.0305, zS(0.128));
  lDecal.rotation.y = facingSign > 0 ? Math.PI / 2 : -Math.PI / 2;
  root.add(lDecal);

  // Clean recessed Weaver top rail cross-slots (2 crisp notches matching the IMI barrel photo)
  const slotGeo = trackGeo(new THREE.BoxGeometry(0.025, 0.0024, 0.0075));
  for (const sz of [0.118, 0.168]) {
    const slot = new THREE.Mesh(slotGeo, chromeShadowMat);
    slot.position.set(0, 0.0642, zS(sz));
    root.add(slot);
  }

  // Deep recessed circular muzzle barrel crown & hollow .50 AE round bore tube (sits cleanly past ExtrudeGeometry bevel at 0.2298)
  const crownRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.0112, 0.0028, 10, 20)),
    chromeBrightMat,
  );
  crownRing.position.set(0, 0.044, zS(0.2305));
  root.add(crownRing);
  const innerTube = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0102, 0.0102, 0.005, 16, 1, true)),
    chromeShadowMat,
  );
  innerTube.rotation.x = Math.PI / 2;
  innerTube.position.set(0, 0.044, zS(0.2295));
  root.add(innerTube);
  const bore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0098, 16)), boreMat);
  bore.rotation.y = facingSign < 0 ? Math.PI : 0;
  bore.position.set(0, 0.044, zS(0.2316));
  root.add(bore);

  // Low-profile matte-black triangular combat front sight
  const fSightShape = new THREE.Shape();
  fSightShape.moveTo(0.204, 0.063);
  fSightShape.lineTo(0.224, 0.063);
  fSightShape.lineTo(0.22, 0.073);
  fSightShape.lineTo(0.214, 0.073);
  fSightShape.lineTo(0.204, 0.065);
  fSightShape.closePath();
  root.add(new THREE.Mesh(makeSideGeo(fSightShape, 0.0066, 0.0005, 0.0004, 1, 6), matteBlackMat));
  const frontDot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0034, 0.0034, 0.002)),
    whiteDotMat,
  );
  frontDot.position.set(0, 0.069, zS(0.213));
  root.add(frontDot);

  // Stationary inner steel breech chamber tucked strictly inside the closed flat slide at rest;
  // revealed cleanly inside the split gap ONLY when the slide blows back 0.072m during firing!
  const chamberBlock = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.0175, 0.05)),
    chromeShadowMat,
  );
  chamberBlock.position.set(0, 0.044, zS(0.043));
  root.add(chamberBlock);
  const chamberTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0185, 0.005, 0.046)),
    chromeMat,
  );
  chamberTop.position.set(0, 0.0525, zS(0.044));
  root.add(chamberTop);
  const ejectGap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.002, 0.011, 0.04)),
    boreMat,
  );
  ejectGap.position.set(xR(0.0112), 0.0465, zS(0.043));
  root.add(ejectGap);

  // Gleaming .50 AE brass cartridge rim hidden inside the breech until the slide kicks back!
  const brassRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.018, 10)),
    brassRoundMat,
  );
  brassRim.rotation.x = Math.PI / 2;
  brassRim.position.set(xR(0.0068), 0.0465, zS(0.032));
  root.add(brassRim);

  // 4. Flat Continuous Hard-Chrome Reciprocating Slide (flush with barrel when idle; separates backward on fire!)
  const slideGroup = new THREE.Group();
  slideGroup.position.set(0, 0.039, zS(0.012));

  // Cross-section matched exactly to barrelCross (y local +0.025 => world +0.064 flat top rail, meeting barrel at z=0.0662)
  const slideCross = new THREE.Shape();
  slideCross.moveTo(-0.0185, -0.017);
  slideCross.lineTo(0.0185, -0.017);
  slideCross.lineTo(0.0185, 0.005);
  slideCross.lineTo(0.0124, 0.02);
  slideCross.lineTo(0.0126, 0.025);
  slideCross.lineTo(-0.0126, 0.025);
  slideCross.lineTo(-0.0124, 0.02);
  slideCross.lineTo(-0.0185, 0.005);
  slideCross.closePath();
  slideGroup.add(new THREE.Mesh(makeCrossGeo(slideCross, 0.116, -0.062, 0.0014, 0.0009, 2), chromeMat));

  // 8 crisp slanted rear cocking serrations leaning top-forward toward the muzzle (exact right-hand rule sign!)
  const serrGeo = trackGeo(new THREE.BoxGeometry(0.002, 0.024, 0.0023));
  for (const side of [-1, 1]) {
    for (let s = 0; s < 8; s++) {
      const serr = new THREE.Mesh(serrGeo, chromeShadowMat);
      serr.position.set(side * 0.0188, -0.002, zS(-0.052 + s * 0.0062));
      serr.rotation.x = facingSign * 0.25;
      slideGroup.add(serr);
    }
  }

  // Iconic circular chrome ambidextrous safety drum + slotted pivot screw + slim serrated paddle + crimson red dot!
  const safetyDrum = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0092, 0.0092, 0.0395, 16)),
    chromeMat,
  );
  safetyDrum.rotation.z = Math.PI / 2;
  safetyDrum.position.set(0, 0.01, zS(-0.032));
  slideGroup.add(safetyDrum);
  for (const side of [-1, 1]) {
    // Recessed slotted screw head inside rear face of safety drum
    const screwRing = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.0024, 12)),
      chromeShadowMat,
    );
    screwRing.rotation.z = Math.PI / 2;
    screwRing.position.set(side * 0.0202, 0.01, zS(-0.032));
    slideGroup.add(screwRing);
    const screwSlot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.0012, 0.0082, 0.0016)),
      matteBlackMat,
    );
    screwSlot.position.set(side * 0.0211, 0.01, zS(-0.032));
    screwSlot.rotation.x = facingSign * 0.35;
    slideGroup.add(screwSlot);

    // Slim chrome serrated thumb paddle extending forward-down
    const paddle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.005, 0.014, 0.0074)),
      chromeMat,
    );
    paddle.position.set(side * 0.021, 0.009, zS(-0.023));
    paddle.rotation.x = facingSign * -0.4;
    slideGroup.add(paddle);

    // Crisp crimson red fire-ready indicator dot nestled right beside the drum
    const fDot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.0018, 0.0036, 0.0036)),
      redDotMat,
    );
    fDot.position.set(side * 0.0195, 0.004, zS(-0.027));
    slideGroup.add(fDot);
  }

  // High matte-black dovetail combat rear sight (twin ears forming crisp ADS notch + white dots)
  const rsBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.025, 0.007, 0.016)),
    matteBlackMat,
  );
  rsBase.position.set(0, 0.027, zS(-0.046));
  slideGroup.add(rsBase);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.0082, 0.012, 0.013)),
      matteBlackMat,
    );
    ear.position.set(side * 0.0082, 0.032, zS(-0.046));
    slideGroup.add(ear);
    const rDot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.0032, 0.0032, 0.002)),
      whiteDotMat,
    );
    rDot.position.set(side * 0.0082, 0.032, zS(-0.053));
    slideGroup.add(rDot);
  }

  mergeStaticMeshesByMaterial(slideGroup, { trackGeo });
  root.add(slideGroup);

  // 5. Removable Tapered 7-Round .50 AE Magazine + Exposed Chrome Baseplate Lip
  const magGroup = new THREE.Group();
  magGroup.position.set(0, -0.106, zS(-0.03));

  const magBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.025, 0.104, 0.042)),
    chromeMat,
  );
  magBody.position.set(0, 0.044, zS(0.005));
  magBody.rotation.x = facingSign * 0.24;
  magGroup.add(magBody);

  const holeGeo = trackGeo(new THREE.BoxGeometry(0.0265, 0.0042, 0.0042));
  for (let w = 0; w < 4; w++) {
    const wy = 0.018 + w * 0.018;
    const hole = new THREE.Mesh(holeGeo, boreMat);
    hole.position.set(0, wy, zS(-0.002 + w * 0.0044));
    magGroup.add(hole);
  }

  const topRound = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0064, 0.0068, 0.04, 10)),
    brassRoundMat,
  );
  topRound.rotation.x = Math.PI / 2;
  topRound.position.set(0, 0.095, zS(0.016));
  magGroup.add(topRound);

  // Flat chrome steel magazine floorplate lip flush under the exposed chrome magwell heel!
  const magBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.029, 0.007, 0.054)),
    chromeBrightMat,
  );
  magBase.position.set(0, -0.02, zS(-0.004));
  magGroup.add(magBase);
  const magLip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.004, 0.058)),
    chromeShadowMat,
  );
  magLip.position.set(0, -0.0245, zS(-0.004));
  magGroup.add(magLip);

  mergeStaticMeshesByMaterial(magGroup, { trackGeo });
  root.add(magGroup);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.039, zS(0.248));
  root.add(muzzleAnchor);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(xR(0.03), 0.058, zS(0.048));
  root.add(ejectAnchor);

  // Massive .50 AE fireball muzzle flash cone
  const flashGeo = trackGeo(
    new THREE.ConeGeometry(firstPerson ? 0.14 : 0.16, firstPerson ? 0.34 : 0.42, 8),
  );
  flashGeo.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, muzzleMat);
  muzzleFlash.position.set(0, 0.039, zS(firstPerson ? 0.4 : 0.45));
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { slideGroup, magGroup, muzzleAnchor, ejectAnchor, muzzleFlash };
}

/**
 * Museum-Grade Benelli M4 Super 90 (M1014) 12-Gauge Tactical Semi-Auto Combat Shotgun:
 * - Signature collapsible/telescoping skeletonized stock with raised cheek comb, rubber buttpad & pistol grip
 * - Heavy anodized receiver with full-length top Picatinny rail, rear ghost-ring peep sight & twin ears
 * - Iconic left-side 6-shell tactical side-saddle holding gleaming red-and-brass 12-gauge buckshot hulls
 * - Dual-lobe ribbed tactical polymer forend with exposed twin stainless ARGO gas piston plugs
 * - Dual-tube silhouette: heavy 18.5" chrome-lined 12GA barrel + extended 7-round magazine tube & clamp band
 * - Reciprocating gleaming chrome bolt carrier + oversized knurled tactical charging handle
 * - Winged front sight tower with bright fiber-optic red bead aligned cleanly with the rear ghost-ring peep
 * - Animated thumb-fed 12GA red buckshot shell (reloadShellGroup) for manual R reload!
 */
function populateBenelliM4Assembly(
  root: THREE.Group,
  facingSign: 1 | -1,
  firstPerson: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): {
  boltGroup: THREE.Group;
  reloadShellGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const zS = (z: number) => z * facingSign;
  const xR = (x: number) => -facingSign * x; // true right side in BOTH 1P & 3P

  const makeSideGeo = (
    shape: THREE.Shape,
    depth: number,
    bevelThickness = 0.0014,
    bevelSize = 0.0011,
    bevelSegments = 2,
    curveSegments = 10,
  ): THREE.BufferGeometry => {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments,
      curveSegments,
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.rotateY(facingSign > 0 ? -Math.PI / 2 : Math.PI / 2);
    return trackGeo(geo);
  };

  // Authentic Benelli M4 tactical anodized steel & polymer palette
  const anodizedMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x22262c }));
  const polymerMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x1a1d22 }));
  const barrelMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x2f353d,
      specular: 0x9aa8ba,
      shininess: 98,
    }),
  );
  const chromeBoltMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xd0d8e4,
      specular: 0xffffff,
      shininess: 124,
    }),
  );
  const shellRedMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xb8241c,
      specular: 0xffa89e,
      shininess: 95,
    }),
  );
  const shellBrassMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xc9a34c,
      specular: 0xffeaa2,
      shininess: 108,
    }),
  );
  const boreMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x07080a }));
  const fiberRedMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
  const whiteDotMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xeefff5 }));

  // 1. Iconic Telescoping / Collapsible Benelli M4 Skeletonized Pistol-Grip Stock
  // Buffer recoil tube strut extending straight back from receiver
  const tubeGeo = trackGeo(new THREE.CylinderGeometry(0.0115, 0.0125, 0.255, 10));
  tubeGeo.rotateX(Math.PI / 2);
  const bufferTube = new THREE.Mesh(tubeGeo, anodizedMat);
  bufferTube.position.set(0, 0.011, zS(-0.172));
  bufferTube.rotation.x = facingSign * -0.07;
  root.add(bufferTube);

  // Contoured Benelli M4 sloped rubberized pistol grip
  const gripShape = new THREE.Shape();
  gripShape.moveTo(-0.025, 0.002);
  gripShape.lineTo(-0.044, -0.098);
  gripShape.lineTo(-0.088, -0.106);
  gripShape.quadraticCurveTo(-0.076, -0.056, -0.072, -0.002);
  gripShape.closePath();
  root.add(new THREE.Mesh(makeSideGeo(gripShape, 0.031, 0.0028, 0.002, 2, 10), polymerMat));

  // Sliding collapsible buttstock body with signature raised cheek-rest comb & ribbed recoil pad
  const stockShape = new THREE.Shape();
  stockShape.moveTo(-0.155, 0.02);
  stockShape.lineTo(-0.295, 0.016);
  stockShape.lineTo(-0.305, -0.106);
  stockShape.lineTo(-0.278, -0.108);
  stockShape.lineTo(-0.268, -0.068);
  stockShape.quadraticCurveTo(-0.215, -0.036, -0.16, -0.02);
  stockShape.closePath();
  const stockHole = new THREE.Path();
  stockHole.moveTo(-0.195, -0.014);
  stockHole.lineTo(-0.256, -0.016);
  stockHole.lineTo(-0.256, -0.048);
  stockHole.quadraticCurveTo(-0.222, -0.036, -0.195, -0.022);
  stockHole.closePath();
  stockShape.holes.push(stockHole);
  root.add(new THREE.Mesh(makeSideGeo(stockShape, 0.029, 0.0022, 0.0018, 2, 10), polymerMat));

  // Raised Benelli M4 cheek riser pad on top of stock tube
  const cheekPad = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.033, 0.018, 0.135)),
    polymerMat,
  );
  cheekPad.position.set(0, 0.026, zS(-0.218));
  root.add(cheekPad);

  // Thick ribbed rubber buttpad
  const buttPad = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.034, 0.126, 0.018)),
    polymerMat,
  );
  buttPad.position.set(0, -0.044, zS(-0.308));
  root.add(buttPad);

  // 2. Heavy Machined Anodized Receiver + Top Picatinny Rail + Ghost-Ring Sight + Ejection Port
  const recShape = new THREE.Shape();
  recShape.moveTo(-0.048, 0.052);
  recShape.lineTo(0.172, 0.052);
  recShape.lineTo(0.184, 0.044);
  recShape.lineTo(0.184, 0.0);
  recShape.lineTo(0.01, 0.0);
  recShape.lineTo(-0.048, 0.004);
  recShape.closePath();
  root.add(new THREE.Mesh(makeSideGeo(recShape, 0.037, 0.0024, 0.0016, 2, 8), anodizedMat));

  // Beveled top receiver dome crown + full-length MIL-STD-1913 Picatinny rail
  const topRailBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.024, 0.0085, 0.178)),
    anodizedMat,
  );
  topRailBase.position.set(0, 0.056, zS(0.056));
  root.add(topRailBase);
  const railSlotGeo = trackGeo(new THREE.BoxGeometry(0.0255, 0.0038, 0.0075));
  for (let i = 0; i < 8; i++) {
    const slot = new THREE.Mesh(railSlotGeo, barrelMat);
    slot.position.set(0, 0.0612, zS(-0.022 + i * 0.022));
    root.add(slot);
  }

  // Signature Benelli M4 Ghost-Ring Rear Sight (open peep ring + twin protective ears + white dots!)
  const grRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.0072, 0.002, 6, 16)),
    anodizedMat,
  );
  grRing.position.set(0, 0.073, zS(-0.012));
  root.add(grRing);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.0055, 0.02, 0.018)),
      anodizedMat,
    );
    ear.position.set(side * 0.0135, 0.069, zS(-0.012));
    root.add(ear);
    const dot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.0034, 0.0034, 0.002)),
      whiteDotMat,
    );
    dot.position.set(side * 0.0135, 0.072, zS(-0.0218));
    root.add(dot);
  }

  // Hollow stamped trigger guard housing + curved trigger + oversized right-side bolt-release button
  const tgShape = new THREE.Shape();
  tgShape.moveTo(0.062, 0.002);
  tgShape.lineTo(0.056, -0.032);
  tgShape.quadraticCurveTo(0.028, -0.036, 0.0, -0.03);
  tgShape.lineTo(-0.012, 0.002);
  tgShape.closePath();
  const tgHole = new THREE.Path();
  tgHole.moveTo(0.052, -0.003);
  tgHole.lineTo(0.048, -0.026);
  tgHole.quadraticCurveTo(0.028, -0.029, 0.008, -0.024);
  tgHole.lineTo(0.0, -0.003);
  tgHole.closePath();
  tgShape.holes.push(tgHole);
  root.add(new THREE.Mesh(makeSideGeo(tgShape, 0.02, 0.001, 0.0008, 1, 8), polymerMat));

  const trigger = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.006, 0.022, 0.008)),
    chromeBoltMat,
  );
  trigger.position.set(0, -0.016, zS(0.018));
  trigger.rotation.x = facingSign * -0.22;
  root.add(trigger);

  // Oversized round tactical bolt-release button on right flank
  const boltRel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0068, 0.0068, 0.006, 12)),
    chromeBoltMat,
  );
  boltRel.rotation.z = Math.PI / 2;
  boltRel.position.set(xR(0.022), 0.014, zS(0.118));
  root.add(boltRel);

  // Iconic Left-Side 6-Shell Tactical Side-Saddle Carrier holding 6 gleaming RED 12-gauge shells!
  const saddleBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.012, 0.036, 0.132)),
    polymerMat,
  );
  saddleBase.position.set(-xR(0.026), 0.026, zS(0.068));
  root.add(saddleBase);

  const hullGeo = trackGeo(new THREE.CylinderGeometry(0.0084, 0.0084, 0.048, 10));
  const baseBrassGeo = trackGeo(new THREE.CylinderGeometry(0.0088, 0.0088, 0.014, 10));
  for (let i = 0; i < 6; i++) {
    const sz = zS(0.014 + i * 0.0215);
    const hull = new THREE.Mesh(hullGeo, shellRedMat);
    hull.position.set(-xR(0.032), 0.03, sz);
    root.add(hull);
    const brass = new THREE.Mesh(baseBrassGeo, shellBrassMat);
    brass.position.set(-xR(0.032), 0.008, sz);
    root.add(brass);
  }

  // Dark recessed right ejection port
  const ejectionPort = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.01, 0.021, 0.088)),
    boreMat,
  );
  ejectionPort.position.set(xR(0.018), 0.032, zS(0.088));
  root.add(ejectionPort);

  // Gleaming Chrome Reciprocating Rotating Bolt Carrier + Oversized Knurled Tactical Charging Handle!
  const boltGroup = new THREE.Group();
  boltGroup.position.set(xR(0.014), 0.032, zS(0.098));
  const boltBodyGeo = trackGeo(new THREE.CylinderGeometry(0.0108, 0.0108, 0.072, 12));
  boltBodyGeo.rotateX(Math.PI / 2);
  boltGroup.add(new THREE.Mesh(boltBodyGeo, chromeBoltMat));
  // Oversized round cylindrical M4 tactical charging handle knob
  const handleGeo = trackGeo(new THREE.CylinderGeometry(0.0072, 0.0055, 0.036, 10));
  handleGeo.rotateZ(Math.PI / 2);
  const handle = new THREE.Mesh(handleGeo, chromeBoltMat);
  handle.position.set(xR(0.019), 0, zS(0.012));
  boltGroup.add(handle);
  mergeStaticMeshesByMaterial(boltGroup, { trackGeo });
  root.add(boltGroup);

  // 3. Iconic Dual-Lobe M4 Ribbed Polymer Forend Handguard + Twin ARGO Gas Piston Plugs!
  const fgGeo = trackGeo(new THREE.CylinderGeometry(0.0235, 0.0245, 0.215, 12));
  fgGeo.rotateX(Math.PI / 2);
  const forend = new THREE.Mesh(fgGeo, polymerMat);
  forend.scale.set(0.95, 1.15, 1);
  forend.position.set(0, 0.014, zS(0.295));
  root.add(forend);

  // Molded horizontal tactile ribs along forend flanks
  const ribGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.0045, 0.009));
  for (let r = 0; r < 6; r++) {
    const rib = new THREE.Mesh(ribGeo, anodizedMat);
    rib.position.set(0, 0.004, zS(0.215 + r * 0.03));
    root.add(rib);
  }

  // Twin gleaming stainless ARGO gas piston plugs peeking out in front of the handguard
  const argoGeo = trackGeo(new THREE.CylinderGeometry(0.0072, 0.0072, 0.048, 10));
  argoGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const plug = new THREE.Mesh(argoGeo, chromeBoltMat);
    plug.position.set(side * 0.0138, 0.019, zS(0.422));
    root.add(plug);
  }

  // 4. Signature Dual-Tube Silhouette: Heavy 18.5" Barrel + Full-Length 7-Rd Extended Mag Tube!
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.0128, 0.0138, 0.485, 14));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  barrel.position.set(0, 0.036, zS(0.42));
  root.add(barrel);

  // Deep recessed 12-gauge muzzle bore cavity
  const bore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0108, 14)), boreMat);
  bore.rotation.y = facingSign < 0 ? Math.PI : 0;
  bore.position.set(0, 0.036, zS(0.6635));
  root.add(bore);

  // Full-length 7-round extended steel magazine tube underneath the barrel + knurled end cap
  const magTubeGeo = trackGeo(new THREE.CylinderGeometry(0.0122, 0.0122, 0.445, 12));
  magTubeGeo.rotateX(Math.PI / 2);
  const magTube = new THREE.Mesh(magTubeGeo, barrelMat);
  magTube.position.set(0, 0.008, zS(0.405));
  root.add(magTube);

  const magCapGeo = trackGeo(new THREE.CylinderGeometry(0.0134, 0.0134, 0.022, 12));
  magCapGeo.rotateX(Math.PI / 2);
  const magCap = new THREE.Mesh(magCapGeo, anodizedMat);
  magCap.position.set(0, 0.008, zS(0.632));
  root.add(magCap);

  // Machined steel barrel/mag clamp band + left tactical sling swivel
  const clamp = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.031, 0.056, 0.02)),
    anodizedMat,
  );
  clamp.position.set(0, 0.022, zS(0.558));
  root.add(clamp);
  const frontSwivel = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.011, 0.0024, 6, 12)),
    chromeBoltMat,
  );
  frontSwivel.rotation.y = Math.PI / 2;
  frontSwivel.position.set(-xR(0.02), 0.008, zS(0.558));
  root.add(frontSwivel);

  // Elevated winged front sight tower + bright glowing red fiber-optic bead aligned to ghost-ring!
  const fsBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.018, 0.024, 0.024)),
    anodizedMat,
  );
  fsBase.position.set(0, 0.056, zS(0.625));
  root.add(fsBase);
  for (const side of [-1, 1]) {
    const fEar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.0042, 0.022, 0.022)),
      anodizedMat,
    );
    fEar.position.set(side * 0.01, 0.068, zS(0.625));
    root.add(fEar);
  }
  const fPost = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0042, 0.013, 0.0055)),
    anodizedMat,
  );
  fPost.position.set(0, 0.068, zS(0.625));
  root.add(fPost);
  const fBead = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.0038, 8, 8)),
    fiberRedMat,
  );
  fBead.position.set(0, 0.073, zS(0.624));
  root.add(fBead);

  // 5. Animated Thumb-Fed 12GA Red Buckshot Reload Shell (pops up underneath loading port on R!)
  const reloadShellGroup = new THREE.Group();
  reloadShellGroup.visible = false;
  reloadShellGroup.position.set(0, -0.06, zS(0.11));
  const rHullGeo = trackGeo(new THREE.CylinderGeometry(0.0088, 0.0088, 0.052, 10));
  rHullGeo.rotateX(Math.PI / 2);
  reloadShellGroup.add(new THREE.Mesh(rHullGeo, shellRedMat));
  const rBrassGeo = trackGeo(new THREE.CylinderGeometry(0.0092, 0.0092, 0.016, 10));
  rBrassGeo.rotateX(Math.PI / 2);
  const rBrass = new THREE.Mesh(rBrassGeo, shellBrassMat);
  rBrass.position.set(0, 0, zS(-0.028));
  reloadShellGroup.add(rBrass);
  mergeStaticMeshesByMaterial(reloadShellGroup, { trackGeo });
  root.add(reloadShellGroup);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.036, zS(0.682));
  root.add(muzzleAnchor);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(xR(0.036), 0.036, zS(0.092));
  root.add(ejectAnchor);

  // Huge fiery 12-gauge combat shotgun muzzle blast cone
  const flashGeo = trackGeo(
    new THREE.ConeGeometry(firstPerson ? 0.165 : 0.19, firstPerson ? 0.38 : 0.46, 9),
  );
  flashGeo.rotateX(facingSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, muzzleMat);
  muzzleFlash.position.set(0, 0.036, zS(firstPerson ? 0.85 : 0.9));
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { boltGroup, reloadShellGroup, muzzleAnchor, ejectAnchor, muzzleFlash };
}

export interface ChiangCommanderRig {
  rig: CraftsmanRig;
  capePivot: THREE.Group;
  pistolGroup: THREE.Group;
  pistolMuzzleAnchor: THREE.Object3D;
  pistolMuzzleFlash: THREE.Mesh;
  c96Bolt: THREE.Object3D;
  c96EjectAnchor: THREE.Object3D;
  deagleGroup: THREE.Group;
  deagleMuzzleAnchor: THREE.Object3D;
  deagleMuzzleFlash: THREE.Mesh;
  deagleSlide: THREE.Object3D;
  deagleMag: THREE.Group;
  deagleEjectAnchor: THREE.Object3D;
  benelliM4Group: THREE.Group;
  benelliM4MuzzleAnchor: THREE.Object3D;
  benelliM4MuzzleFlash: THREE.Mesh;
  benelliM4Bolt: THREE.Object3D;
  benelliM4ReloadShell: THREE.Group;
  benelliM4EjectAnchor: THREE.Object3D;
  ak47Group: THREE.Group;
  ak47MuzzleAnchor: THREE.Object3D;
  ak47MuzzleFlash: THREE.Mesh;
  ak47Bolt: THREE.Object3D;
  ak47EjectAnchor: THREE.Object3D;
  sovietAk47Group: THREE.Group;
  sovietAk47MuzzleAnchor: THREE.Object3D;
  sovietAk47MuzzleFlash: THREE.Mesh;
  sovietAk47Bolt: THREE.Object3D;
  sovietAk47Mag: THREE.Group;
  sovietAk47EjectAnchor: THREE.Object3D;
  huochongGroup: THREE.Group;
  huochongMuzzleAnchor: THREE.Object3D;
  huochongMuzzleFlash: THREE.Mesh;
  huochongEjectAnchor: THREE.Object3D;
  stenGroup: THREE.Group;
  stenMuzzleAnchor: THREE.Object3D;
  stenMuzzleFlash: THREE.Mesh;
  stenBolt: THREE.Object3D;
  stenEjectAnchor: THREE.Object3D;
  glock18Group: THREE.Group;
  glock18MuzzleAnchor: THREE.Object3D;
  glock18MuzzleFlash: THREE.Mesh;
  glock18Slide: THREE.Object3D;
  glock18EjectAnchor: THREE.Object3D;
  ppshGroup: THREE.Group;
  ppshMuzzleAnchor: THREE.Object3D;
  ppshMuzzleFlash: THREE.Mesh;
  ppshBolt: THREE.Object3D;
  ppshEjectAnchor: THREE.Object3D;
  mp40Group: THREE.Group;
  mp40MuzzleAnchor: THREE.Object3D;
  mp40MuzzleFlash: THREE.Mesh;
  mp40Bolt: THREE.Object3D;
  mp40EjectAnchor: THREE.Object3D;
  type73Group: THREE.Group;
  type73MuzzleAnchor: THREE.Object3D;
  type73MuzzleFlash: THREE.Mesh;
  type73Bolt: THREE.Object3D;
  type73EjectAnchor: THREE.Object3D;
  saberGroup: THREE.Group;
  saberBlade: THREE.Mesh;
  nraFlagGroup: THREE.Group;
  nraFlagMesh: THREE.Mesh;
  nraFlagCloth: HoistedFlagCloth;
  auraGroup: THREE.Group;
  auraOuterRing: THREE.Mesh;
  auraStar: THREE.Mesh;
  rallyWaveRing: THREE.Mesh;
  rallyWaveMat: THREE.MeshBasicMaterial;
  tracerBolts: Array<{
    mesh: THREE.Mesh;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTime: number;
    flightDur: number;
    active: boolean;
    hitApplied: boolean;
    isHeadshot: boolean;
    targetKind: 'none' | 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship';
    targetIdx: number;
  }>;
  impactSparks: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    startTime: number;
    active: boolean;
    isEnemyHit: boolean;
  }>;
  applyShoeStyle: (shoeId: ChiangShoeId) => void;
}

/**
 * Composite 3D Hero Character: Generalissimo Chiang Kai-shek (蔣中正／特級上將委員長)
 * Built with 15+ distinct sculptural parts & varied PBR materials:
 * - Khaki-olive Generalissimo Zhongshan tunic (中山裝特級上將軍服)
 * - Red-and-gold 5-star collar tabs (紅底五星領章) & Order of Blue Sky & White Sun chest medal
 * - Glossy dark leather Sam Browne diagonal cross-belt & brass buckle
 * - Peaked Officer Cap with glossy brim, golden chin cord & Kuomintang Blue Sky White Sun emblem
 * - Distinctive neat black mustache, white dress gloves, dark polished riding boots
 * - Dynamically billowing dark olive military cape (將軍披風)
 * - Right hand: Mauser C96 "Broomhandle" Pistol (駁殼槍) with muzzle flash
 * - Left hand: Golden-hilted Ceremonial Generalissimo Saber (中正劍)
 * - Ground golden-blue command aura ring + expanding rally shockwave ring
 */
export function buildChiangCommander(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): ChiangCommanderRig {
  // Distinctive Generalissimo Khaki-Olive Wool Tunic (brighter, cleaner officer tailoring)
  const tunicMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6c6c46,
      roughness: 0.76,
      metalness: 0.05,
    }),
  );
  const capeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x383e2b,
      roughness: 0.86,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x261810,
      roughness: 0.32,
      metalness: 0.14,
    }),
  );
  const whiteGloveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f2ea,
      roughness: 0.58,
      metalness: 0.02,
    }),
  );
  const redCollarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb5241c,
      roughness: 0.52,
      metalness: 0.08,
    }),
  );
  const goldTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf0c14b,
      emissive: 0x5c3d04,
      emissiveIntensity: 0.28,
      roughness: 0.24,
      metalness: 0.82,
    }),
  );
  const mustacheMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e1a18,
      roughness: 0.85,
      metalness: 0.02,
    }),
  );

  // Base articulated figure (slightly taller & commanding stature)
  const rig = createCraftsman(mats, trackGeo, tunicMat, 'none', true);
  // In Three.js right-handed space (+Y up, +Z forward), forward × up = (-1, 0, 0) is the character's TRUE RIGHT side.
  // Swap left/right limb refs on Chiang so rightArm/rightForearm holds all 7 guns in his TRUE RIGHT hand,
  // and leftArm/leftForearm holds the saber & National Revolutionary Army flag in his TRUE LEFT hand.
  const tmpLeftArm = rig.leftArm;
  const tmpLeftForearm = rig.leftForearm;
  const tmpLeftLeg = rig.leftLeg;
  rig.leftArm = rig.rightArm;
  rig.leftForearm = rig.rightForearm;
  rig.leftLeg = rig.rightLeg;
  rig.rightArm = tmpLeftArm;
  rig.rightForearm = tmpLeftForearm;
  rig.rightLeg = tmpLeftLeg;
  rig.root.scale.setScalar(1.08);

  // 1. Generalissimo Peaked Officer Cap (特級上將大盤帽) with gold band & KMT emblem
  const capCrownGeo = trackGeo(new THREE.CylinderGeometry(0.165, 0.132, 0.105, 14));
  const capCrown = new THREE.Mesh(capCrownGeo, tunicMat);
  capCrown.position.set(0, 0.245, 0.005);
  rig.head.add(capCrown);

  const capBandGeo = trackGeo(new THREE.CylinderGeometry(0.135, 0.135, 0.036, 14));
  const capBand = new THREE.Mesh(capBandGeo, leatherMat);
  capBand.position.set(0, 0.188, 0.005);
  rig.head.add(capBand);

  const capGoldCordGeo = trackGeo(new THREE.TorusGeometry(0.136, 0.009, 6, 16));
  capGoldCordGeo.rotateX(Math.PI / 2);
  const capGoldCord = new THREE.Mesh(capGoldCordGeo, goldTrimMat);
  capGoldCord.position.set(0, 0.196, 0.005);
  rig.head.add(capGoldCord);

  const visorGeo = trackGeo(new THREE.CylinderGeometry(0.155, 0.155, 0.024, 12, 1, false, -0.92, 1.84));
  const visor = new THREE.Mesh(visorGeo, leatherMat);
  visor.position.set(0, 0.178, 0.048);
  visor.rotation.x = 0.14;
  rig.head.add(visor);

  const capEmblemGeo = trackGeo(new THREE.CircleGeometry(0.052, 18));
  const capEmblem = new THREE.Mesh(capEmblemGeo, mats.kmtEmblem);
  capEmblem.position.set(0, 0.242, 0.148);
  rig.head.add(capEmblem);

  // 2. Signature Neat Short Black Mustache (招牌小鬍子)
  const mustacheGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.018, 0.022));
  const mustache = new THREE.Mesh(mustacheGeo, mustacheMat);
  mustache.position.set(0, 0.055, 0.125);
  rig.head.add(mustache);

  // 3. Standing Collar + Red-and-Gold 5-Star Generalissimo Collar Tabs (紅底五星領章)
  const collarGeo = trackGeo(new THREE.CylinderGeometry(0.105, 0.118, 0.075, 12));
  const collar = new THREE.Mesh(collarGeo, tunicMat);
  collar.position.set(0, 0.56, 0);
  rig.torso.add(collar);

  const tabGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.032, 0.02));
  const starGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.014, 0.014));
  for (const side of [-1, 1]) {
    const tab = new THREE.Mesh(tabGeo, redCollarMat);
    tab.position.set(side * 0.068, 0.562, 0.102);
    tab.rotation.y = side * 0.42;
    rig.torso.add(tab);

    const star = new THREE.Mesh(starGeo, goldTrimMat);
    star.position.set(side * 0.07, 0.562, 0.112);
    star.rotation.y = side * 0.42;
    rig.torso.add(star);
  }

  // 4. Golden Shoulder Epaulettes (特級上將金邊肩章)
  const epGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.026, 0.09));
  for (const side of [-1, 1]) {
    const ep = new THREE.Mesh(epGeo, goldTrimMat);
    ep.position.set(side * 0.21, 0.535, 0);
    ep.rotation.z = side * -0.14;
    rig.torso.add(ep);
  }

  // 5. Sam Browne Leather Belt, Diagonal Cross-Strap & Brass Buckle + Order of Blue Sky & White Sun Medal
  const waistBeltGeo = trackGeo(new THREE.BoxGeometry(0.39, 0.068, 0.275));
  const waistBelt = new THREE.Mesh(waistBeltGeo, leatherMat);
  waistBelt.position.set(0, 0.08, 0);
  rig.torso.add(waistBelt);

  const buckleGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.072, 0.032));
  const buckle = new THREE.Mesh(buckleGeo, goldTrimMat);
  buckle.position.set(0, 0.08, 0.142);
  rig.torso.add(buckle);

  const crossStrapGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.56, 0.29));
  const crossStrap = new THREE.Mesh(crossStrapGeo, leatherMat);
  crossStrap.position.set(0, 0.31, 0);
  crossStrap.rotation.z = -0.45;
  rig.torso.add(crossStrap);

  // Order of Blue Sky & White Sun Medal (青天白日勳章) on left chest + golden ribbon bar
  const medalGeo = trackGeo(new THREE.CircleGeometry(0.068, 18));
  const medal = new THREE.Mesh(medalGeo, mats.kmtEmblem);
  medal.position.set(0.085, 0.38, 0.146);
  rig.torso.add(medal);

  const medalRimGeo = trackGeo(new THREE.RingGeometry(0.064, 0.078, 18));
  const medalRim = new THREE.Mesh(medalRimGeo, goldTrimMat);
  medalRim.position.set(0.085, 0.38, 0.147);
  rig.torso.add(medalRim);

  const ribbonBarGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.026, 0.015));
  const ribbonBar = new THREE.Mesh(ribbonBarGeo, redCollarMat);
  ribbonBar.position.set(-0.085, 0.42, 0.145);
  rig.torso.add(ribbonBar);

  // 6. Flowing Dark Olive Generalissimo Military Cape (將軍披風)
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 0.52, -0.11);
  rig.torso.add(capePivot);

  const capeMainGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.34, 0.96, 10, 1, true, Math.PI * 0.62, Math.PI * 0.76));
  const capeMain = new THREE.Mesh(capeMainGeo, capeMat);
  capeMain.position.set(0, -0.46, 0.04);
  capeMain.castShadow = true;
  capePivot.add(capeMain);

  const capeTrimGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.036, 0.03));
  const capeTrim = new THREE.Mesh(capeTrimGeo, goldTrimMat);
  capeTrim.position.set(0, -0.02, -0.02);
  capePivot.add(capeTrim);

  // 7. White Dress Gloves (白手套) & Dark Polished Riding Boots (高筒馬靴)
  const gloveGeo = trackGeo(new THREE.SphereGeometry(0.056, 8, 8));
  const rightGlove = new THREE.Mesh(gloveGeo, whiteGloveMat);
  rightGlove.position.set(0, -0.22, 0);
  rig.rightForearm.add(rightGlove);

  const leftGlove = new THREE.Mesh(gloveGeo, whiteGloveMat);
  leftGlove.position.set(0, -0.22, 0);
  rig.leftForearm.add(leftGlove);

  // 7b. Modular Footwear & Tall Boots Assembly (可自由更換長靴與各式鞋類)
  const bootMainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1918,
      roughness: 0.24,
      metalness: 0.22,
    }),
  );
  const bootSoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x11100f,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const bootTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6be4c,
      roughness: 0.34,
      metalness: 0.65,
    }),
  );
  const bootMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9b14e,
      roughness: 0.24,
      metalness: 0.88,
    }),
  );
  const bootLiningMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9b1820,
      roughness: 0.68,
      metalness: 0.04,
    }),
  );

  const bootShaftGeo = trackGeo(new THREE.CylinderGeometry(1, 1, 1, 10));
  const bootToeGeo = trackGeo(new THREE.BoxGeometry(0.118, 0.072, 0.19));
  const bootSoleGeo = trackGeo(new THREE.BoxGeometry(0.128, 0.028, 0.215));
  const bootHeelGeo = trackGeo(new THREE.BoxGeometry(0.104, 0.036, 0.078));
  const bootCuffGeo = trackGeo(new THREE.CylinderGeometry(1.18, 1.06, 0.068, 10));
  const bootBraidGeo = trackGeo(new THREE.TorusGeometry(1.02, 0.12, 6, 12));
  bootBraidGeo.rotateX(Math.PI / 2);
  const bootBuckleGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.044, 0.052));
  const bootStrapGeo = trackGeo(new THREE.TorusGeometry(1.04, 0.085, 5, 10));
  bootStrapGeo.rotateX(Math.PI / 2);
  const bootLaceBarGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.012, 0.022));
  const bootSpurArmGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.016, 0.078));
  const bootSpurRowelGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.008, 8));
  bootSpurRowelGeo.rotateZ(Math.PI / 2);

  interface FootwearLimbRefs {
    group: THREE.Group;
    shaft: THREE.Mesh;
    cuff: THREE.Mesh;
    lining: THREE.Mesh;
    braid: THREE.Mesh;
    buckleStrap: THREE.Mesh;
    buckle: THREE.Mesh;
    lacesGroup: THREE.Group;
    spurGroup: THREE.Group;
  }

  const buildFootwearAssembly = (parentLeg: THREE.Object3D, sideSign: number): FootwearLimbRefs => {
    const group = new THREE.Group();
    group.position.set(0, -0.78, 0.01);
    parentLeg.add(group);

    // Sculpted toe box, outsole, and stacked cavalry heel resting squarely on foot bottom
    const sole = new THREE.Mesh(bootSoleGeo, bootSoleMat);
    sole.position.set(0, 0.014, 0.042);
    group.add(sole);

    const heel = new THREE.Mesh(bootHeelGeo, bootSoleMat);
    heel.position.set(0, 0.018, -0.028);
    group.add(heel);

    const toe = new THREE.Mesh(bootToeGeo, bootMainMat);
    toe.position.set(0, 0.054, 0.055);
    group.add(toe);

    // Main shaft cylinder anchored from sole upward (height/radius scaled dynamically per shoe)
    const shaft = new THREE.Mesh(bootShaftGeo, bootMainMat);
    shaft.position.set(0, 0.21, 0);
    group.add(shaft);

    // Top plush fur cuff (used by arctic fur winter tall boot)
    const cuff = new THREE.Mesh(bootCuffGeo, bootTrimMat);
    cuff.position.set(0, 0.46, 0);
    group.add(cuff);

    // Crimson ceremonial inner collar lining (parade boot)
    const lining = new THREE.Mesh(bootCuffGeo, bootLiningMat);
    lining.position.set(0, 0.54, 0);
    group.add(lining);

    // Gold decorative braid ring near top rim
    const braid = new THREE.Mesh(bootBraidGeo, bootMetalMat);
    braid.position.set(0, 0.5, 0);
    group.add(braid);

    // Side buckle strap & brass buckle (cavalry tall boot)
    const buckleStrap = new THREE.Mesh(bootStrapGeo, bootSoleMat);
    buckleStrap.position.set(0, 0.41, 0);
    group.add(buckleStrap);

    const buckle = new THREE.Mesh(bootBuckleGeo, bootMetalMat);
    buckle.position.set(sideSign * 0.082, 0.41, 0.01);
    group.add(buckle);

    // Front cross-laces (paratrooper lace boot, Oxford shoe, straw sandal)
    const lacesGroup = new THREE.Group();
    for (let li = 0; li < 4; li++) {
      const lace = new THREE.Mesh(bootLaceBarGeo, bootTrimMat);
      lace.position.set(0, 0.092 + li * 0.055, 0.064);
      lacesGroup.add(lace);
    }
    group.add(lacesGroup);

    // Rear brass cavalry spurs (cavalry & parade tall boots)
    const spurGroup = new THREE.Group();
    const spurArm = new THREE.Mesh(bootSpurArmGeo, bootMetalMat);
    spurArm.position.set(0, 0.045, -0.058);
    spurGroup.add(spurArm);
    const spurRowel = new THREE.Mesh(bootSpurRowelGeo, bootMetalMat);
    spurRowel.position.set(0, 0.045, -0.106);
    spurGroup.add(spurRowel);
    group.add(spurGroup);

    return { group, shaft, cuff, lining, braid, buckleStrap, buckle, lacesGroup, spurGroup };
  };

  const leftFootwear = buildFootwearAssembly(rig.leftLeg, -1);
  const rightFootwear = buildFootwearAssembly(rig.rightLeg, 1);

  let currentShoeId: ChiangShoeId | null = null;
  const applyShoeStyle = (shoeId: ChiangShoeId) => {
    if (shoeId === currentShoeId) return;
    currentShoeId = shoeId;
    const spec = SHOE_BY_ID[shoeId] ?? SHOE_BY_ID.officer_black_boot;
    bootMainMat.color.setHex(spec.mainColor);
    bootMainMat.roughness = spec.roughness;
    bootMainMat.metalness = spec.metalness;
    bootSoleMat.color.setHex(spec.soleColor);

    const trimStyle = spec.trimStyle ?? 'none';
    if (spec.trimColor !== undefined) {
      bootTrimMat.color.setHex(spec.trimColor);
    }
    bootTrimMat.roughness = trimStyle === 'fur_cuff' ? 0.94 : 0.48;
    bootTrimMat.metalness = trimStyle === 'gold_braid' ? 0.72 : 0.06;

    const avgR = (spec.shaftTopRadius + spec.shaftBotRadius) * 0.5;
    const shaftY = spec.shaftHeight * 0.5 + 0.02;
    const showFur = trimStyle === 'fur_cuff';
    const showGold = trimStyle === 'gold_braid';
    const showBuckle = trimStyle === 'buckle';
    const showLaces = trimStyle === 'laces';
    const showSpurs = Boolean(spec.hasSpurs);

    const limbs = [leftFootwear, rightFootwear];
    for (let i = 0; i < limbs.length; i++) {
      const f = limbs[i];
      const sideSign = i === 0 ? -1 : 1;
      f.shaft.scale.set(avgR, spec.shaftHeight, avgR * 1.04);
      f.shaft.position.set(0, shaftY, 0);

      f.cuff.visible = showFur;
      if (showFur) {
        f.cuff.scale.set(spec.shaftTopRadius * 1.04, 1.15, spec.shaftTopRadius * 1.08);
        f.cuff.position.set(0, spec.shaftHeight - 0.005, 0);
      }

      f.lining.visible = showGold;
      if (showGold) {
        f.lining.scale.set(spec.shaftTopRadius * 0.94, 0.72, spec.shaftTopRadius * 0.98);
        f.lining.position.set(0, spec.shaftHeight + 0.014, 0);
      }

      f.braid.visible = showGold;
      if (showGold) {
        f.braid.scale.set(spec.shaftTopRadius * 1.03, spec.shaftTopRadius * 1.06, 0.085);
        f.braid.position.set(0, spec.shaftHeight - 0.055, 0);
      }

      f.buckleStrap.visible = showBuckle;
      f.buckle.visible = showBuckle;
      if (showBuckle) {
        f.buckleStrap.scale.set(spec.shaftTopRadius * 0.99, spec.shaftTopRadius * 1.02, 0.14);
        f.buckleStrap.position.set(0, spec.shaftHeight - 0.075, 0);
        f.buckle.position.set(sideSign * (spec.shaftTopRadius + 0.008), spec.shaftHeight - 0.075, 0.01);
      }

      f.lacesGroup.visible = showLaces;
      if (showLaces) {
        const kids = f.lacesGroup.children;
        const maxLaceY = Math.max(0.11, spec.shaftHeight - 0.03);
        for (let k = 0; k < kids.length; k++) {
          const frac = kids.length > 1 ? k / (kids.length - 1) : 0;
          kids[k].visible = spec.shaftHeight > 0.18 || k < 2;
          kids[k].position.set(0, 0.078 + frac * (maxLaceY - 0.078), avgR * 1.06);
        }
      }

      f.spurGroup.visible = showSpurs;
    }
  };
  applyShoeStyle('officer_black_boot');

  // 8. Right Hand: Museum-Grade Mauser C96 "Broomhandle" Pistol (高精細毛瑟 C96 駁殼槍／盒子炮)
  const c96BluedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262b33,
      roughness: 0.32,
      metalness: 0.86,
    }),
  );
  const c96WalnutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c361c,
      roughness: 0.62,
      metalness: 0.05,
    }),
  );
  const c96BrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9ae4c,
      roughness: 0.3,
      metalness: 0.86,
    }),
  );
  const c96BreechMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x0b0d10,
    }),
  );
  const c96BoltSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbec6d0,
      roughness: 0.24,
      metalness: 0.92,
    }),
  );

  const pistolGroup = new THREE.Group();
  pistolGroup.position.set(0, -0.21, 0.08);
  pistolGroup.rotation.x = Math.PI * 0.46;
  rig.rightForearm.add(pistolGroup);

  // Iconic ribbed walnut "Broomhandle" grip + steel backstrap spine + pommel + swinging brass lanyard ring
  const gripGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.026, 0.128, 12));
  const pGrip = new THREE.Mesh(gripGeo, c96WalnutMat);
  pGrip.position.set(0, -0.052, -0.032);
  pGrip.rotation.x = -0.34;
  pistolGroup.add(pGrip);

  const gripRibGeo = trackGeo(new THREE.TorusGeometry(0.023, 0.0022, 5, 12));
  gripRibGeo.rotateX(Math.PI / 2);
  for (let gr = 0; gr < 6; gr++) {
    const t = -0.038 + gr * 0.015;
    const rib = new THREE.Mesh(gripRibGeo, c96BreechMat);
    rib.position.set(0, -0.052 + t * 0.94, -0.032 - t * 0.33);
    rib.rotation.x = -0.34;
    pistolGroup.add(rib);
  }
  const pGripSpine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.122, 0.014)), c96BluedMat);
  pGripSpine.position.set(0, -0.052, -0.052);
  pGripSpine.rotation.x = -0.34;
  pistolGroup.add(pGripSpine);

  const pPommelGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.022, 0.018, 10));
  const pPommel = new THREE.Mesh(pPommelGeo, c96BluedMat);
  pPommel.position.set(0, -0.114, -0.054);
  pPommel.rotation.x = -0.34;
  pistolGroup.add(pPommel);

  const pLanyard = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.013, 0.0028, 6, 12)), c96BrassMat);
  pLanyard.position.set(0, -0.132, -0.06);
  pistolGroup.add(pLanyard);

  // Milled blued-steel frame & barrel extension with recessed side lightening panels
  const pBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.064, 0.168)), c96BluedMat);
  pBody.position.set(0, 0.025, 0.044);
  pistolGroup.add(pBody);
  const pFrameFlute = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.041, 0.028, 0.112)), c96BreechMat);
  pFrameFlute.position.set(0, 0.024, 0.046);
  pistolGroup.add(pFrameFlute);
  const pFrameInlay = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0415, 0.022, 0.104)), c96BluedMat);
  pFrameInlay.position.set(0, 0.024, 0.046);
  pistolGroup.add(pFrameInlay);

  // Open trigger guard loop + curved steel trigger + external ring hammer + thumb safety
  const pGuardBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.005, 0.052)), c96BluedMat);
  pGuardBot.position.set(0, -0.035, 0.034);
  pistolGroup.add(pGuardBot);
  const pGuardFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.032, 0.006)), c96BluedMat);
  pGuardFront.position.set(0, -0.02, 0.058);
  pistolGroup.add(pGuardFront);
  const pGuardRear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.03, 0.006)), c96BluedMat);
  pGuardRear.position.set(0, -0.02, 0.009);
  pistolGroup.add(pGuardRear);
  const pTrigger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.022, 0.007)), c96BoltSteelMat);
  pTrigger.position.set(0, -0.016, 0.031);
  pTrigger.rotation.x = -0.25;
  pistolGroup.add(pTrigger);

  const pHammer = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.012, 0.0036, 6, 12)), c96BoltSteelMat);
  pHammer.rotation.y = Math.PI / 2;
  pHammer.position.set(0, 0.048, -0.045);
  pistolGroup.add(pHammer);
  const pSafety = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.014, 0.022)), c96BoltSteelMat);
  pSafety.position.set(0.022, 0.038, -0.032);
  pistolGroup.add(pSafety);

  // Forward fixed 10-round staggered box magazine with reinforcing ribs & angled floorplate
  const pMag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.082, 0.052)), c96BluedMat);
  pMag.position.set(0, -0.032, 0.088);
  pMag.rotation.x = 0.06;
  pistolGroup.add(pMag);
  const pMagFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.01, 0.058)), c96BluedMat);
  pMagFloor.position.set(0, -0.072, 0.089);
  pMagFloor.rotation.x = 0.14;
  pistolGroup.add(pMagFloor);

  // Stepped octagonal-to-round tapered Mauser barrel + graduated tangent ladder rear sight + front sight + dark bore
  const pChamberOctGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.064, 8));
  pChamberOctGeo.rotateX(Math.PI / 2);
  const pChamberOct = new THREE.Mesh(pChamberOctGeo, c96BluedMat);
  pChamberOct.position.set(0, 0.036, 0.142);
  pistolGroup.add(pChamberOct);

  const pBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.0115, 0.0155, 0.175, 12));
  pBarrelGeo.rotateX(Math.PI / 2);
  const pBarrel = new THREE.Mesh(pBarrelGeo, c96BluedMat);
  pBarrel.position.set(0, 0.036, 0.252);
  pistolGroup.add(pBarrel);

  const pRearSightRamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.012, 0.048)), c96BluedMat);
  pRearSightRamp.position.set(0, 0.062, 0.115);
  pRearSightRamp.rotation.x = -0.14;
  pistolGroup.add(pRearSightRamp);

  const pFrontBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.014, 0.022)), c96BluedMat);
  pFrontBase.position.set(0, 0.05, 0.326);
  pistolGroup.add(pFrontBase);
  const pFrontBlade = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.0038, 0.014, 4)), c96BoltSteelMat);
  pFrontBlade.position.set(0, 0.062, 0.328);
  pistolGroup.add(pFrontBlade);

  const c96BreechSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.018, 0.095)), c96BreechMat);
  c96BreechSlot.position.set(0, 0.055, 0.042);
  pistolGroup.add(c96BreechSlot);

  const c96Bolt = new THREE.Group();
  c96Bolt.position.set(0, 0.06, 0.045);
  const c96BoltBlock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.022, 0.095)), c96BoltSteelMat);
  c96Bolt.add(c96BoltBlock);
  const c96BoltEars = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.046, 0.018, 0.02)), c96BoltSteelMat);
  c96BoltEars.position.set(0, 0.004, -0.036);
  c96Bolt.add(c96BoltEars);
  pistolGroup.add(c96Bolt);

  const c96EjectAnchor = new THREE.Object3D();
  c96EjectAnchor.position.set(-0.008, 0.072, 0.065);
  pistolGroup.add(c96EjectAnchor);

  const pistolMuzzleAnchor = new THREE.Object3D();
  pistolMuzzleAnchor.position.set(0, 0.036, 0.345);
  pistolGroup.add(pistolMuzzleAnchor);

  const pFlashGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.38, 7));
  pFlashGeo.rotateX(Math.PI / 2);
  const pistolMuzzleFlash = new THREE.Mesh(pFlashGeo, muzzleMat);
  pistolMuzzleFlash.position.set(0, 0.036, 0.48);
  pistolMuzzleFlash.visible = false;
  pistolGroup.add(pistolMuzzleFlash);

  mergeStaticMeshesByMaterial(pistolGroup, {
    skip: new Set<THREE.Object3D>([c96Bolt, pistolMuzzleFlash]),
    trackGeo,
  });

  // 8B. Right Hand Alternate Weapon: Authentic South Korean Daewoo K2 5.56×45mm Rifle (大宇 K2 突擊步槍)
  const ak47Group = new THREE.Group();
  ak47Group.position.set(0, -0.21, 0.08);
  ak47Group.rotation.x = Math.PI * 0.46;
  ak47Group.visible = false;
  rig.rightForearm.add(ak47Group);

  const {
    boltGroup: ak47Bolt,
    muzzleAnchor: ak47MuzzleAnchor,
    ejectAnchor: ak47EjectAnchor,
    muzzleFlash: ak47MuzzleFlash,
  } = populateDaewooK2Assembly(ak47Group, 1, false, trackGeo, trackMat, muzzleMat);

  mergeStaticMeshesByMaterial(ak47Group, {
    skip: new Set<THREE.Object3D>([ak47Bolt, ak47MuzzleFlash]),
    trackGeo,
  });

  // 8B2. Right Hand Alternate Weapon: Complete Soviet AK-47 (АК-47 Type-3 7.62×39mm)
  const sovietAk47Group = new THREE.Group();
  sovietAk47Group.position.set(0, -0.21, 0.08);
  sovietAk47Group.rotation.x = Math.PI * 0.46;
  sovietAk47Group.visible = false;
  rig.rightForearm.add(sovietAk47Group);

  const {
    boltGroup: sovietAk47Bolt,
    magGroup: sovietAk47Mag,
    muzzleAnchor: sovietAk47MuzzleAnchor,
    ejectAnchor: sovietAk47EjectAnchor,
    muzzleFlash: sovietAk47MuzzleFlash,
  } = populateSovietAk47Assembly(sovietAk47Group, 1, false, trackGeo, trackMat, muzzleMat);

  mergeStaticMeshesByMaterial(sovietAk47Group, {
    skip: new Set<THREE.Object3D>([sovietAk47Bolt, sovietAk47Mag, sovietAk47MuzzleFlash]),
    trackGeo,
  });

  // 8B3. Right Hand Alternate Weapon: Ming Dynasty Bronze Hand-Cannon (大明青銅火銃)
  const huochongGroup = new THREE.Group();
  huochongGroup.position.set(0, -0.21, 0.08);
  huochongGroup.rotation.x = Math.PI * 0.46;
  huochongGroup.visible = false;
  rig.rightForearm.add(huochongGroup);

  const {
    muzzleAnchor: huochongMuzzleAnchor,
    ejectAnchor: huochongEjectAnchor,
    muzzleFlash: huochongMuzzleFlash,
  } = populateHuochongAssembly(huochongGroup, 1, false, trackGeo, trackMat, muzzleMat);

  mergeStaticMeshesByMaterial(huochongGroup, {
    skip: new Set<THREE.Object3D>([huochongMuzzleFlash]),
    trackGeo,
  });

  // 8B4. Right Hand Alternate Weapon: Iconic Chrome Desert Eagle Mark XIX (.50 AE)
  const deagleGroup = new THREE.Group();
  deagleGroup.position.set(0, -0.21, 0.08);
  deagleGroup.rotation.x = Math.PI * 0.46;
  deagleGroup.visible = false;
  rig.rightForearm.add(deagleGroup);

  const {
    slideGroup: deagleSlide,
    magGroup: deagleMag,
    muzzleAnchor: deagleMuzzleAnchor,
    ejectAnchor: deagleEjectAnchor,
    muzzleFlash: deagleMuzzleFlash,
  } = populateDesertEagleAssembly(deagleGroup, 1, false, trackGeo, trackMat, muzzleMat);

  mergeStaticMeshesByMaterial(deagleGroup, {
    skip: new Set<THREE.Object3D>([deagleSlide, deagleMag, deagleMuzzleFlash]),
    trackGeo,
  });

  // 8B5. Right Hand Alternate Weapon: Benelli M4 Super 90 (M1014) 12GA Combat Shotgun
  const benelliM4Group = new THREE.Group();
  benelliM4Group.position.set(0, -0.21, 0.08);
  benelliM4Group.rotation.x = Math.PI * 0.46;
  benelliM4Group.visible = false;
  rig.rightForearm.add(benelliM4Group);

  const {
    boltGroup: benelliM4Bolt,
    reloadShellGroup: benelliM4ReloadShell,
    muzzleAnchor: benelliM4MuzzleAnchor,
    ejectAnchor: benelliM4EjectAnchor,
    muzzleFlash: benelliM4MuzzleFlash,
  } = populateBenelliM4Assembly(benelliM4Group, 1, false, trackGeo, trackMat, muzzleMat);

  mergeStaticMeshesByMaterial(benelliM4Group, {
    skip: new Set<THREE.Object3D>([benelliM4Bolt, benelliM4ReloadShell, benelliM4MuzzleFlash]),
    trackGeo,
  });

  // 8C. Right Hand Alternate Weapon: High-Detail WWII Sten Mk II Submachine Gun (高細節二戰斯登二型衝鋒槍)
  const stenTubeMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x707b89,
      specular: 0xe0eaf8,
      shininess: 84,
    }),
  );
  const stenDarkMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x4a525e,
      specular: 0xafbccc,
      shininess: 62,
    }),
  );
  const stenMachinedMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xc0cad6,
      specular: 0xffffff,
      shininess: 116,
    }),
  );
  const stenWeldMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x786e63,
      specular: 0xb5aa9c,
      shininess: 46,
    }),
  );
  const stenBrassMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xefc34c,
      specular: 0xfff3b5,
      shininess: 114,
    }),
  );

  const stenGroup = new THREE.Group();
  stenGroup.position.set(0, -0.21, 0.08);
  stenGroup.rotation.x = Math.PI * 0.46;
  stenGroup.visible = false;
  rig.rightForearm.add(stenGroup);

  // 1. Rear Return-Spring Cap, Takedown Lock Stud & Welded T-Stock with Diagonal Gusset Brace
  const stenEndCapGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.028, 14));
  stenEndCapGeo.rotateX(Math.PI / 2);
  const stenEndCap = new THREE.Mesh(stenEndCapGeo, stenDarkMat);
  stenEndCap.position.set(0, 0.028, -0.072);
  stenGroup.add(stenEndCap);

  const stenLockStud = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 0.018, 8)),
    stenMachinedMat,
  );
  stenLockStud.position.set(0, 0.052, -0.072);
  stenGroup.add(stenLockStud);

  const stenStockSocket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.034, 0.036, 0.036)), stenWeldMat);
  stenStockSocket.position.set(0, 0.012, -0.088);
  stenGroup.add(stenStockSocket);

  const stenStockStemGeo = trackGeo(new THREE.CylinderGeometry(0.0115, 0.0115, 0.22, 10));
  stenStockStemGeo.rotateX(Math.PI / 2);
  const stenStockStem = new THREE.Mesh(stenStockStemGeo, stenTubeMat);
  stenStockStem.position.set(0, 0.012, -0.195);
  stenGroup.add(stenStockStem);

  // Angled reinforcing weld strut under the T-stock
  const stenStockGusset = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.01, 0.016, 0.135)), stenTubeMat);
  stenStockGusset.position.set(0, -0.022, -0.242);
  stenStockGusset.rotation.x = -0.34;
  stenGroup.add(stenStockGusset);

  const stenStockPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.114, 0.015)), stenDarkMat);
  stenStockPlate.position.set(0, -0.014, -0.308);
  stenGroup.add(stenStockPlate);

  const stenRearSlingLoop = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.012, 0.0025, 5, 10)), stenMachinedMat);
  stenRearSlingLoop.rotation.y = Math.PI / 2;
  stenRearSlingLoop.position.set(0.018, -0.048, -0.295);
  stenGroup.add(stenRearSlingLoop);

  // 2. Stamped Trigger Housing, Trigger Guard Loop, Curved Trigger & Cross-Bolt Fire Selector (R/A)
  const stenTriggerBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.044, 0.112)), stenDarkMat);
  stenTriggerBox.position.set(0, -0.016, -0.018);
  stenGroup.add(stenTriggerBox);

  const stenGuardBottom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.005, 0.056)), stenDarkMat);
  stenGuardBottom.position.set(0, -0.058, 0.014);
  stenGroup.add(stenGuardBottom);
  const stenGuardFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.03, 0.006)), stenDarkMat);
  stenGuardFront.position.set(0, -0.044, 0.041);
  stenGroup.add(stenGuardFront);
  const stenGuardRear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.026, 0.006)), stenDarkMat);
  stenGuardRear.position.set(0, -0.044, -0.014);
  stenGroup.add(stenGuardRear);

  const stenTriggerBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.024, 0.008)), stenMachinedMat);
  stenTriggerBlade.position.set(0, -0.042, 0.012);
  stenTriggerBlade.rotation.x = -0.26;
  stenGroup.add(stenTriggerBlade);

  const stenSelectorGeo = trackGeo(new THREE.CylinderGeometry(0.0055, 0.0055, 0.046, 8));
  stenSelectorGeo.rotateZ(Math.PI / 2);
  const stenSelectorPin = new THREE.Mesh(stenSelectorGeo, stenMachinedMat);
  stenSelectorPin.position.set(0, -0.018, -0.024);
  stenGroup.add(stenSelectorPin);

  // 3. Tubular Seamless Receiver + Cocking Track Slot + J-Safety Hook Notch + Rear Peep Sight
  const stenReceiverGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.295, 14));
  stenReceiverGeo.rotateX(Math.PI / 2);
  const stenReceiver = new THREE.Mesh(stenReceiverGeo, stenTubeMat);
  stenReceiver.position.set(0, 0.028, 0.08);
  stenGroup.add(stenReceiver);

  const stenWeldSeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.004, 0.27)), stenWeldMat);
  stenWeldSeam.position.set(0, 0.004, 0.08);
  stenGroup.add(stenWeldSeam);

  // Rear Peep Aperture Sight (ring welded to top rear receiver)
  const stenRearSightBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.014, 0.008)), stenDarkMat);
  stenRearSightBase.position.set(0, 0.052, -0.018);
  stenGroup.add(stenRearSightBase);
  const stenRearSightRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.007, 0.0024, 6, 12)), stenDarkMat);
  stenRearSightRing.position.set(0, 0.06, -0.018);
  stenGroup.add(stenRearSightRing);

  // Cocking Handle Travel Slot & J-Safety Hook Notch on Right Side (-X in 3rd person +Z space)
  const stenCockSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.01, 0.12)), c96BreechMat);
  stenCockSlot.position.set(-0.022, 0.032, 0.032);
  stenGroup.add(stenCockSlot);
  const stenSafetyNotch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.018, 0.012)), c96BreechMat);
  stenSafetyNotch.position.set(-0.022, 0.041, -0.026);
  stenGroup.add(stenSafetyNotch);

  // Dark right-side ejection port with stamped lip & machined cylindrical open bolt
  const stenEjectSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.024, 0.088)), c96BreechMat);
  stenEjectSlot.position.set(-0.022, 0.032, 0.135);
  stenGroup.add(stenEjectSlot);
  const stenPortLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.005, 0.092)), stenWeldMat);
  stenPortLip.position.set(-0.026, 0.045, 0.135);
  stenGroup.add(stenPortLip);

  const stenBolt = new THREE.Group();
  stenBolt.position.set(-0.024, 0.034, 0.05);
  const stenBoltCylGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.08, 10));
  stenBoltCylGeo.rotateX(Math.PI / 2);
  const stenBoltBody = new THREE.Mesh(stenBoltCylGeo, stenMachinedMat);
  stenBoltBody.position.set(0.012, -0.004, 0.072);
  stenBolt.add(stenBoltBody);
  const stenBoltHandleGeo = trackGeo(new THREE.CylinderGeometry(0.0055, 0.0062, 0.042, 8));
  stenBoltHandleGeo.rotateZ(Math.PI / 2);
  const stenBoltKnob = new THREE.Mesh(stenBoltHandleGeo, stenMachinedMat);
  stenBoltKnob.position.set(-0.012, 0.001, 0);
  stenBolt.add(stenBoltKnob);
  const stenBoltTip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.007, 7, 6)), stenMachinedMat);
  stenBoltTip.position.set(-0.033, 0.001, 0);
  stenBolt.add(stenBoltTip);
  stenGroup.add(stenBolt);

  const stenEjectAnchor = new THREE.Object3D();
  stenEjectAnchor.position.set(-0.036, 0.038, 0.145);
  stenGroup.add(stenEjectAnchor);

  // 4. Rotatable Magazine Sleeve Collar, Release Button & Detailed Fluted 32-Round 9mm Magazine (+X Left Side)
  const stenMagSleeveGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.068, 14));
  stenMagSleeveGeo.rotateX(Math.PI / 2);
  const stenMagSleeve = new THREE.Mesh(stenMagSleeveGeo, stenDarkMat);
  stenMagSleeve.position.set(0, 0.028, 0.175);
  stenGroup.add(stenMagSleeve);

  const stenMagCatch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.014, 8)), stenMachinedMat);
  stenMagCatch.position.set(0.022, 0.056, 0.175);
  stenGroup.add(stenMagCatch);

  const stenMagHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.044, 0.054)), stenDarkMat);
  stenMagHousing.position.set(0.044, 0.028, 0.175);
  stenGroup.add(stenMagHousing);

  const stenMagMouthLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.05, 0.06)), stenTubeMat);
  stenMagMouthLip.position.set(0.078, 0.028, 0.175);
  stenGroup.add(stenMagMouthLip);

  const stenSideMag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.242, 0.024, 0.041)), stenDarkMat);
  stenSideMag.position.set(0.194, 0.028, 0.175);
  stenGroup.add(stenSideMag);

  // Stamped longitudinal magazine strengthening ribs + detachable floorplate + 3 brass witness dots
  const stenMagRib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.028, 0.01)), stenTubeMat);
  stenMagRib.position.set(0.194, 0.028, 0.175);
  stenGroup.add(stenMagRib);
  const stenMagFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.03, 0.048)), stenTubeMat);
  stenMagFloor.position.set(0.317, 0.028, 0.175);
  stenGroup.add(stenMagFloor);
  const stenWitnessGeo = trackGeo(new THREE.CylinderGeometry(0.0042, 0.0042, 0.004, 7));
  stenWitnessGeo.rotateX(Math.PI / 2);
  for (const wx of [0.135, 0.195, 0.255]) {
    const dot = new THREE.Mesh(stenWitnessGeo, stenBrassMat);
    dot.position.set(wx, 0.028, 0.154);
    stenGroup.add(dot);
  }

  // 5. Large Knurled Barrel Retaining Nut + Perforated Shroud (Real Circular Cooling Ports!) + Winged Front Sight + Crowned Barrel
  const stenBarrelNutGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.036, 14));
  stenBarrelNutGeo.rotateX(Math.PI / 2);
  const stenBarrelNut = new THREE.Mesh(stenBarrelNutGeo, stenTubeMat);
  stenBarrelNut.position.set(0, 0.028, 0.222);
  stenGroup.add(stenBarrelNut);

  const stenKnurlRibGeo = trackGeo(new THREE.BoxGeometry(0.005, 0.005, 0.032));
  for (let kr = 0; kr < 8; kr++) {
    const a = (kr / 8) * Math.PI * 2;
    const rib = new THREE.Mesh(stenKnurlRibGeo, stenMachinedMat);
    rib.position.set(Math.cos(a) * 0.0295, 0.028 + Math.sin(a) * 0.0295, 0.222);
    rib.rotation.z = a;
    stenGroup.add(rib);
  }

  const stenShroudGeo = trackGeo(new THREE.CylinderGeometry(0.0215, 0.0215, 0.176, 14));
  stenShroudGeo.rotateX(Math.PI / 2);
  const stenShroud = new THREE.Mesh(stenShroudGeo, stenDarkMat);
  stenShroud.position.set(0, 0.028, 0.32);
  stenGroup.add(stenShroud);

  // Staggered dark circular ventilation holes with metallic rims along barrel jacket
  const stenHoleGeo = trackGeo(new THREE.CylinderGeometry(0.0072, 0.0072, 0.004, 8));
  const stenHoleRimGeo = trackGeo(new THREE.TorusGeometry(0.0076, 0.0014, 5, 10));
  for (let row = 0; row < 4; row++) {
    const hz = 0.262 + row * 0.037;
    const angles = row % 2 === 0 ? [0.55, Math.PI - 0.55, Math.PI + 0.55, -0.55] : [0, Math.PI / 2, Math.PI];
    for (let ai = 0; ai < angles.length; ai++) {
      const ang = angles[ai];
      const cx = Math.cos(ang) * 0.021;
      const cy = 0.028 + Math.sin(ang) * 0.021;
      const hole = new THREE.Mesh(stenHoleGeo, c96BreechMat);
      hole.position.set(cx, cy, hz);
      hole.rotation.z = ang - Math.PI / 2;
      stenGroup.add(hole);
      const rim = new THREE.Mesh(stenHoleRimGeo, stenTubeMat);
      rim.position.set(Math.cos(ang) * 0.0222, 0.028 + Math.sin(ang) * 0.0222, hz);
      rim.lookAt(Math.cos(ang) * 1.0, 0.028 + Math.sin(ang) * 1.0, hz);
      stenGroup.add(rim);
    }
  }

  const stenShroudCollarGeo = trackGeo(new THREE.CylinderGeometry(0.0238, 0.0238, 0.018, 14));
  stenShroudCollarGeo.rotateX(Math.PI / 2);
  const stenShroudFrontCollar = new THREE.Mesh(stenShroudCollarGeo, stenTubeMat);
  stenShroudFrontCollar.position.set(0, 0.028, 0.402);
  stenGroup.add(stenShroudFrontCollar);

  const stenFrontSlingLoop = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.012, 0.0025, 5, 10)), stenMachinedMat);
  stenFrontSlingLoop.position.set(0.016, 0.008, 0.395);
  stenGroup.add(stenFrontSlingLoop);

  // Winged Barleycorn Front Sight Blade
  const stenFrontSightBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.008, 0.018)), stenDarkMat);
  stenFrontSightBase.position.set(0, 0.05, 0.394);
  stenGroup.add(stenFrontSightBase);
  const stenFrontSight = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.0045, 0.018, 4)), stenMachinedMat);
  stenFrontSight.position.set(0, 0.06, 0.394);
  stenGroup.add(stenFrontSight);
  for (const sx of [-0.01, 0.01]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0035, 0.018, 0.015)), stenDarkMat);
    ear.position.set(sx, 0.058, 0.394);
    ear.rotation.z = sx > 0 ? 0.14 : -0.14;
    stenGroup.add(ear);
  }

  // Exposed 9mm Steel Barrel + Stepped Muzzle Crown
  const stenBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.0108, 0.0112, 0.165, 12));
  stenBarrelGeo.rotateX(Math.PI / 2);
  const stenBarrel = new THREE.Mesh(stenBarrelGeo, stenTubeMat);
  stenBarrel.position.set(0, 0.028, 0.482);
  stenGroup.add(stenBarrel);

  const stenMuzzleCrownGeo = trackGeo(new THREE.CylinderGeometry(0.0125, 0.0122, 0.014, 12));
  stenMuzzleCrownGeo.rotateX(Math.PI / 2);
  const stenMuzzleCrown = new THREE.Mesh(stenMuzzleCrownGeo, stenMachinedMat);
  stenMuzzleCrown.position.set(0, 0.028, 0.56);
  stenGroup.add(stenMuzzleCrown);

  const stenMuzzleAnchor = new THREE.Object3D();
  stenMuzzleAnchor.position.set(0, 0.028, 0.57);
  stenGroup.add(stenMuzzleAnchor);

  const stenFlashGeo = trackGeo(new THREE.ConeGeometry(0.125, 0.42, 7));
  stenFlashGeo.rotateX(Math.PI / 2);
  const stenMuzzleFlash = new THREE.Mesh(stenFlashGeo, muzzleMat);
  stenMuzzleFlash.position.set(0, 0.028, 0.71);
  stenMuzzleFlash.visible = false;
  stenGroup.add(stenMuzzleFlash);

  mergeStaticMeshesByMaterial(stenGroup, {
    skip: new Set<THREE.Object3D>([stenBolt, stenMuzzleFlash]),
    trackGeo,
  });

  // 8D. Right Hand Alternate Weapon: True Real-World Austrian Glock 18C Gen-3 (現實原版格洛克 18C 手槍 — 一體成型防滑握把＋原廠平齊17發彈匣＋斜角滑套＋真實退殼窗槍管閉鎖塊)
  const glockPolymerMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x3b414a,
      specular: 0x6a7482,
      shininess: 28,
    }),
  );
  const glockStippleMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x282d35,
      specular: 0x424a56,
      shininess: 14,
    }),
  );
  const glockSlideMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x515a67,
      specular: 0xc2d0e2,
      shininess: 78,
    }),
  );
  const glockBarrelSteelMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x8692a2,
      specular: 0xeef5ff,
      shininess: 108,
    }),
  );
  const glockSightWhiteMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf8fbff,
    }),
  );
  const glockEngraveMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: getGlockSlideEngravingTex(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );

  const glock18Group = new THREE.Group();
  glock18Group.position.set(0, -0.21, 0.09);
  glock18Group.rotation.x = Math.PI * 0.46;
  glock18Group.visible = false;
  rig.rightForearm.add(glock18Group);

  // 1. Continuous Molded 1-Piece Glock Gen-3 Polymer Frame (Ergonomic 22° Grip + Finger Grooves + Hollow Undercut Trigger Guard)
  const g18FrameMesh = new THREE.Mesh(
    createRealGlockFrameGeo(1.06, 1, trackGeo),
    glockPolymerMat,
  );
  glock18Group.add(g18FrameMesh);

  // Matte RTF grip side stippling panels + single-slot Glock Universal accessory rail notch
  const g18GripStipple = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0308, 0.078, 0.034)), glockStippleMat);
  g18GripStipple.position.set(0, -0.068, -0.022);
  g18GripStipple.rotation.x = -0.35;
  glock18Group.add(g18GripStipple);

  // Seamless polymer dust-cover extension matching the shortened Glock 18 slide tip
  const g18DustExt = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0292, 0.022, 0.032)),
    glockPolymerMat,
  );
  g18DustExt.position.set(0, 0.0165, 0.188);
  glock18Group.add(g18DustExt);

  const g18RailNotch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0302, 0.0045, 0.009)), c96BreechMat);
  g18RailNotch.position.set(0, 0.007, 0.18);
  glock18Group.add(g18RailNotch);

  // Authentic Flush-Fit 17-Round Factory Glock Magazine Floorplate (clean real-world proportion!)
  const g18MagFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.011, 0.056)), glockStippleMat);
  g18MagFloor.position.set(0, -0.129, -0.04);
  g18MagFloor.rotation.x = -0.26;
  glock18Group.add(g18MagFloor);

  // Authentic Safe-Action Dual-Blade Trigger + 3 Steel Frame Cross-Pins + Takedown Lock + Left Slide Stop
  const g18TriggerShoe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.024, 0.0075)), glockStippleMat);
  g18TriggerShoe.position.set(0, -0.009, 0.048);
  g18TriggerShoe.rotation.x = -0.28;
  glock18Group.add(g18TriggerShoe);

  const g18PinGeo = trackGeo(new THREE.CylinderGeometry(0.0024, 0.0024, 0.031, 8));
  g18PinGeo.rotateZ(Math.PI / 2);
  for (const [py, pz] of [
    [0.019, 0.04],
    [0.013, 0.048],
    [0.017, -0.02],
  ]) {
    const pin = new THREE.Mesh(g18PinGeo, glockBarrelSteelMat);
    pin.position.set(0, py, pz);
    glock18Group.add(pin);
  }
  const g18SlideStop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0038, 0.0085, 0.032)), glockSlideMat);
  g18SlideStop.position.set(0.016, 0.025, 0.03);
  glock18Group.add(g18SlideStop);

  // 2. Cold-Hammer-Forged Steel Barrel, Flush Square Chamber Locking Hood & Captive Recoil Guide Rod Nose
  const g18InnerBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.0086, 0.0086, 0.214, 12));
  g18InnerBarrelGeo.rotateX(Math.PI / 2);
  const g18InnerBarrel = new THREE.Mesh(g18InnerBarrelGeo, glockBarrelSteelMat);
  g18InnerBarrel.position.set(0, 0.041, 0.098);
  glock18Group.add(g18InnerBarrel);

  // Authentic flush square Glock barrel locking hood sitting visibly inside the open ejection port!
  const g18ChamberHood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0225, 0.018, 0.044)), glockBarrelSteelMat);
  g18ChamberHood.position.set(-0.002, 0.0445, 0.072);
  glock18Group.add(g18ChamberHood);

  const g18GuideRodGeo = trackGeo(new THREE.CylinderGeometry(0.0046, 0.0046, 0.145, 8));
  g18GuideRodGeo.rotateX(Math.PI / 2);
  const g18GuideRod = new THREE.Mesh(g18GuideRodGeo, glockBarrelSteelMat);
  g18GuideRod.position.set(0, 0.03, 0.128);
  glock18Group.add(g18GuideRod);

  // 3. Slim Realistic Extruded Beveled nDLC Tenifer Glock 18C Slide (True Open Ejection Port Cutout!)
  const glock18Slide = new THREE.Group();
  glock18Slide.position.set(0, 0.042, 0.072);
  glock18Group.add(glock18Slide);

  // Rear slide body (-0.120..-0.022, flush with frame rear) + Front slide body (+0.022..+0.132)
  const g18SlideRear = new THREE.Mesh(
    createRealGlockSlideSectionGeo(0.0285, 0.025, 0.098, 0.0038, trackGeo),
    glockSlideMat,
  );
  g18SlideRear.position.set(0, 0, -0.071);
  glock18Slide.add(g18SlideRear);

  const g18SlideFront = new THREE.Mesh(
    createRealGlockSlideSectionGeo(0.0285, 0.025, 0.11, 0.0038, trackGeo),
    glockSlideMat,
  );
  g18SlideFront.position.set(0, 0, 0.077);
  glock18Slide.add(g18SlideFront);

  const g18SlideLeftWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0075, 0.024, 0.046)), glockSlideMat);
  g18SlideLeftWall.position.set(0.0105, 0, 0.0);
  glock18Slide.add(g18SlideLeftWall);

  const g18SlideRightSill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0285, 0.007, 0.046)), glockSlideMat);
  g18SlideRightSill.position.set(0, -0.009, 0.0);
  glock18Slide.add(g18SlideRightSill);

  // Laser-engraved "GLOCK 18C AUSTRIA 9x19" left slide markings (+X in 3P, clear of ejection port seam)
  const g18LeftMark = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.092, 0.018)), glockEngraveMat);
  g18LeftMark.rotation.y = Math.PI / 2;
  g18LeftMark.position.set(0.0148, 0.0, 0.075);
  glock18Slide.add(g18LeftMark);

  // Machined external steel extractor claw (-X right side in 3P) + 6 indented rear slide serrations
  const g18Extractor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0035, 0.0055, 0.032)), glockBarrelSteelMat);
  g18Extractor.position.set(-0.0142, 0.003, -0.036);
  glock18Slide.add(g18Extractor);

  const g18SerrGeo = trackGeo(new THREE.BoxGeometry(0.0298, 0.02, 0.0026));
  for (let sr = 0; sr < 6; sr++) {
    const rib = new THREE.Mesh(g18SerrGeo, c96BreechMat);
    rib.position.set(0, -0.001, -0.068 - sr * 0.0076);
    glock18Slide.add(rib);
  }

  // Glock 18C top slide compensator cutout window + compact left-rear rotary full-auto selector
  const g18CompWindow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.0038, 0.028)), c96BreechMat);
  g18CompWindow.position.set(0, 0.0124, 0.095);
  glock18Slide.add(g18CompWindow);

  const g18SelectorDrum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0068, 0.0068, 0.0065, 10)), glockBarrelSteelMat);
  g18SelectorDrum.rotation.z = Math.PI / 2;
  g18SelectorDrum.position.set(0.0155, 0.001, -0.101);
  glock18Slide.add(g18SelectorDrum);
  const g18SelectorPaddle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.004, 0.0065, 0.017)), glockSlideMat);
  g18SelectorPaddle.position.set(0.0172, -0.002, -0.107);
  g18SelectorPaddle.rotation.x = 0.25;
  glock18Slide.add(g18SelectorPaddle);

  // Recessed muzzle bore + factory contrast iron sights
  const g18MuzzleBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0056, 10)), c96BreechMat);
  g18MuzzleBore.position.set(0, 0, 0.1328);
  glock18Slide.add(g18MuzzleBore);

  const g18FrontSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0048, 0.0085, 0.009)), glockSightWhiteMat);
  g18FrontSight.position.set(0, 0.0165, 0.118);
  glock18Slide.add(g18FrontSight);

  const g18RearSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.0085, 0.009)), glockPolymerMat);
  g18RearSight.position.set(0, 0.0165, -0.109);
  glock18Slide.add(g18RearSight);

  const glock18EjectAnchor = new THREE.Object3D();
  glock18EjectAnchor.position.set(-0.024, 0.048, 0.074);
  glock18Group.add(glock18EjectAnchor);

  const glock18MuzzleAnchor = new THREE.Object3D();
  glock18MuzzleAnchor.position.set(0, 0.042, 0.215);
  glock18Group.add(glock18MuzzleAnchor);

  const g18FlashGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.34, 7));
  g18FlashGeo.rotateX(Math.PI / 2);
  const glock18MuzzleFlash = new THREE.Mesh(g18FlashGeo, muzzleMat);
  glock18MuzzleFlash.position.set(0, 0.042, 0.35);
  glock18MuzzleFlash.visible = false;
  glock18Group.add(glock18MuzzleFlash);

  mergeStaticMeshesByMaterial(glock18Slide, { trackGeo });
  mergeStaticMeshesByMaterial(glock18Group, {
    skip: new Set<THREE.Object3D>([glock18Slide, glock18MuzzleFlash]),
    trackGeo,
  });

  // 8E. Right Hand Alternate Weapon: Iconic WWII PPSh-41 Submachine Gun (波波沙-41 衝鋒槍 — 樺木槍托＋71發鋼製大彈鼓＋多孔散熱槍管護套)
  const ppshWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b562e,
      roughness: 0.56,
      metalness: 0.06,
    }),
  );
  const ppshWoodGrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x673c1c,
      roughness: 0.62,
      metalness: 0.04,
    }),
  );
  const ppshSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e2228,
      roughness: 0.34,
      metalness: 0.88,
    }),
  );
  const ppshDrumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2f37,
      roughness: 0.38,
      metalness: 0.85,
    }),
  );
  const ppshBoltChromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbec5ce,
      roughness: 0.24,
      metalness: 0.94,
    }),
  );

  const ppshGroup = new THREE.Group();
  ppshGroup.position.set(0, -0.21, 0.08);
  ppshGroup.rotation.x = Math.PI * 0.46;
  ppshGroup.visible = false;
  rig.rightForearm.add(ppshGroup);

  // 1. Soviet Birch Wood Semi-Pistol-Grip Stock & Stamped Steel Buttplate
  const ppshStockWrist = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.056, 0.085)), ppshWoodMat);
  ppshStockWrist.position.set(0, -0.025, -0.02);
  ppshStockWrist.rotation.x = 0.28;
  ppshGroup.add(ppshStockWrist);

  const ppshStockBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.088, 0.22)), ppshWoodMat);
  ppshStockBody.position.set(0, -0.028, -0.155);
  ppshStockBody.rotation.x = 0.14;
  ppshGroup.add(ppshStockBody);

  const ppshStockGrain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.039, 0.018, 0.2)), ppshWoodGrainMat);
  ppshStockGrain.position.set(0, -0.024, -0.155);
  ppshStockGrain.rotation.x = 0.14;
  ppshGroup.add(ppshStockGrain);

  const ppshButtplate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.104, 0.014)), ppshSteelMat);
  ppshButtplate.position.set(0, -0.04, -0.264);
  ppshButtplate.rotation.x = 0.12;
  ppshGroup.add(ppshButtplate);

  // Wooden Fore-Stock cradle underneath receiver & magwell
  const ppshForeStock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.044, 0.23)), ppshWoodMat);
  ppshForeStock.position.set(0, 0.004, 0.13);
  ppshGroup.add(ppshForeStock);

  // Trigger guard loop & curved trigger
  const ppshGuard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.006, 0.058)), ppshSteelMat);
  ppshGuard.position.set(0, -0.048, 0.048);
  ppshGroup.add(ppshGuard);
  const ppshTrigger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.024, 0.008)), ppshBoltChromeMat);
  ppshTrigger.position.set(0, -0.032, 0.044);
  ppshTrigger.rotation.x = -0.26;
  ppshGroup.add(ppshTrigger);

  // 2. Stamped Blued-Steel Upper Receiver, Top Ejection Port & Reciprocating Chrome Bolt
  const ppshReceiver = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.04, 0.21)), ppshSteelMat);
  ppshReceiver.position.set(0, 0.032, 0.105);
  ppshGroup.add(ppshReceiver);

  const ppshTopCoverGeo = trackGeo(new THREE.CylinderGeometry(0.019, 0.019, 0.21, 12, 1, false, -Math.PI * 0.5, Math.PI));
  ppshTopCoverGeo.rotateX(-Math.PI / 2);
  const ppshTopCover = new THREE.Mesh(ppshTopCoverGeo, ppshSteelMat);
  ppshTopCover.position.set(0, 0.046, 0.105);
  ppshGroup.add(ppshTopCover);

  // Open top ejection slot + reciprocating chrome bolt handle (-X right side in 3P)
  const ppshEjectSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.012, 0.068)), c96BreechMat);
  ppshEjectSlot.position.set(-0.006, 0.057, 0.132);
  ppshGroup.add(ppshEjectSlot);

  const ppshBolt = new THREE.Group();
  ppshBolt.position.set(0, 0.042, 0.12);
  const ppshBoltBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.062, 10)), ppshBoltChromeMat);
  ppshBoltBody.rotation.x = Math.PI / 2;
  ppshBolt.add(ppshBoltBody);
  const ppshBoltHandle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.01, 0.012)), ppshBoltChromeMat);
  ppshBoltHandle.position.set(-0.024, 0.0, -0.01);
  ppshBolt.add(ppshBoltHandle);
  ppshGroup.add(ppshBolt);

  // L-shaped Rear Flip Sight & Front Pivot Hinge Pin
  const ppshRearSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.014, 0.016)), ppshSteelMat);
  ppshRearSight.position.set(0, 0.065, 0.028);
  ppshGroup.add(ppshRearSight);
  const ppshHingePin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.046, 8)), ppshBoltChromeMat);
  ppshHingePin.rotation.z = Math.PI / 2;
  ppshHingePin.position.set(0, 0.026, 0.215);
  ppshGroup.add(ppshHingePin);

  // 3. Iconic 71-Round Circular Steel Drum Magazine + Ribbed Housing + Winding Key
  const ppshMagTower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.056, 0.038)), ppshDrumMat);
  ppshMagTower.position.set(0, -0.018, 0.2);
  ppshGroup.add(ppshMagTower);

  const ppshDrumGeo = trackGeo(new THREE.CylinderGeometry(0.082, 0.082, 0.042, 20));
  ppshDrumGeo.rotateX(Math.PI / 2);
  const ppshDrum = new THREE.Mesh(ppshDrumGeo, ppshDrumMat);
  ppshDrum.position.set(0, -0.095, 0.2);
  ppshGroup.add(ppshDrum);

  const ppshDrumRibGeo = trackGeo(new THREE.TorusGeometry(0.058, 0.0038, 6, 20));
  for (const rz of [0.178, 0.222]) {
    const rib = new THREE.Mesh(ppshDrumRibGeo, ppshSteelMat);
    rib.position.set(0, -0.095, rz);
    ppshGroup.add(rib);
  }
  const ppshDrumHub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.048, 12)), ppshSteelMat);
  ppshDrumHub.rotation.x = Math.PI / 2;
  ppshDrumHub.position.set(0, -0.095, 0.2);
  ppshGroup.add(ppshDrumHub);
  const ppshDrumLatch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.036, 0.008)), ppshBoltChromeMat);
  ppshDrumLatch.position.set(0, -0.095, 0.226);
  ppshGroup.add(ppshDrumLatch);

  // 4. Perforated Steel Barrel Cooling Shroud with Integral Slanted Muzzle Compensator
  const ppshShroudGeo = trackGeo(new THREE.CylinderGeometry(0.021, 0.021, 0.295, 14));
  ppshShroudGeo.rotateX(Math.PI / 2);
  const ppshShroud = new THREE.Mesh(ppshShroudGeo, ppshSteelMat);
  ppshShroud.position.set(0, 0.038, 0.358);
  ppshGroup.add(ppshShroud);

  // Inner barrel protruding slightly inside shroud
  const ppshInnerBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.0095, 0.285, 10));
  ppshInnerBarrelGeo.rotateX(Math.PI / 2);
  const ppshInnerBarrel = new THREE.Mesh(ppshInnerBarrelGeo, c96BreechMat);
  ppshInnerBarrel.position.set(0, 0.038, 0.355);
  ppshGroup.add(ppshInnerBarrel);

  // Stamped Oval-Slotted Cooling Ports along both flanks & top of barrel jacket
  const ppshSlotGeo = trackGeo(new THREE.BoxGeometry(0.005, 0.011, 0.026));
  for (let ps = 0; ps < 6; ps++) {
    const sz = 0.245 + ps * 0.039;
    const slotL = new THREE.Mesh(ppshSlotGeo, c96BreechMat);
    slotL.position.set(0.02, 0.041, sz);
    ppshGroup.add(slotL);
    const slotR = new THREE.Mesh(ppshSlotGeo, c96BreechMat);
    slotR.position.set(-0.02, 0.041, sz);
    ppshGroup.add(slotR);
    const slotTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.01, 0.004, 0.022)), c96BreechMat);
    slotTop.position.set(0, 0.058, sz);
    ppshGroup.add(slotTop);
  }

  // Integral Slanted PPSh-41 Muzzle Brake Face + Hooded Blade Front Sight
  const ppshCompFace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.042, 0.022)), ppshSteelMat);
  ppshCompFace.position.set(0, 0.038, 0.51);
  ppshCompFace.rotation.x = 0.26;
  ppshGroup.add(ppshCompFace);

  const ppshFrontHood = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.02, 10, 1, true)), ppshSteelMat);
  ppshFrontHood.rotation.x = Math.PI / 2;
  ppshFrontHood.position.set(0, 0.065, 0.482);
  ppshGroup.add(ppshFrontHood);
  const ppshFrontBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0036, 0.012, 0.01)), ppshBoltChromeMat);
  ppshFrontBlade.position.set(0, 0.063, 0.482);
  ppshGroup.add(ppshFrontBlade);

  const ppshEjectAnchor = new THREE.Object3D();
  ppshEjectAnchor.position.set(-0.022, 0.066, 0.135);
  ppshGroup.add(ppshEjectAnchor);

  const ppshMuzzleAnchor = new THREE.Object3D();
  ppshMuzzleAnchor.position.set(0, 0.038, 0.525);
  ppshGroup.add(ppshMuzzleAnchor);

  const ppshFlashGeo = trackGeo(new THREE.ConeGeometry(0.135, 0.44, 7));
  ppshFlashGeo.rotateX(Math.PI / 2);
  const ppshMuzzleFlash = new THREE.Mesh(ppshFlashGeo, muzzleMat);
  ppshMuzzleFlash.position.set(0, 0.038, 0.67);
  ppshMuzzleFlash.visible = false;
  ppshGroup.add(ppshMuzzleFlash);

  mergeStaticMeshesByMaterial(ppshBolt, { trackGeo });
  mergeStaticMeshesByMaterial(ppshGroup, {
    skip: new Set<THREE.Object3D>([ppshBolt, ppshMuzzleFlash]),
    trackGeo,
  });

  // 8F. Right Hand Alternate Weapon: WWII German Erma Werke MP40 9x19mm SMG (二戰德國 MP40 衝鋒槍)
  const mp40Group = new THREE.Group();
  mp40Group.position.set(0, -0.21, 0.08);
  mp40Group.rotation.x = Math.PI * 0.46;
  mp40Group.visible = false;
  rig.rightForearm.add(mp40Group);

  const {
    boltGroup: mp40Bolt,
    muzzleAnchor: mp40MuzzleAnchor,
    ejectAnchor: mp40EjectAnchor,
    muzzleFlash: mp40MuzzleFlash,
  } = populateMp40Assembly(mp40Group, 1, false, trackGeo, trackMat, muzzleMat);

  mergeStaticMeshesByMaterial(mp40Bolt, { trackGeo });
  mergeStaticMeshesByMaterial(mp40Group, {
    skip: new Set<THREE.Object3D>([mp40Bolt, mp40MuzzleFlash]),
    trackGeo,
  });

  // 8G. Right Hand Alternate Weapon: Type 73 / ZB-26 7.92mm Light Machine Gun (73式 / 捷克式輕機槍)
  const type73Group = new THREE.Group();
  type73Group.position.set(0, -0.2, 0.08);
  type73Group.rotation.x = Math.PI * 0.46;
  type73Group.visible = false;
  rig.rightForearm.add(type73Group);

  const {
    boltGroup: type73Bolt,
    muzzleAnchor: type73MuzzleAnchor,
    ejectAnchor: type73EjectAnchor,
    muzzleFlash: type73MuzzleFlash,
  } = populateType73Assembly(type73Group, 1, false, trackGeo, trackMat, muzzleMat);

  mergeStaticMeshesByMaterial(type73Bolt, { trackGeo });
  mergeStaticMeshesByMaterial(type73Group, {
    skip: new Set<THREE.Object3D>([type73Bolt, type73MuzzleFlash]),
    trackGeo,
  });

  // 9. Left Hand: Ceremonial Generalissimo Saber (中正劍)
  const saberGroup = new THREE.Group();
  saberGroup.position.set(0.02, -0.21, 0.06);
  saberGroup.rotation.set(Math.PI * 0.42, 0, 0);
  rig.leftForearm.add(saberGroup);

  const hiltGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.16, 7));
  const hilt = new THREE.Mesh(hiltGeo, goldTrimMat);
  hilt.position.set(0, 0, -0.02);
  hilt.rotation.x = Math.PI / 2;
  saberGroup.add(hilt);

  const guardGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.026, 0.024));
  const sGuard = new THREE.Mesh(guardGeo, goldTrimMat);
  sGuard.position.set(0, 0, 0.065);
  saberGroup.add(sGuard);

  const bladeGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.044, 0.86));
  const saberBlade = new THREE.Mesh(bladeGeo, mats.steelBlade);
  saberBlade.position.set(0, 0, 0.5);
  saberGroup.add(saberBlade);

  mergeStaticMeshesByMaterial(saberGroup, {
    skip: new Set<THREE.Object3D>([saberBlade]),
    trackGeo,
  });

  // 9b. Heroic National Revolutionary Army Flag (國民革命軍旗) carried at Chiang's true left side (+X)
  const nraFlagGroup = new THREE.Group();
  nraFlagGroup.position.set(0.34, 0.14, 0.16);
  nraFlagGroup.rotation.set(0.08, 0, -0.06);
  rig.torso.add(nraFlagGroup);

  const flagPoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c361a,
      roughness: 0.62,
      metalness: 0.08,
    }),
  );
  const flagTasselMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb81f1a,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );

  // Lacquered timber flagpole shaft
  const nraPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.022, 0.028, 2.66, 8)),
    flagPoleMat,
  );
  nraPole.position.set(0, 1.05, 0);
  nraFlagGroup.add(nraPole);

  // Brass hand-grip collar where Chiang's left gloved hand holds the standard
  const nraGripCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8)),
    goldTrimMat,
  );
  nraGripCollar.position.set(0, 0.16, 0);
  nraFlagGroup.add(nraGripCollar);

  // Gilded spearhead finial + crimson silk tassel (紅纓)
  const nraFinialBase = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.042, 8, 8)),
    goldTrimMat,
  );
  nraFinialBase.position.set(0, 2.39, 0);
  nraFlagGroup.add(nraFinialBase);

  const nraFinialTip = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.038, 0.18, 6)),
    goldTrimMat,
  );
  nraFinialTip.position.set(0, 2.51, 0);
  nraFlagGroup.add(nraFinialTip);

  const nraTassel = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.068, 0.22, 8)),
    flagTasselMat,
  );
  nraTassel.position.set(0, 2.26, 0);
  nraFlagGroup.add(nraTassel);

  // Vellum-style XPBD cloth battle flag (國民革命軍旗)
  const nraFlagCloth = createHoistedFlagGeometry(1.18, 0.8, 10, 6);
  const nraFlagMesh = new THREE.Mesh(nraFlagCloth.geometry, mats.nraArmyFlag);
  nraFlagMesh.position.set(0.01, 1.93, 0);
  nraFlagMesh.castShadow = true;
  nraFlagGroup.add(nraFlagMesh);

  // 10. Ground Golden-Blue Command Aura Ring + Floating KMT Emblem Marker (visible when player controls Chiang)
  const auraGroup = new THREE.Group();
  auraGroup.visible = false;
  rig.root.add(auraGroup);

  const outerRingGeo = trackGeo(new THREE.RingGeometry(0.62, 0.76, 32));
  outerRingGeo.rotateX(-Math.PI / 2);
  const outerRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4c44e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const auraOuterRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  auraOuterRing.position.y = 0.05;
  auraGroup.add(auraOuterRing);

  const innerRingGeo = trackGeo(new THREE.RingGeometry(0.46, 0.56, 32));
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x1d4e89,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  const auraInnerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  auraInnerRing.position.y = 0.046;
  auraGroup.add(auraInnerRing);

  const starMarkerGeo = trackGeo(new THREE.CircleGeometry(0.2, 20));
  const auraStar = new THREE.Mesh(starMarkerGeo, mats.kmtEmblem);
  auraStar.position.set(0, 2.38, 0);
  auraGroup.add(auraStar);

  // 11. Expanding Rally Shockwave Ring (舉劍號令光波)
  const rallyWaveGeo = trackGeo(new THREE.RingGeometry(0.8, 1.12, 36));
  rallyWaveGeo.rotateX(-Math.PI / 2);
  const rallyWaveMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf8d068,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      userData: { dynamicMaterial: true },
    }),
  );
  const rallyWaveRing = new THREE.Mesh(rallyWaveGeo, rallyWaveMat);
  rallyWaveRing.position.y = 0.08;
  rallyWaveRing.visible = false;

  // 12. Dedicated Golden Tracer Bolts (8 pooled slots for C96 & full-auto AK-47, zero GC)
  const boltGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.06, 0.85));
  const boltMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const tracerBolts = Array.from({ length: 22 }, () => {
    const mesh = new THREE.Mesh(boltGeo, boltMat);
    mesh.visible = false;
    return {
      mesh,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      startTime: -10,
      flightDur: 0.08,
      active: false,
      hitApplied: true,
      isHeadshot: false,
      targetKind: 'none' as 'none' | 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship',
      targetIdx: -1,
    };
  });

  // 13. Pooled Bullet Impact Sparks (visible hit feedback right at the exact crosshair impact point)
  const impactSparkGeo = trackGeo(new THREE.OctahedronGeometry(0.11, 0));
  const impactSparks = Array.from({ length: 22 }, () => {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe488,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const mesh = new THREE.Mesh(impactSparkGeo, mat);
    mesh.visible = false;
    return {
      mesh,
      mat,
      startTime: -10,
      active: false,
      isEnemyHit: false,
    };
  });

  optimizeCraftsmanRig(
    rig,
    new Set<THREE.Object3D>([
      capePivot,
      pistolGroup,
      deagleGroup,
      benelliM4Group,
      ak47Group,
      sovietAk47Group,
      huochongGroup,
      stenGroup,
      glock18Group,
      ppshGroup,
      mp40Group,
      type73Group,
      saberGroup,
      nraFlagGroup,
      auraGroup,
      leftFootwear.group,
      rightFootwear.group,
    ]),
    trackGeo,
  );

  return {
    rig,
    capePivot,
    pistolGroup,
    pistolMuzzleAnchor,
    pistolMuzzleFlash,
    c96Bolt,
    c96EjectAnchor,
    deagleGroup,
    deagleMuzzleAnchor,
    deagleMuzzleFlash,
    deagleSlide,
    deagleMag,
    deagleEjectAnchor,
    benelliM4Group,
    benelliM4MuzzleAnchor,
    benelliM4MuzzleFlash,
    benelliM4Bolt,
    benelliM4ReloadShell,
    benelliM4EjectAnchor,
    ak47Group,
    ak47MuzzleAnchor,
    ak47MuzzleFlash,
    ak47Bolt,
    ak47EjectAnchor,
    sovietAk47Group,
    sovietAk47MuzzleAnchor,
    sovietAk47MuzzleFlash,
    sovietAk47Bolt,
    sovietAk47Mag,
    sovietAk47EjectAnchor,
    huochongGroup,
    huochongMuzzleAnchor,
    huochongMuzzleFlash,
    huochongEjectAnchor,
    stenGroup,
    stenMuzzleAnchor,
    stenMuzzleFlash,
    stenBolt,
    stenEjectAnchor,
    glock18Group,
    glock18MuzzleAnchor,
    glock18MuzzleFlash,
    glock18Slide,
    glock18EjectAnchor,
    ppshGroup,
    ppshMuzzleAnchor,
    ppshMuzzleFlash,
    ppshBolt,
    ppshEjectAnchor,
    mp40Group,
    mp40MuzzleAnchor,
    mp40MuzzleFlash,
    mp40Bolt,
    mp40EjectAnchor,
    type73Group,
    type73MuzzleAnchor,
    type73MuzzleFlash,
    type73Bolt,
    type73EjectAnchor,
    saberGroup,
    saberBlade,
    nraFlagGroup,
    nraFlagMesh,
    nraFlagCloth,
    auraGroup,
    auraOuterRing,
    auraStar,
    rallyWaveRing,
    rallyWaveMat,
    tracerBolts,
    impactSparks,
    applyShoeStyle,
  };
}

export interface ChiangFpViewmodelHandle {
  group: THREE.Group;
  update: (
    elapsedSec: number,
    deltaSec: number,
    visible: boolean,
    moving: boolean,
    sprinting: boolean,
    firing: boolean,
    rallying: boolean,
    weapon?: ChiangWeaponType,
    aiming?: boolean,
    shotSeq?: number,
    reloading?: boolean,
    reloadProgress?: number,
  ) => void;
}

/**
 * First-Person Viewmodel for Generalissimo Chiang Kai-shek:
 * Attached directly to the eye camera so the player sees Chiang's white-gloved right hand
 * aiming his Mauser C96 Broomhandle pistol and his left hand raising the golden-hilted
 * Ceremonial Saber (中正劍) during rallies.
 */
export function buildChiangFirstPersonViewmodel(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): ChiangFpViewmodelHandle {
  const group = new THREE.Group();
  group.visible = false;

  const tunicMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6c6c46,
      roughness: 0.74,
      metalness: 0.05,
    }),
  );
  const gloveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f2ea,
      roughness: 0.55,
      metalness: 0.02,
    }),
  );
  const goldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf0c14b,
      emissive: 0x5c3d04,
      emissiveIntensity: 0.25,
      roughness: 0.24,
      metalness: 0.82,
    }),
  );
  const fpFlashMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe484,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  // Right Hand & Mauser C96 Pistol (lower-right of view, aimed along -Z toward crosshair)
  const rightHandRig = new THREE.Group();
  rightHandRig.position.set(0.24, -0.23, -0.44);
  group.add(rightHandRig);

  const rSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.052, 0.34, 8)),
    tunicMat,
  );
  rSleeve.rotation.x = Math.PI * 0.54;
  rSleeve.position.set(0.03, -0.09, 0.22);
  rightHandRig.add(rSleeve);

  const rCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.047, 0.047, 0.024, 8)),
    goldMat,
  );
  rCuff.rotation.x = Math.PI * 0.54;
  rCuff.position.set(0.015, -0.05, 0.075);
  rightHandRig.add(rCuff);

  const rGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.046, 8, 8)), gloveMat);
  rGlove.position.set(0, -0.032, 0.02);
  rightHandRig.add(rGlove);

  // Museum-Grade First-Person Mauser C96 "Broomhandle" Pistol facing -Z (高精細第一人稱駁殼槍)
  const fpBreechMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x0a0c0f,
    }),
  );
  const fpBoltSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc8d0da,
      roughness: 0.22,
      metalness: 0.92,
    }),
  );
  const c96FpBluedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x242a32,
      roughness: 0.3,
      metalness: 0.86,
    }),
  );
  const c96FpWalnutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c361c,
      roughness: 0.62,
      metalness: 0.04,
    }),
  );
  const c96FpBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdcb24d,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );

  const c96FpGroup = new THREE.Group();
  rightHandRig.add(c96FpGroup);

  // Carved ribbed walnut broomhandle grip + steel backstrap + pommel + swinging brass lanyard ring
  const pGrip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.02, 0.0255, 0.132, 12)),
    c96FpWalnutMat,
  );
  pGrip.position.set(0, -0.056, 0.032);
  pGrip.rotation.x = 0.32;
  c96FpGroup.add(pGrip);

  const pFpGripRibGeo = trackGeo(new THREE.TorusGeometry(0.023, 0.0022, 5, 12));
  pFpGripRibGeo.rotateX(Math.PI / 2);
  for (let gr = 0; gr < 7; gr++) {
    const t = -0.042 + gr * 0.014;
    const rib = new THREE.Mesh(pFpGripRibGeo, fpBreechMat);
    rib.position.set(0, -0.056 + t * 0.94, 0.032 + t * 0.32);
    rib.rotation.x = 0.32;
    c96FpGroup.add(rib);
  }
  const pFpSpine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.125, 0.013)), c96FpBluedMat);
  pFpSpine.position.set(0, -0.056, 0.052);
  pFpSpine.rotation.x = 0.32;
  c96FpGroup.add(pFpSpine);

  const pFpPommel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.021, 0.018, 10)), c96FpBluedMat);
  pFpPommel.position.set(0, -0.118, 0.054);
  pFpPommel.rotation.x = 0.32;
  c96FpGroup.add(pFpPommel);
  const pFpLanyard = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.012, 0.0026, 6, 12)), c96FpBrassMat);
  pFpLanyard.position.set(0, -0.136, 0.06);
  c96FpGroup.add(pFpLanyard);

  // Milled blued-steel frame & upper barrel extension + recessed side lightening panels
  const pBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.062, 0.172)), c96FpBluedMat);
  pBody.position.set(0, 0.018, -0.044);
  c96FpGroup.add(pBody);
  const pFpFlute = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.041, 0.028, 0.112)), fpBreechMat);
  pFpFlute.position.set(0, 0.018, -0.046);
  c96FpGroup.add(pFpFlute);
  const pFpFluteCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0415, 0.021, 0.104)), c96FpBluedMat);
  pFpFluteCore.position.set(0, 0.018, -0.046);
  c96FpGroup.add(pFpFluteCore);

  // Open trigger guard loop + curved steel trigger + ring hammer + rear thumb safety lever
  const pFpGuardBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.005, 0.054)), c96FpBluedMat);
  pFpGuardBot.position.set(0, -0.038, -0.034);
  c96FpGroup.add(pFpGuardBot);
  const pFpGuardFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.03, 0.006)), c96FpBluedMat);
  pFpGuardFront.position.set(0, -0.024, -0.059);
  c96FpGroup.add(pFpGuardFront);
  const pFpGuardRear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.028, 0.006)), c96FpBluedMat);
  pFpGuardRear.position.set(0, -0.024, -0.009);
  c96FpGroup.add(pFpGuardRear);
  const pFpTrigger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.022, 0.007)), fpBoltSteelMat);
  pFpTrigger.position.set(0, -0.018, -0.031);
  pFpTrigger.rotation.x = 0.24;
  c96FpGroup.add(pFpTrigger);

  const pFpHammer = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.0125, 0.0036, 6, 12)), fpBoltSteelMat);
  pFpHammer.rotation.y = Math.PI / 2;
  pFpHammer.position.set(0, 0.042, 0.045);
  c96FpGroup.add(pFpHammer);
  const pFpSafety = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.014, 0.022)), fpBoltSteelMat);
  pFpSafety.position.set(-0.022, 0.032, 0.032);
  c96FpGroup.add(pFpSafety);

  // Forward fixed 10-round staggered box magazine with vertical ribs & angled floorplate
  const pMag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.031, 0.078, 0.052)), c96FpBluedMat);
  pMag.position.set(0, -0.035, -0.09);
  pMag.rotation.x = -0.06;
  c96FpGroup.add(pMag);
  const pFpMagRib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.034, 0.058, 0.012)), c96FpBluedMat);
  pFpMagRib.position.set(0, -0.035, -0.09);
  pFpMagRib.rotation.x = -0.06;
  c96FpGroup.add(pFpMagRib);
  const pFpMagFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.035, 0.01, 0.058)), c96FpBluedMat);
  pFpMagFloor.position.set(0, -0.074, -0.092);
  pFpMagFloor.rotation.x = -0.14;
  c96FpGroup.add(pFpMagFloor);

  // Stepped octagonal chamber collar + tapered round barrel + recessed dark muzzle bore
  const pFpOctGeo = trackGeo(new THREE.CylinderGeometry(0.0175, 0.0195, 0.066, 8));
  pFpOctGeo.rotateX(Math.PI / 2);
  const pFpOct = new THREE.Mesh(pFpOctGeo, c96FpBluedMat);
  pFpOct.position.set(0, 0.028, -0.145);
  c96FpGroup.add(pFpOct);

  const pBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.0112, 0.0152, 0.185, 14));
  pBarrelGeo.rotateX(Math.PI / 2);
  const pBarrel = new THREE.Mesh(pBarrelGeo, c96FpBluedMat);
  pBarrel.position.set(0, 0.028, -0.258);
  c96FpGroup.add(pBarrel);

  const pFpBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0062, 10)), fpBreechMat);
  pFpBore.rotation.y = Math.PI;
  pFpBore.position.set(0, 0.028, -0.351);
  c96FpGroup.add(pFpBore);

  // Authentic Graduated Tangent Ladder Rear Sight (aligned with Front Barleycorn Blade for crisp ADS!)
  const pFpRearBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.01, 0.054)), c96FpBluedMat);
  pFpRearBase.position.set(0, 0.056, -0.12);
  c96FpGroup.add(pFpRearBase);
  for (const rs of [-0.0085, 0.0085]) {
    const leaf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.016, 0.012)), c96FpBluedMat);
    leaf.position.set(rs, 0.066, -0.098);
    c96FpGroup.add(leaf);
  }
  const pFpSightSlider = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.008, 0.012)), c96FpBrassMat);
  pFpSightSlider.position.set(0, 0.06, -0.122);
  c96FpGroup.add(pFpSightSlider);

  const pFpFrontRamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.01, 0.014, 0.024)), c96FpBluedMat);
  pFpFrontRamp.position.set(0, 0.044, -0.336);
  c96FpGroup.add(pFpFrontRamp);
  const pSight = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.0036, 0.018, 4)), fpBoltSteelMat);
  pSight.position.set(0, 0.06, -0.338);
  c96FpGroup.add(pSight);

  // Dark breech recess + reciprocating top-ejecting Mauser C96 bolt with knurled rear charging ears
  const c96FpBreechSlot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.018, 0.095)),
    fpBreechMat,
  );
  c96FpBreechSlot.position.set(0, 0.045, -0.05);
  c96FpGroup.add(c96FpBreechSlot);

  const c96FpBolt = new THREE.Group();
  c96FpBolt.position.set(0, 0.05, -0.052);
  const c96FpBoltBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.024, 0.02, 0.092)),
    fpBoltSteelMat,
  );
  c96FpBolt.add(c96FpBoltBody);
  const c96FpBoltEars = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.044, 0.018, 0.018)),
    fpBoltSteelMat,
  );
  c96FpBoltEars.position.set(0, 0.004, 0.036);
  c96FpBolt.add(c96FpBoltEars);
  c96FpGroup.add(c96FpBolt);

  const fpFlashGeo = trackGeo(new THREE.ConeGeometry(0.09, 0.28, 7));
  fpFlashGeo.rotateX(-Math.PI / 2);
  const fpMuzzleFlash = new THREE.Mesh(fpFlashGeo, fpFlashMat);
  fpMuzzleFlash.position.set(0, 0.028, -0.45);
  fpMuzzleFlash.visible = false;
  c96FpGroup.add(fpMuzzleFlash);

  mergeStaticMeshesByMaterial(c96FpGroup, {
    skip: new Set<THREE.Object3D>([c96FpBolt, fpMuzzleFlash]),
    trackGeo,
  });

  // First-Person Authentic South Korean Daewoo K2 5.56×45mm Rifle facing -Z (大宇 K2 突擊步槍)
  const ak47FpGroup = new THREE.Group();
  ak47FpGroup.visible = false;
  rightHandRig.add(ak47FpGroup);

  const {
    boltGroup: akFpBolt,
    muzzleFlash: ak47FpMuzzleFlash,
  } = populateDaewooK2Assembly(ak47FpGroup, -1, true, trackGeo, trackMat, fpFlashMat);

  // White-gloved left support hand cradling the ribbed polymer K2 handguard (hides during Q rally)
  const ak47LeftSupport = new THREE.Group();
  ak47FpGroup.add(ak47LeftSupport);

  const akLSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.32, 8)),
    tunicMat,
  );
  akLSleeve.position.set(-0.14, -0.095, -0.145);
  akLSleeve.rotation.set(Math.PI * 0.44, 0, -0.58);
  ak47LeftSupport.add(akLSleeve);

  const akLCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 8)),
    goldMat,
  );
  akLCuff.position.set(-0.072, -0.05, -0.23);
  akLCuff.rotation.set(Math.PI * 0.44, 0, -0.58);
  ak47LeftSupport.add(akLCuff);

  const akLGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.043, 8, 8)), gloveMat);
  akLGlove.position.set(-0.022, 0.002, -0.272);
  ak47LeftSupport.add(akLGlove);

  mergeStaticMeshesByMaterial(ak47LeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(ak47FpGroup, {
    skip: new Set<THREE.Object3D>([akFpBolt, ak47FpMuzzleFlash, ak47LeftSupport]),
    trackGeo,
  });

  // First-Person Complete Soviet AK-47 (АК-47 Type-3 7.62×39mm) facing -Z
  const sovietAk47FpGroup = new THREE.Group();
  sovietAk47FpGroup.visible = false;
  rightHandRig.add(sovietAk47FpGroup);

  const {
    boltGroup: sovietAk47FpBolt,
    magGroup: sovietAk47FpMag,
    muzzleFlash: sovietAk47FpMuzzleFlash,
  } = populateSovietAk47Assembly(sovietAk47FpGroup, -1, true, trackGeo, trackMat, fpFlashMat);

  // White-gloved left support hand cradling the wooden Soviet AK-47 lower handguard (animates on R reload!)
  const sovietAk47LeftSupport = new THREE.Group();
  sovietAk47FpGroup.add(sovietAk47LeftSupport);

  const sakLSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.32, 8)),
    tunicMat,
  );
  sakLSleeve.position.set(-0.14, -0.1, -0.15);
  sakLSleeve.rotation.set(Math.PI * 0.44, 0, -0.58);
  sovietAk47LeftSupport.add(sakLSleeve);

  const sakLCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 8)),
    goldMat,
  );
  sakLCuff.position.set(-0.072, -0.056, -0.236);
  sakLCuff.rotation.set(Math.PI * 0.44, 0, -0.58);
  sovietAk47LeftSupport.add(sakLCuff);

  const sakLGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.043, 8, 8)), gloveMat);
  sakLGlove.position.set(-0.02, -0.008, -0.278);
  sovietAk47LeftSupport.add(sakLGlove);

  mergeStaticMeshesByMaterial(sovietAk47LeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(sovietAk47FpGroup, {
    skip: new Set<THREE.Object3D>([
      sovietAk47FpBolt,
      sovietAk47FpMag,
      sovietAk47FpMuzzleFlash,
      sovietAk47LeftSupport,
    ]),
    trackGeo,
  });

  // First-Person Ming Dynasty Bronze Hand-Cannon (大明青銅火銃) facing -Z
  const huochongFpGroup = new THREE.Group();
  huochongFpGroup.visible = false;
  rightHandRig.add(huochongFpGroup);

  const { muzzleFlash: huochongFpMuzzleFlash } = populateHuochongAssembly(
    huochongFpGroup,
    -1,
    true,
    trackGeo,
    trackMat,
    fpFlashMat,
  );

  const huochongLeftSupport = new THREE.Group();
  huochongFpGroup.add(huochongLeftSupport);
  const hcLSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.32, 8)),
    tunicMat,
  );
  hcLSleeve.position.set(-0.145, -0.105, -0.125);
  hcLSleeve.rotation.set(Math.PI * 0.44, 0, -0.58);
  huochongLeftSupport.add(hcLSleeve);
  const hcLGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.043, 8, 8)), gloveMat);
  hcLGlove.position.set(-0.025, -0.015, -0.22);
  huochongLeftSupport.add(hcLGlove);
  mergeStaticMeshesByMaterial(huochongLeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(huochongFpGroup, {
    skip: new Set<THREE.Object3D>([huochongFpMuzzleFlash, huochongLeftSupport]),
    trackGeo,
  });

  // First-Person Iconic Chrome Desert Eagle Mark XIX (.50 AE) facing -Z
  const deagleFpGroup = new THREE.Group();
  deagleFpGroup.visible = false;
  rightHandRig.add(deagleFpGroup);

  const {
    slideGroup: deagleFpSlide,
    magGroup: deagleFpMag,
    muzzleFlash: deagleFpMuzzleFlash,
  } = populateDesertEagleAssembly(deagleFpGroup, -1, true, trackGeo, trackMat, fpFlashMat);

  mergeStaticMeshesByMaterial(deagleFpGroup, {
    skip: new Set<THREE.Object3D>([deagleFpSlide, deagleFpMag, deagleFpMuzzleFlash]),
    trackGeo,
  });

  // First-Person Benelli M4 Super 90 (M1014) 12GA Combat Shotgun facing -Z
  const benelliM4FpGroup = new THREE.Group();
  benelliM4FpGroup.visible = false;
  rightHandRig.add(benelliM4FpGroup);

  const {
    boltGroup: benelliM4FpBolt,
    reloadShellGroup: benelliM4FpReloadShell,
    muzzleFlash: benelliM4FpMuzzleFlash,
  } = populateBenelliM4Assembly(benelliM4FpGroup, -1, true, trackGeo, trackMat, fpFlashMat);

  const benelliM4LeftSupport = new THREE.Group();
  benelliM4FpGroup.add(benelliM4LeftSupport);
  const bm4LSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.32, 8)),
    tunicMat,
  );
  bm4LSleeve.position.set(-0.145, -0.105, -0.165);
  bm4LSleeve.rotation.set(Math.PI * 0.44, 0, -0.58);
  benelliM4LeftSupport.add(bm4LSleeve);
  const bm4LCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 8)),
    goldMat,
  );
  bm4LCuff.position.set(-0.075, -0.058, -0.252);
  bm4LCuff.rotation.set(Math.PI * 0.44, 0, -0.58);
  benelliM4LeftSupport.add(bm4LCuff);
  const bm4LGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.043, 8, 8)), gloveMat);
  bm4LGlove.position.set(-0.022, -0.014, -0.295);
  benelliM4LeftSupport.add(bm4LGlove);

  mergeStaticMeshesByMaterial(benelliM4LeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(benelliM4FpGroup, {
    skip: new Set<THREE.Object3D>([
      benelliM4FpBolt,
      benelliM4FpReloadShell,
      benelliM4FpMuzzleFlash,
      benelliM4LeftSupport,
    ]),
    trackGeo,
  });

  // First-Person High-Detail WWII Sten Mk II Submachine Gun facing -Z (高細節二戰斯登二型衝鋒槍第一人稱模型)
  const stenFpTubeMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x747f8d,
      specular: 0xe4eefc,
      shininess: 88,
    }),
  );
  const stenFpDarkMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x4e5662,
      specular: 0xb6c3d4,
      shininess: 66,
    }),
  );
  const stenFpMachinedMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xc5cfdb,
      specular: 0xffffff,
      shininess: 120,
    }),
  );
  const stenFpWeldMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x7b7166,
      specular: 0xbab0a2,
      shininess: 48,
    }),
  );
  const stenFpBrassMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xefc34c,
      specular: 0xfff4bc,
      shininess: 116,
    }),
  );

  const stenFpGroup = new THREE.Group();
  stenFpGroup.visible = false;
  rightHandRig.add(stenFpGroup);

  // 1. Rear Return-Spring End Cap, Spring Takedown Stud & T-Stock with Diagonal Welded Gusset
  const stenFpEndCapGeo = trackGeo(new THREE.CylinderGeometry(0.0245, 0.0245, 0.028, 16));
  stenFpEndCapGeo.rotateX(Math.PI / 2);
  const stenFpEndCap = new THREE.Mesh(stenFpEndCapGeo, stenFpDarkMat);
  stenFpEndCap.position.set(0, 0.024, 0.074);
  stenFpGroup.add(stenFpEndCap);

  const stenFpTakedownStud = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0058, 0.0058, 0.017, 10)),
    stenFpMachinedMat,
  );
  stenFpTakedownStud.position.set(0, 0.048, 0.074);
  stenFpGroup.add(stenFpTakedownStud);

  const stenFpStockSocket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.034, 0.036, 0.036)), stenFpWeldMat);
  stenFpStockSocket.position.set(0, 0.008, 0.09);
  stenFpGroup.add(stenFpStockSocket);

  const stenFpStockStemGeo = trackGeo(new THREE.CylinderGeometry(0.0115, 0.0115, 0.21, 12));
  stenFpStockStemGeo.rotateX(Math.PI / 2);
  const stenFpStockStem = new THREE.Mesh(stenFpStockStemGeo, stenFpTubeMat);
  stenFpStockStem.position.set(0, 0.008, 0.19);
  stenFpGroup.add(stenFpStockStem);

  const stenFpStockGusset = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.01, 0.016, 0.13)), stenFpTubeMat);
  stenFpStockGusset.position.set(0, -0.024, 0.235);
  stenFpStockGusset.rotation.x = 0.34;
  stenFpGroup.add(stenFpStockGusset);

  const stenFpStockButt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.11, 0.015)), stenFpDarkMat);
  stenFpStockButt.position.set(0, -0.016, 0.295);
  stenFpGroup.add(stenFpStockButt);

  const stenFpRearSling = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.012, 0.0025, 5, 10)), stenFpMachinedMat);
  stenFpRearSling.rotation.y = Math.PI / 2;
  stenFpRearSling.position.set(-0.018, -0.048, 0.282);
  stenFpGroup.add(stenFpRearSling);

  // 2. Stamped Trigger Housing, Side Rivets, Trigger Guard Loop, Curved Trigger & Cross-Bolt Fire Selector (R/A)
  const stenFpTrigger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.031, 0.044, 0.112)), stenFpDarkMat);
  stenFpTrigger.position.set(0, -0.019, 0.018);
  stenFpGroup.add(stenFpTrigger);

  const stenFpRivetGeo = trackGeo(new THREE.CylinderGeometry(0.0032, 0.0032, 0.035, 8));
  stenFpRivetGeo.rotateZ(Math.PI / 2);
  for (const rz of [-0.018, 0.044]) {
    const rivet = new THREE.Mesh(stenFpRivetGeo, stenFpMachinedMat);
    rivet.position.set(0, -0.008, rz);
    stenFpGroup.add(rivet);
  }

  const stenFpGuardBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.005, 0.056)), stenFpDarkMat);
  stenFpGuardBot.position.set(0, -0.06, -0.012);
  stenFpGroup.add(stenFpGuardBot);
  const stenFpGuardFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.028, 0.006)), stenFpDarkMat);
  stenFpGuardFront.position.set(0, -0.046, -0.039);
  stenFpGroup.add(stenFpGuardFront);
  const stenFpGuardRear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.024, 0.006)), stenFpDarkMat);
  stenFpGuardRear.position.set(0, -0.046, 0.015);
  stenFpGroup.add(stenFpGuardRear);

  const stenFpTriggerBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.023, 0.008)), stenFpMachinedMat);
  stenFpTriggerBlade.position.set(0, -0.044, -0.011);
  stenFpTriggerBlade.rotation.x = 0.25;
  stenFpGroup.add(stenFpTriggerBlade);

  const stenFpSelectorGeo = trackGeo(new THREE.CylinderGeometry(0.0056, 0.0056, 0.046, 10));
  stenFpSelectorGeo.rotateZ(Math.PI / 2);
  const stenFpSelector = new THREE.Mesh(stenFpSelectorGeo, stenFpMachinedMat);
  stenFpSelector.position.set(0, -0.021, 0.024);
  stenFpGroup.add(stenFpSelector);

  // 3. Seamless 16-Segment Tubular Receiver, Longitudinal Weld Bead, Rear Peep Sight & J-Safety Cocking Track
  const stenFpRecGeo = trackGeo(new THREE.CylinderGeometry(0.0235, 0.0235, 0.292, 16));
  stenFpRecGeo.rotateX(Math.PI / 2);
  const stenFpRec = new THREE.Mesh(stenFpRecGeo, stenFpTubeMat);
  stenFpRec.position.set(0, 0.024, -0.075);
  stenFpGroup.add(stenFpRec);

  const stenFpWeldBead = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.004, 0.27)), stenFpWeldMat);
  stenFpWeldBead.position.set(0, 0.001, -0.075);
  stenFpGroup.add(stenFpWeldBead);

  // Authentic Sten Mk II Rear Peep Aperture Sight (centered cleanly at Y=+0.056 for crisp ADS alignment!)
  const stenFpRearSightBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.014, 0.007)), stenFpDarkMat);
  stenFpRearSightBase.position.set(0, 0.046, 0.02);
  stenFpGroup.add(stenFpRearSightBase);
  const stenFpRearSightRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.0078, 0.0024, 6, 14)), stenFpDarkMat);
  stenFpRearSightRing.position.set(0, 0.056, 0.02);
  stenFpGroup.add(stenFpRearSightRing);
  const stenFpRearSightRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.0062, 0.0009, 5, 14)), stenFpMachinedMat);
  stenFpRearSightRim.position.set(0, 0.056, 0.0225);
  stenFpGroup.add(stenFpRearSightRim);

  // Recessed Horizontal Cocking Track Slot & Iconic Upward J-Safety Hook Notch (+X Right Side)
  const stenFpCockTrack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.009, 0.0105, 0.122)), fpBreechMat);
  stenFpCockTrack.position.set(0.0215, 0.028, -0.028);
  stenFpGroup.add(stenFpCockTrack);
  const stenFpSafetyNotch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.009, 0.019, 0.0125)), fpBreechMat);
  stenFpSafetyNotch.position.set(0.0215, 0.037, 0.029);
  stenFpGroup.add(stenFpSafetyNotch);

  // Wide Recessed Right-Side Ejection Port with Raised Stamped Rim Lip (+X side)
  const stenFpEjectSlot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.013, 0.026, 0.088)),
    fpBreechMat,
  );
  stenFpEjectSlot.position.set(0.021, 0.029, -0.132);
  stenFpGroup.add(stenFpEjectSlot);
  const stenFpPortLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.005, 0.092)), stenFpWeldMat);
  stenFpPortLip.position.set(0.025, 0.043, -0.132);
  stenFpGroup.add(stenFpPortLip);

  // Machined Cylindrical Open-Bolt Assembly + Extractor Claw + Stepped Cylindrical Cocking Rod
  const stenFpBolt = new THREE.Group();
  stenFpBolt.position.set(0.024, 0.03, -0.045);
  const stenFpBoltCylGeo = trackGeo(new THREE.CylinderGeometry(0.017, 0.017, 0.082, 12));
  stenFpBoltCylGeo.rotateX(Math.PI / 2);
  const stenFpBoltBody = new THREE.Mesh(stenFpBoltCylGeo, stenFpMachinedMat);
  stenFpBoltBody.position.set(-0.013, -0.004, -0.074);
  stenFpBolt.add(stenFpBoltBody);
  const stenFpExtractor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.005, 0.006, 0.036)), stenFpDarkMat);
  stenFpExtractor.position.set(0.003, 0.001, -0.086);
  stenFpBolt.add(stenFpExtractor);
  const stenFpBoltStemGeo = trackGeo(new THREE.CylinderGeometry(0.0055, 0.0064, 0.042, 10));
  stenFpBoltStemGeo.rotateZ(Math.PI / 2);
  const stenFpBoltKnob = new THREE.Mesh(stenFpBoltStemGeo, stenFpMachinedMat);
  stenFpBoltKnob.position.set(0.012, 0, 0);
  stenFpBolt.add(stenFpBoltKnob);
  const stenFpBoltTip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0072, 8, 7)), stenFpMachinedMat);
  stenFpBoltTip.position.set(0.034, 0, 0);
  stenFpBolt.add(stenFpBoltTip);
  stenFpGroup.add(stenFpBolt);

  // 4. Rotatable Magazine Sleeve Collar, Top Release Catch & Detailed Fluted 32-Round 9mm Magazine (-X Left Side)
  const stenFpMagSleeveGeo = trackGeo(new THREE.CylinderGeometry(0.0278, 0.0278, 0.068, 16));
  stenFpMagSleeveGeo.rotateX(Math.PI / 2);
  const stenFpMagSleeve = new THREE.Mesh(stenFpMagSleeveGeo, stenFpDarkMat);
  stenFpMagSleeve.position.set(0, 0.024, -0.172);
  stenFpGroup.add(stenFpMagSleeve);

  const stenFpMagCatch = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.0072, 0.0072, 0.014, 10)),
    stenFpMachinedMat,
  );
  stenFpMagCatch.position.set(-0.023, 0.052, -0.172);
  stenFpGroup.add(stenFpMagCatch);

  const stenFpMagWell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.044, 0.054)), stenFpDarkMat);
  stenFpMagWell.position.set(-0.044, 0.024, -0.172);
  stenFpGroup.add(stenFpMagWell);

  const stenFpMagMouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.05, 0.06)), stenFpTubeMat);
  stenFpMagMouth.position.set(-0.078, 0.024, -0.172);
  stenFpGroup.add(stenFpMagMouth);

  const stenFpMag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.244, 0.024, 0.041)), stenFpDarkMat);
  stenFpMag.position.set(-0.194, 0.024, -0.172);
  stenFpGroup.add(stenFpMag);

  // Longitudinal stamped strengthening ribs + detachable floorplate + 3 brass ammo witness holes visible to the shooter!
  const stenFpMagRib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.222, 0.0275, 0.011)), stenFpTubeMat);
  stenFpMagRib.position.set(-0.194, 0.024, -0.172);
  stenFpGroup.add(stenFpMagRib);

  const stenFpMagFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.013, 0.03, 0.048)), stenFpTubeMat);
  stenFpMagFloor.position.set(-0.318, 0.024, -0.172);
  stenFpGroup.add(stenFpMagFloor);

  const stenFpWitnessBezelGeo = trackGeo(new THREE.TorusGeometry(0.005, 0.0012, 5, 10));
  const stenFpWitnessBrassGeo = trackGeo(new THREE.CircleGeometry(0.0042, 10));
  for (const wx of [-0.128, -0.192, -0.256]) {
    const bezel = new THREE.Mesh(stenFpWitnessBezelGeo, stenFpTubeMat);
    bezel.position.set(wx, 0.024, -0.151);
    stenFpGroup.add(bezel);
    const brass = new THREE.Mesh(stenFpWitnessBrassGeo, stenFpBrassMat);
    brass.position.set(wx, 0.024, -0.1513);
    stenFpGroup.add(brass);
  }

  // 5. Large Knurled Barrel Retaining Nut + Perforated Barrel Jacket (16 Real Circular Cooling Ports!)
  const stenFpBarrelNutGeo = trackGeo(new THREE.CylinderGeometry(0.0295, 0.0295, 0.036, 16));
  stenFpBarrelNutGeo.rotateX(Math.PI / 2);
  const stenFpBarrelNut = new THREE.Mesh(stenFpBarrelNutGeo, stenFpTubeMat);
  stenFpBarrelNut.position.set(0, 0.024, -0.22);
  stenFpGroup.add(stenFpBarrelNut);

  const stenFpKnurlGeo = trackGeo(new THREE.BoxGeometry(0.0046, 0.0046, 0.032));
  for (let kr = 0; kr < 10; kr++) {
    const a = (kr / 10) * Math.PI * 2;
    const rib = new THREE.Mesh(stenFpKnurlGeo, stenFpMachinedMat);
    rib.position.set(Math.cos(a) * 0.029, 0.024 + Math.sin(a) * 0.029, -0.22);
    rib.rotation.z = a;
    stenFpGroup.add(rib);
  }
  const stenFpNutLatch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.009, 0.012, 0.024)), stenFpMachinedMat);
  stenFpNutLatch.position.set(0.018, 0.002, -0.208);
  stenFpGroup.add(stenFpNutLatch);

  const stenFpShroudGeo = trackGeo(new THREE.CylinderGeometry(0.0215, 0.0215, 0.175, 16));
  stenFpShroudGeo.rotateX(Math.PI / 2);
  const stenFpShroud = new THREE.Mesh(stenFpShroudGeo, stenFpDarkMat);
  stenFpShroud.position.set(0, 0.024, -0.318);
  stenFpGroup.add(stenFpShroud);

  // Staggered dark circular ventilation cutouts ringed by stamped steel bezels
  const stenFpHoleGeo = trackGeo(new THREE.CylinderGeometry(0.0074, 0.0074, 0.004, 10));
  const stenFpHoleRimGeo = trackGeo(new THREE.TorusGeometry(0.0078, 0.0014, 5, 12));
  for (let row = 0; row < 4; row++) {
    const hz = -0.26 - row * 0.036;
    const angles = row % 2 === 0 ? [0.55, Math.PI - 0.55, Math.PI + 0.55, -0.55] : [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    for (let ai = 0; ai < angles.length; ai++) {
      const ang = angles[ai];
      const hole = new THREE.Mesh(stenFpHoleGeo, fpBreechMat);
      hole.position.set(Math.cos(ang) * 0.021, 0.024 + Math.sin(ang) * 0.021, hz);
      hole.rotation.z = ang - Math.PI / 2;
      stenFpGroup.add(hole);
      const rim = new THREE.Mesh(stenFpHoleRimGeo, stenFpTubeMat);
      rim.position.set(Math.cos(ang) * 0.0222, 0.024 + Math.sin(ang) * 0.0222, hz);
      rim.lookAt(Math.cos(ang) * 1.0, 0.024 + Math.sin(ang) * 1.0, hz);
      stenFpGroup.add(rim);
    }
  }

  // Welded Front Shroud Collar & Front Sling Swivel Loop
  const stenFpFrontCollarGeo = trackGeo(new THREE.CylinderGeometry(0.0238, 0.0238, 0.018, 16));
  stenFpFrontCollarGeo.rotateX(Math.PI / 2);
  const stenFpFrontCollar = new THREE.Mesh(stenFpFrontCollarGeo, stenFpTubeMat);
  stenFpFrontCollar.position.set(0, 0.024, -0.398);
  stenFpGroup.add(stenFpFrontCollar);

  const stenFpFrontSling = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.012, 0.0025, 5, 10)), stenFpMachinedMat);
  stenFpFrontSling.position.set(-0.016, 0.004, -0.392);
  stenFpGroup.add(stenFpFrontSling);

  // Dovetailed Triangular Front Barleycorn Sight Blade + Protective Steel Sight Ears (aligned with Rear Peep!)
  const stenFpFrontSightBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.008, 0.016)), stenFpDarkMat);
  stenFpFrontSightBase.position.set(0, 0.045, -0.392);
  stenFpGroup.add(stenFpFrontSightBase);
  const stenFpFrontSight = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.0042, 0.017, 4)), stenFpMachinedMat);
  stenFpFrontSight.position.set(0, 0.056, -0.392);
  stenFpGroup.add(stenFpFrontSight);
  for (const sx of [-0.0098, 0.0098]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0032, 0.017, 0.014)), stenFpDarkMat);
    ear.position.set(sx, 0.0535, -0.392);
    ear.rotation.z = sx > 0 ? 0.14 : -0.14;
    stenFpGroup.add(ear);
  }

  // Exposed 9mm Steel Barrel + Stepped Machined Muzzle Crown + Recessed Bore
  const stenFpBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.0105, 0.0108, 0.165, 14));
  stenFpBarrelGeo.rotateX(Math.PI / 2);
  const stenFpBarrel = new THREE.Mesh(stenFpBarrelGeo, stenFpTubeMat);
  stenFpBarrel.position.set(0, 0.024, -0.478);
  stenFpGroup.add(stenFpBarrel);

  const stenFpCrownGeo = trackGeo(new THREE.CylinderGeometry(0.0124, 0.012, 0.014, 14));
  stenFpCrownGeo.rotateX(Math.PI / 2);
  const stenFpCrown = new THREE.Mesh(stenFpCrownGeo, stenFpMachinedMat);
  stenFpCrown.position.set(0, 0.024, -0.556);
  stenFpGroup.add(stenFpCrown);

  const stenFpBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0068, 10)), fpBreechMat);
  stenFpBore.rotation.y = Math.PI;
  stenFpBore.position.set(0, 0.024, -0.5635);
  stenFpGroup.add(stenFpBore);

  const stenFpFlashGeo = trackGeo(new THREE.ConeGeometry(0.105, 0.32, 7));
  stenFpFlashGeo.rotateX(-Math.PI / 2);
  const stenFpMuzzleFlash = new THREE.Mesh(stenFpFlashGeo, fpFlashMat);
  stenFpMuzzleFlash.position.set(0, 0.024, -0.6);
  stenFpMuzzleFlash.visible = false;
  stenFpGroup.add(stenFpMuzzleFlash);

  // White-gloved left support hand cradling the Sten's left-side magazine housing
  const stenLeftSupport = new THREE.Group();
  stenFpGroup.add(stenLeftSupport);

  const stenLSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.3, 8)),
    tunicMat,
  );
  stenLSleeve.position.set(-0.18, -0.09, -0.09);
  stenLSleeve.rotation.set(Math.PI * 0.44, 0, -0.52);
  stenLeftSupport.add(stenLSleeve);

  const stenLCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 8)),
    goldMat,
  );
  stenLCuff.position.set(-0.118, -0.042, -0.15);
  stenLCuff.rotation.set(Math.PI * 0.44, 0, -0.52);
  stenLeftSupport.add(stenLCuff);

  const stenLGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.044, 8, 8)), gloveMat);
  stenLGlove.position.set(-0.072, -0.002, -0.175);
  stenLeftSupport.add(stenLGlove);

  mergeStaticMeshesByMaterial(stenLeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(stenFpGroup, {
    skip: new Set<THREE.Object3D>([stenFpBolt, stenFpMuzzleFlash, stenLeftSupport]),
    trackGeo,
  });

  // True Real-World First-Person Austrian Glock 18C Gen-3 (現實原版格洛克 18C — 精準真鐵比例＋一體成型高分子槍身＋原廠平齊17發彈匣＋斜角雷雕滑套＋真實開口退殼窗)
  const glock18FpGroup = new THREE.Group();
  glock18FpGroup.visible = false;
  rightHandRig.add(glock18FpGroup);

  const glockFpPolymerMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x3e454f,
      specular: 0x707b8a,
      shininess: 30,
    }),
  );
  const glockFpStippleMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x2a2f38,
      specular: 0x464f5c,
      shininess: 14,
    }),
  );
  const glockFpSlideMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x555f6d,
      specular: 0xc8d6e8,
      shininess: 82,
    }),
  );
  const glockFpBarrelMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x8b97a8,
      specular: 0xf2f7ff,
      shininess: 112,
    }),
  );
  const glockFpSightWhiteMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf8fbff,
    }),
  );
  const glockFpEngraveMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: getGlockSlideEngravingTex(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );

  // 1. Continuous Molded 1-Piece Glock Gen-3 Polymer Frame (True Curved Backstrap + Subtle Finger Contours + Hollow Undercut Trigger Guard)
  const g18FpFrameMesh = new THREE.Mesh(
    createRealGlockFrameGeo(1.12, -1, trackGeo),
    glockFpPolymerMat,
  );
  glock18FpGroup.add(g18FpFrameMesh);

  // Matte RTF side grip stippling panels & thumb-rest scallops
  const g18FpStipple = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0326, 0.082, 0.036)), glockFpStippleMat);
  g18FpStipple.position.set(0, -0.072, 0.024);
  g18FpStipple.rotation.x = 0.35;
  glock18FpGroup.add(g18FpStipple);

  // Seamless polymer dust-cover extension matching the shortened Glock 18 slide tip
  const g18FpDustExt = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.0312, 0.0235, 0.036)),
    glockFpPolymerMat,
  );
  g18FpDustExt.position.set(0, 0.0172, -0.2);
  glock18FpGroup.add(g18FpDustExt);

  // Authentic Gen-3 Glock Universal Accessory Rail single cross-slot & side rail grooves
  const g18FpRailSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0322, 0.0046, 0.0095)), fpBreechMat);
  g18FpRailSlot.position.set(0, 0.007, -0.192);
  glock18FpGroup.add(g18FpRailSlot);
  const g18FpRailGroove = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0322, 0.0038, 0.056)), fpBreechMat);
  g18FpRailGroove.position.set(0, 0.012, -0.18);
  glock18FpGroup.add(g18FpRailGroove);

  // Authentic Flush-Fit 17-Round Glock OEM Magazine Floorplate + Bottom Takedown Dimple (clean real-world proportion!)
  const g18FpMagFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0338, 0.0115, 0.059)), glockFpStippleMat);
  g18FpMagFloor.position.set(0, -0.136, 0.042);
  g18FpMagFloor.rotation.x = 0.26;
  glock18FpGroup.add(g18FpMagFloor);

  // Authentic Glock Safe-Action Dual-Blade Trigger (Outer Shoe + Inner Safety Blade)
  const g18FpTriggerShoe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0064, 0.025, 0.0078)), glockFpStippleMat);
  g18FpTriggerShoe.position.set(0, -0.009, -0.052);
  g18FpTriggerShoe.rotation.x = 0.28;
  glock18FpGroup.add(g18FpTriggerShoe);
  const g18FpTriggerSafety = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0024, 0.018, 0.0048)), glockFpPolymerMat);
  g18FpTriggerSafety.position.set(0, -0.01, -0.0565);
  g18FpTriggerSafety.rotation.x = 0.34;
  glock18FpGroup.add(g18FpTriggerSafety);

  // Real External Steel Controls: 3 frame cross-pins, takedown slide-lock tab, left slide stop & checkered mag catch
  const g18FpPinGeo = trackGeo(new THREE.CylinderGeometry(0.0026, 0.0026, 0.0332, 8));
  g18FpPinGeo.rotateZ(Math.PI / 2);
  for (const [py, pz] of [
    [0.02, -0.042],
    [0.014, -0.05],
    [0.018, 0.021],
  ]) {
    const pin = new THREE.Mesh(g18FpPinGeo, glockFpBarrelMat);
    pin.position.set(0, py, pz);
    glock18FpGroup.add(pin);
  }
  const g18FpTakedown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0345, 0.0075, 0.008)), glockFpBarrelMat);
  g18FpTakedown.position.set(0, 0.018, -0.095);
  glock18FpGroup.add(g18FpTakedown);
  const g18FpSlideStop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0038, 0.0088, 0.036)), glockFpSlideMat);
  g18FpSlideStop.position.set(-0.0172, 0.025, -0.032);
  glock18FpGroup.add(g18FpSlideStop);
  const g18FpMagCatch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0042, 0.013, 0.01)), glockFpStippleMat);
  g18FpMagCatch.position.set(-0.017, -0.014, -0.015);
  glock18FpGroup.add(g18FpMagCatch);

  // 2. Cold-Hammer-Forged Steel Barrel, Flush Square Locking Chamber Hood & Captive Dual Recoil Guide Rod
  const g18FpBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.228, 14));
  g18FpBarrelGeo.rotateX(Math.PI / 2);
  const g18FpBarrel = new THREE.Mesh(g18FpBarrelGeo, glockFpBarrelMat);
  g18FpBarrel.position.set(0, 0.043, -0.102);
  glock18FpGroup.add(g18FpBarrel);

  // Twin V-angled Glock 18C compensator barrel gas ports visible right through the top slide window!
  for (const vx of [-0.004, 0.004]) {
    const bVent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0034, 0.0028, 0.014)), fpBreechMat);
    bVent.position.set(vx, 0.0518, -0.178);
    bVent.rotation.z = vx > 0 ? -0.45 : 0.45;
    glock18FpGroup.add(bVent);
  }

  // Authentic square steel Glock barrel locking chamber hood sitting visibly FLUSH inside the open ejection port!
  const g18FpChamber = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.0195, 0.047)), glockFpBarrelMat);
  g18FpChamber.position.set(0.0022, 0.0468, -0.082);
  glock18FpGroup.add(g18FpChamber);

  const g18FpGuideRodGeo = trackGeo(new THREE.CylinderGeometry(0.0048, 0.0048, 0.158, 10));
  g18FpGuideRodGeo.rotateX(Math.PI / 2);
  const g18FpGuideRod = new THREE.Mesh(g18FpGuideRodGeo, glockFpBarrelMat);
  g18FpGuideRod.position.set(0, 0.031, -0.135);
  glock18FpGroup.add(g18FpGuideRod);

  // 3. Slim Authentic Extruded Beveled nDLC Tenifer Glock 18C Reciprocating Slide (True Open Right-Side Ejection Port!)
  const glock18FpSlide = new THREE.Group();
  glock18FpSlide.position.set(0, 0.044, -0.082);
  glock18FpGroup.add(glock18FpSlide);

  // Rear slide section (+0.024..+0.133, flush with frame rear) + Front slide section (-0.136..-0.024)
  const g18FpSlideRear = new THREE.Mesh(
    createRealGlockSlideSectionGeo(0.0298, 0.026, 0.109, 0.0042, trackGeo),
    glockFpSlideMat,
  );
  g18FpSlideRear.position.set(0, 0, 0.0785);
  glock18FpSlide.add(g18FpSlideRear);

  const g18FpSlideFront = new THREE.Mesh(
    createRealGlockSlideSectionGeo(0.0298, 0.026, 0.112, 0.0042, trackGeo),
    glockFpSlideMat,
  );
  g18FpSlideFront.position.set(0, 0, -0.08);
  glock18FpSlide.add(g18FpSlideFront);

  // Left continuous bridge wall + lower right sill framing the true open ejection port cutout!
  const g18FpSlideLeftWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0076, 0.025, 0.05)), glockFpSlideMat);
  g18FpSlideLeftWall.position.set(-0.0111, 0, 0.0);
  glock18FpSlide.add(g18FpSlideLeftWall);

  const g18FpSlideRightSill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0298, 0.0072, 0.05)), glockFpSlideMat);
  g18FpSlideRightSill.position.set(0, -0.0094, 0.0);
  glock18FpSlide.add(g18FpSlideRightSill);

  // Authentic laser-engraved "GLOCK 18C AUSTRIA 9×19" marking flush on the left slide flank (-X, clear of ejection port seam)
  const g18FpLeftMark = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.094, 0.019)), glockFpEngraveMat);
  g18FpLeftMark.rotation.y = -Math.PI / 2;
  g18FpLeftMark.position.set(-0.0155, 0.0, -0.078);
  glock18FpSlide.add(g18FpLeftMark);

  // Removable Polymer Rear Slide Cover Plate (滑套尾蓋 — flush with frame rear, directly facing shooter!)
  const g18FpBackplate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0215, 0.0215, 0.0026)), glockFpStippleMat);
  g18FpBackplate.position.set(0, -0.0005, 0.1335);
  glock18FpSlide.add(g18FpBackplate);
  const g18FpBackplateInner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.014, 0.0028)), glockFpPolymerMat);
  g18FpBackplateInner.position.set(0, -0.0005, 0.1338);
  glock18FpSlide.add(g18FpBackplateInner);

  // Recessed dark muzzle bore & recoil-spring nose cutout on front slide face
  const g18FpMuzzleBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.006, 12)), fpBreechMat);
  g18FpMuzzleBore.rotation.y = Math.PI;
  g18FpMuzzleBore.position.set(0, 0.0005, -0.1365);
  glock18FpSlide.add(g18FpMuzzleBore);

  // Machined external steel extractor claw & loaded chamber indicator (+X right flank behind ejection port)
  const g18FpExtractor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0038, 0.006, 0.036)), glockFpBarrelMat);
  g18FpExtractor.position.set(0.0148, 0.0035, 0.038);
  glock18FpSlide.add(g18FpExtractor);

  // 6 authentic machined vertical rear slide serrations
  const g18FpSerrationGeo = trackGeo(new THREE.BoxGeometry(0.031, 0.021, 0.0028));
  for (let sr = 0; sr < 6; sr++) {
    const rib = new THREE.Mesh(g18FpSerrationGeo, fpBreechMat);
    rib.position.set(0, -0.001, 0.072 + sr * 0.0078);
    glock18FpSlide.add(rib);
  }

  // Authentic compact Glock 18C left-rear rotary full-auto selector drum & stepped downward lever (-X)
  const g18FpSelector = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0072, 0.0072, 0.0068, 12)), glockFpBarrelMat);
  g18FpSelector.rotation.z = Math.PI / 2;
  g18FpSelector.position.set(-0.0162, 0.001, 0.113);
  glock18FpSlide.add(g18FpSelector);
  const g18FpSelectorPin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0024, 0.0024, 0.0086, 8)), fpBoltSteelMat);
  g18FpSelectorPin.rotation.z = Math.PI / 2;
  g18FpSelectorPin.position.set(-0.0162, 0.001, 0.113);
  glock18FpSlide.add(g18FpSelectorPin);
  const g18FpSelectorPaddle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0044, 0.0068, 0.019)), glockFpSlideMat);
  g18FpSelectorPaddle.position.set(-0.0178, -0.003, 0.12);
  g18FpSelectorPaddle.rotation.x = -0.26;
  glock18FpSlide.add(g18FpSelectorPaddle);

  // Authentic Glock 18C top slide compensator cutout window (revealing twin V-angled barrel ports below!)
  const g18FpCompVent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0155, 0.004, 0.03)), fpBreechMat);
  g18FpCompVent.position.set(0, 0.0128, -0.096);
  glock18FpSlide.add(g18FpCompVent);

  // Authentic Glock Factory Contrast Iron Sights: Crisp White "U"-Bucket Rear + Centered White-Dot Front (aligned at Y = +0.0685!)
  const g18FpRearBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.0036, 0.0105)), glockFpPolymerMat);
  g18FpRearBase.position.set(0, 0.0155, 0.121);
  glock18FpSlide.add(g18FpRearBase);
  const g18FpRearSightL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0074, 0.0095, 0.01)), glockFpPolymerMat);
  g18FpRearSightL.position.set(-0.0075, 0.021, 0.121);
  glock18FpSlide.add(g18FpRearSightL);
  const g18FpRearSightR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0074, 0.0095, 0.01)), glockFpPolymerMat);
  g18FpRearSightR.position.set(0.0075, 0.021, 0.121);
  glock18FpSlide.add(g18FpRearSightR);
  // Iconic Glock white U-frame outline facing shooter (+Z face of rear sight)
  const g18FpRearUL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0019, 0.0074, 0.0016)), glockFpSightWhiteMat);
  g18FpRearUL.position.set(-0.0054, 0.0212, 0.1264);
  glock18FpSlide.add(g18FpRearUL);
  const g18FpRearUR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0019, 0.0074, 0.0016)), glockFpSightWhiteMat);
  g18FpRearUR.position.set(0.0054, 0.0212, 0.1264);
  glock18FpSlide.add(g18FpRearUR);
  const g18FpRearUBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0126, 0.0019, 0.0016)), glockFpSightWhiteMat);
  g18FpRearUBot.position.set(0, 0.0182, 0.1264);
  glock18FpSlide.add(g18FpRearUBot);

  const g18FpFrontSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0046, 0.0102, 0.0095)), glockFpPolymerMat);
  g18FpFrontSight.position.set(0, 0.0202, -0.122);
  glock18FpSlide.add(g18FpFrontSight);
  const g18FpFrontDot = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.002, 10)), glockFpSightWhiteMat);
  g18FpFrontDot.position.set(0, 0.0214, -0.117);
  glock18FpSlide.add(g18FpFrontDot);

  const g18FpFlashGeo = trackGeo(new THREE.ConeGeometry(0.088, 0.24, 7));
  g18FpFlashGeo.rotateX(-Math.PI / 2);
  const glock18FpMuzzleFlash = new THREE.Mesh(g18FpFlashGeo, fpFlashMat);
  glock18FpMuzzleFlash.position.set(0, 0.044, -0.34);
  glock18FpMuzzleFlash.visible = false;
  glock18FpGroup.add(glock18FpMuzzleFlash);

  mergeStaticMeshesByMaterial(glock18FpSlide, { trackGeo });
  mergeStaticMeshesByMaterial(glock18FpGroup, {
    skip: new Set<THREE.Object3D>([glock18FpSlide, glock18FpMuzzleFlash]),
    trackGeo,
  });

  // Museum-Grade First-Person WWII Soviet PPSh-41 Submachine Gun (波波沙-41 衝鋒槍 — 樺木槍托＋71發大彈鼓＋多孔散熱槍管護套＋斜口制退器)
  const ppshFpGroup = new THREE.Group();
  ppshFpGroup.visible = false;
  rightHandRig.add(ppshFpGroup);

  const ppshFpWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8e572f,
      roughness: 0.54,
      metalness: 0.05,
    }),
  );
  const ppshFpWoodGrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x673c1c,
      roughness: 0.62,
      metalness: 0.04,
    }),
  );
  const ppshFpSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e2228,
      roughness: 0.32,
      metalness: 0.89,
    }),
  );
  const ppshFpDrumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a3039,
      roughness: 0.36,
      metalness: 0.86,
    }),
  );
  const ppshFpBoltChromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc8cfd8,
      roughness: 0.22,
      metalness: 0.94,
    }),
  );

  // 1. Soviet Birch Wood Stock, Semi-Pistol Grip Wrist, Stamped Steel Buttplate & Trigger Group
  const ppshFpStockWrist = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.058, 0.095)), ppshFpWoodMat);
  ppshFpStockWrist.position.set(0, -0.026, 0.045);
  ppshFpStockWrist.rotation.x = -0.28;
  ppshFpGroup.add(ppshFpStockWrist);

  const ppshFpStockBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.088, 0.22)), ppshFpWoodMat);
  ppshFpStockBody.position.set(0, -0.032, 0.175);
  ppshFpStockBody.rotation.x = -0.14;
  ppshFpGroup.add(ppshFpStockBody);

  const ppshFpStockGrain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.039, 0.018, 0.2)), ppshFpWoodGrainMat);
  ppshFpStockGrain.position.set(0, -0.026, 0.175);
  ppshFpStockGrain.rotation.x = -0.14;
  ppshFpGroup.add(ppshFpStockGrain);

  const ppshFpButtpad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.104, 0.014)), ppshFpSteelMat);
  ppshFpButtpad.position.set(0, -0.046, 0.284);
  ppshFpButtpad.rotation.x = -0.12;
  ppshFpGroup.add(ppshFpButtpad);

  const ppshFpForeStock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.044, 0.24)), ppshFpWoodMat);
  ppshFpForeStock.position.set(0, 0.002, -0.125);
  ppshFpGroup.add(ppshFpForeStock);

  const ppshFpGuardLoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.015, 0.006, 0.062)), ppshFpSteelMat);
  ppshFpGuardLoop.position.set(0, -0.048, -0.038);
  ppshFpGroup.add(ppshFpGuardLoop);
  const ppshFpTrigger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.024, 0.008)), ppshFpBoltChromeMat);
  ppshFpTrigger.position.set(0, -0.032, -0.034);
  ppshFpTrigger.rotation.x = 0.26;
  ppshFpGroup.add(ppshFpTrigger);

  // 2. Stamped Blued-Steel Receiver, Open Top Ejection Port, Reciprocating Chrome Bolt & L-Leaf Rear Sight
  const ppshFpReceiver = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.039, 0.04, 0.22)), ppshFpSteelMat);
  ppshFpReceiver.position.set(0, 0.03, -0.095);
  ppshFpGroup.add(ppshFpReceiver);

  const ppshFpTopCoverGeo = trackGeo(new THREE.CylinderGeometry(0.0195, 0.0195, 0.22, 14, 1, false, -Math.PI * 0.5, Math.PI));
  ppshFpTopCoverGeo.rotateX(-Math.PI / 2);
  const ppshFpTopCover = new THREE.Mesh(ppshFpTopCoverGeo, ppshFpSteelMat);
  ppshFpTopCover.position.set(0, 0.044, -0.095);
  ppshFpGroup.add(ppshFpTopCover);

  // Ejection port cutout on top-right (+X) & reciprocating chrome bolt handle
  const ppshFpEjectSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.025, 0.012, 0.072)), fpBreechMat);
  ppshFpEjectSlot.position.set(0.007, 0.056, -0.118);
  ppshFpGroup.add(ppshFpEjectSlot);

  const ppshFpBolt = new THREE.Group();
  ppshFpBolt.position.set(0, 0.04, -0.105);
  const ppshFpBoltCyl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0135, 0.0135, 0.068, 12)), ppshFpBoltChromeMat);
  ppshFpBoltCyl.rotation.x = Math.PI / 2;
  ppshFpBolt.add(ppshFpBoltCyl);
  const ppshFpBoltKnob = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.011, 0.013)), ppshFpBoltChromeMat);
  ppshFpBoltKnob.position.set(0.025, 0.0, 0.008);
  ppshFpBolt.add(ppshFpBoltKnob);
  const ppshFpSafetyTab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.009, 0.008, 0.014)), ppshFpSteelMat);
  ppshFpSafetyTab.position.set(0.032, 0.006, 0.008);
  ppshFpBolt.add(ppshFpSafetyTab);
  ppshFpGroup.add(ppshFpBolt);

  // Authentic Stamped L-Flip Rear Sight Ears (aligned at Y = +0.068 for razor-sharp ADS sight picture)
  const ppshFpRearBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.011, 0.02)), ppshFpSteelMat);
  ppshFpRearBase.position.set(0, 0.06, -0.012);
  ppshFpGroup.add(ppshFpRearBase);
  for (const rx of [-0.0085, 0.0085]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0046, 0.014, 0.014)), ppshFpSteelMat);
    ear.position.set(rx, 0.067, -0.012);
    ppshFpGroup.add(ear);
  }
  const ppshFpHingePin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0052, 0.0052, 0.048, 8)), ppshFpBoltChromeMat);
  ppshFpHingePin.rotation.z = Math.PI / 2;
  ppshFpHingePin.position.set(0, 0.024, -0.205);
  ppshFpGroup.add(ppshFpHingePin);

  // 3. Iconic 71-Round Circular Steel Drum Magazine + Ribbed Rings + Winding Catch
  const ppshFpMagTower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.033, 0.056, 0.04)), ppshFpDrumMat);
  ppshFpMagTower.position.set(0, -0.02, -0.195);
  ppshFpGroup.add(ppshFpMagTower);

  const ppshFpDrumGeo = trackGeo(new THREE.CylinderGeometry(0.084, 0.084, 0.044, 24));
  ppshFpDrumGeo.rotateX(Math.PI / 2);
  const ppshFpDrum = new THREE.Mesh(ppshFpDrumGeo, ppshFpDrumMat);
  ppshFpDrum.position.set(0, -0.098, -0.195);
  ppshFpGroup.add(ppshFpDrum);

  const ppshFpDrumRibGeo = trackGeo(new THREE.TorusGeometry(0.06, 0.004, 6, 24));
  for (const rz of [-0.172, -0.218]) {
    const rib = new THREE.Mesh(ppshFpDrumRibGeo, ppshFpSteelMat);
    rib.position.set(0, -0.098, rz);
    ppshFpGroup.add(rib);
  }
  const ppshFpDrumHub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.021, 0.021, 0.05, 14)), ppshFpSteelMat);
  ppshFpDrumHub.rotation.x = Math.PI / 2;
  ppshFpDrumHub.position.set(0, -0.098, -0.195);
  ppshFpGroup.add(ppshFpDrumHub);
  const ppshFpDrumLatch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.015, 0.038, 0.009)), ppshFpBoltChromeMat);
  ppshFpDrumLatch.position.set(0, -0.098, -0.168);
  ppshFpGroup.add(ppshFpDrumLatch);

  // 4. Perforated Steel Barrel Cooling Shroud, Cooling Slots, Hooded Front Post & Slanted Compensator
  const ppshFpShroudGeo = trackGeo(new THREE.CylinderGeometry(0.0215, 0.0215, 0.305, 16));
  ppshFpShroudGeo.rotateX(Math.PI / 2);
  const ppshFpShroud = new THREE.Mesh(ppshFpShroudGeo, ppshFpSteelMat);
  ppshFpShroud.position.set(0, 0.036, -0.358);
  ppshFpGroup.add(ppshFpShroud);

  const ppshFpInnerBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.0092, 0.0098, 0.295, 12));
  ppshFpInnerBarrelGeo.rotateX(Math.PI / 2);
  const ppshFpInnerBarrel = new THREE.Mesh(ppshFpInnerBarrelGeo, fpBreechMat);
  ppshFpInnerBarrel.position.set(0, 0.036, -0.355);
  ppshFpGroup.add(ppshFpInnerBarrel);

  const ppshFpSlotGeo = trackGeo(new THREE.BoxGeometry(0.005, 0.0115, 0.027));
  for (let ps = 0; ps < 6; ps++) {
    const sz = -0.24 - ps * 0.04;
    const slotL = new THREE.Mesh(ppshFpSlotGeo, fpBreechMat);
    slotL.position.set(-0.0205, 0.039, sz);
    ppshFpGroup.add(slotL);
    const slotR = new THREE.Mesh(ppshFpSlotGeo, fpBreechMat);
    slotR.position.set(0.0205, 0.039, sz);
    ppshFpGroup.add(slotR);
    const slotTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0105, 0.0042, 0.023)), fpBreechMat);
    slotTop.position.set(0, 0.0565, sz);
    ppshFpGroup.add(slotTop);
  }

  // Slanted Integral Muzzle Brake / Compensator + Recessed Bore + Hooded Front Sight Post (Y = +0.068)
  const ppshFpComp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.037, 0.044, 0.024)), ppshFpSteelMat);
  ppshFpComp.position.set(0, 0.036, -0.515);
  ppshFpComp.rotation.x = -0.26;
  ppshFpGroup.add(ppshFpComp);

  const ppshFpBore = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.007, 10)), fpBreechMat);
  ppshFpBore.rotation.y = Math.PI;
  ppshFpBore.position.set(0, 0.036, -0.528);
  ppshFpGroup.add(ppshFpBore);

  const ppshFpFrontHood = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0105, 0.0105, 0.02, 12, 1, true)), ppshFpSteelMat);
  ppshFpFrontHood.rotation.x = Math.PI / 2;
  ppshFpFrontHood.position.set(0, 0.066, -0.486);
  ppshFpGroup.add(ppshFpFrontHood);
  const ppshFpFrontPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.0034, 0.012, 0.01)), ppshFpBoltChromeMat);
  ppshFpFrontPost.position.set(0, 0.064, -0.486);
  ppshFpGroup.add(ppshFpFrontPost);

  const ppshFpFlashGeo = trackGeo(new THREE.ConeGeometry(0.115, 0.34, 7));
  ppshFpFlashGeo.rotateX(-Math.PI / 2);
  const ppshFpMuzzleFlash = new THREE.Mesh(ppshFpFlashGeo, fpFlashMat);
  ppshFpMuzzleFlash.position.set(0, 0.036, -0.57);
  ppshFpMuzzleFlash.visible = false;
  ppshFpGroup.add(ppshFpMuzzleFlash);

  // White-gloved left support hand cradling the PPSh-41 wooden fore-stock & 71-rd drum
  const ppshLeftSupport = new THREE.Group();
  ppshFpGroup.add(ppshLeftSupport);
  const ppshLSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.3, 8)),
    tunicMat,
  );
  ppshLSleeve.position.set(-0.18, -0.1, -0.1);
  ppshLSleeve.rotation.set(Math.PI * 0.44, 0, -0.5);
  ppshLeftSupport.add(ppshLSleeve);
  const ppshLCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 8)),
    goldMat,
  );
  ppshLCuff.position.set(-0.12, -0.052, -0.16);
  ppshLCuff.rotation.set(Math.PI * 0.44, 0, -0.5);
  ppshLeftSupport.add(ppshLCuff);
  const ppshLGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.044, 8, 8)), gloveMat);
  ppshLGlove.position.set(-0.042, -0.014, -0.185);
  ppshLeftSupport.add(ppshLGlove);

  mergeStaticMeshesByMaterial(ppshLeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(ppshFpGroup, {
    skip: new Set<THREE.Object3D>([ppshFpBolt, ppshFpMuzzleFlash, ppshLeftSupport]),
    trackGeo,
  });

  // First-Person WWII German Erma Werke MP40 9x19mm SMG (第一人稱二戰德軍 MP40 衝鋒槍)
  const mp40FpGroup = new THREE.Group();
  mp40FpGroup.visible = false;
  rightHandRig.add(mp40FpGroup);

  const {
    boltGroup: mp40FpBolt,
    muzzleFlash: mp40FpMuzzleFlash,
  } = populateMp40Assembly(mp40FpGroup, -1, true, trackGeo, trackMat, fpFlashMat);

  const mp40LeftSupport = new THREE.Group();
  mp40FpGroup.add(mp40LeftSupport);
  const mp40LSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.3, 8)),
    tunicMat,
  );
  mp40LSleeve.position.set(-0.18, -0.09, -0.1);
  mp40LSleeve.rotation.set(Math.PI * 0.44, 0, -0.5);
  mp40LeftSupport.add(mp40LSleeve);
  const mp40LCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 8)),
    goldMat,
  );
  mp40LCuff.position.set(-0.12, -0.045, -0.155);
  mp40LCuff.rotation.set(Math.PI * 0.44, 0, -0.5);
  mp40LeftSupport.add(mp40LCuff);
  const mp40LGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.044, 8, 8)), gloveMat);
  mp40LGlove.position.set(-0.042, -0.015, -0.182);
  mp40LeftSupport.add(mp40LGlove);

  mergeStaticMeshesByMaterial(mp40LeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(mp40FpGroup, {
    skip: new Set<THREE.Object3D>([mp40FpBolt, mp40FpMuzzleFlash, mp40LeftSupport]),
    trackGeo,
  });

  // First-Person Type 73 / ZB-26 7.92mm Light Machine Gun (第一人稱 73式 / 捷克式輕機槍)
  const type73FpGroup = new THREE.Group();
  type73FpGroup.visible = false;
  rightHandRig.add(type73FpGroup);

  const {
    boltGroup: type73FpBolt,
    muzzleFlash: type73FpMuzzleFlash,
  } = populateType73Assembly(type73FpGroup, -1, true, trackGeo, trackMat, fpFlashMat);

  const type73LeftSupport = new THREE.Group();
  type73FpGroup.add(type73LeftSupport);
  const type73LSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.05, 0.3, 8)),
    tunicMat,
  );
  type73LSleeve.position.set(-0.19, -0.1, -0.14);
  type73LSleeve.rotation.set(Math.PI * 0.44, 0, -0.5);
  type73LeftSupport.add(type73LSleeve);
  const type73LCuff = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 8)),
    goldMat,
  );
  type73LCuff.position.set(-0.125, -0.055, -0.195);
  type73LCuff.rotation.set(Math.PI * 0.44, 0, -0.5);
  type73LeftSupport.add(type73LCuff);
  const type73LGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.044, 8, 8)), gloveMat);
  type73LGlove.position.set(-0.042, -0.024, -0.22);
  type73LeftSupport.add(type73LGlove);

  mergeStaticMeshesByMaterial(type73LeftSupport, { trackGeo });
  mergeStaticMeshesByMaterial(type73FpGroup, {
    skip: new Set<THREE.Object3D>([type73FpBolt, type73FpMuzzleFlash, type73LeftSupport]),
    trackGeo,
  });

  mergeStaticMeshesByMaterial(rightHandRig, {
    skip: new Set<THREE.Object3D>([
      c96FpGroup,
      deagleFpGroup,
      benelliM4FpGroup,
      ak47FpGroup,
      sovietAk47FpGroup,
      huochongFpGroup,
      stenFpGroup,
      glock18FpGroup,
      ppshFpGroup,
      mp40FpGroup,
      type73FpGroup,
    ]),
    trackGeo,
  });

  // Left Hand & Golden-Hilted Ceremonial Saber (中正劍) — lower-left resting, sweeps up on Q Rally!
  const leftSaberRig = new THREE.Group();
  leftSaberRig.position.set(-0.29, -0.34, -0.44);
  leftSaberRig.rotation.set(0.28, 0.24, -0.18);
  group.add(leftSaberRig);

  const lSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.044, 0.052, 0.34, 8)),
    tunicMat,
  );
  lSleeve.rotation.x = Math.PI * 0.54;
  lSleeve.position.set(-0.03, -0.08, 0.2);
  leftSaberRig.add(lSleeve);

  const lGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.046, 8, 8)), gloveMat);
  lGlove.position.set(0, -0.02, 0.02);
  leftSaberRig.add(lGlove);

  const sHilt = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.015, 0.017, 0.16, 8)),
    goldMat,
  );
  sHilt.position.set(0, 0.01, -0.02);
  leftSaberRig.add(sHilt);

  const sGuard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.02, 0.028)), goldMat);
  sGuard.position.set(0, 0.09, -0.02);
  leftSaberRig.add(sGuard);

  const sBlade = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.014, 0.68, 0.036)),
    mats.steelBlade,
  );
  sBlade.position.set(0, 0.44, -0.02);
  leftSaberRig.add(sBlade);

  mergeStaticMeshesByMaterial(leftSaberRig, { trackGeo });

  // Zero-GC pool of gleaming metallic brass shell casings ejected in 1st-person camera space
  const fpBrassMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xf4c84c,
      emissive: 0x4a3106,
      emissiveIntensity: 0.48,
      specular: 0xfff6cc,
      shininess: 118,
    }),
  );
  const fpShellGeo = trackGeo(new THREE.CylinderGeometry(0.0055, 0.006, 0.028, 7));
  fpShellGeo.rotateX(Math.PI / 2);

  interface FpShellCasing {
    active: boolean;
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    age: number;
    maxAge: number;
  }

  const MAX_FP_SHELLS = 32;
  const fpShells: FpShellCasing[] = Array.from({ length: MAX_FP_SHELLS }, () => {
    const mesh = new THREE.Mesh(fpShellGeo, fpBrassMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      age: 0,
      maxAge: 0.65,
    };
  });
  let nextFpShellIdx = 0;
  let lastShotSeq = 0;
  let boltTravel = 0;
  let boltHoldTimer = 0;
  const _portLocalPos = new THREE.Vector3();

  let recoilAmt = 0;
  let kickZ = 0;
  let kickZVel = 0;
  let kickPitch = 0;
  let kickPitchVel = 0;
  let kickY = 0;
  let kickX = 0;
  let kickRoll = 0;
  let rallyAmt = 0;
  let aimAmt = 0;
  let sprintAmt = 0;
  let swayPhase = 0;

  const update = (
    elapsedSec: number,
    deltaSec: number,
    visible: boolean,
    moving: boolean,
    sprinting: boolean,
    firing: boolean,
    rallying: boolean,
    weapon: ChiangWeaponType = 'c96',
    aiming = false,
    shotSeq = 0,
    reloading = false,
    reloadProgress = 0,
  ) => {
    group.visible = visible;
    if (!visible) {
      lastShotSeq = shotSeq;
      boltTravel = 0;
      boltHoldTimer = 0;
      kickZ = 0;
      kickZVel = 0;
      kickPitch = 0;
      kickPitchVel = 0;
      kickY = 0;
      kickX = 0;
      kickRoll = 0;
      sprintAmt = 0;
      sovietAk47FpMag.position.set(0, -0.01, -0.152);
      sovietAk47FpMag.rotation.set(0, 0, 0);
      for (let i = 0; i < MAX_FP_SHELLS; i++) {
        if (fpShells[i].active) {
          fpShells[i].active = false;
          fpShells[i].mesh.visible = false;
        }
      }
      return;
    }

    const isDeagle = weapon === 'deagle';
    const isBenelliM4 = weapon === 'benelli_m4';
    const isAk = weapon === 'ak47';
    const isSovietAk = weapon === 'soviet_ak47';
    const isHuochong = weapon === 'huochong';
    const isSten = weapon === 'sten';
    const isGlock = weapon === 'glock18';
    const isPpsh = weapon === 'ppsh';
    const isMp40 = weapon === 'mp40';
    const isType73 = weapon === 'type73';
    const isTwoHanded = isBenelliM4 || isAk || isSovietAk || isHuochong || isSten || isPpsh || isMp40 || isType73;
    c96FpGroup.visible = weapon === 'c96';
    deagleFpGroup.visible = isDeagle;
    benelliM4FpGroup.visible = isBenelliM4;
    ak47FpGroup.visible = isAk;
    sovietAk47FpGroup.visible = isSovietAk;
    huochongFpGroup.visible = isHuochong;
    stenFpGroup.visible = isSten;
    glock18FpGroup.visible = isGlock;
    ppshFpGroup.visible = isPpsh;
    mp40FpGroup.visible = isMp40;
    type73FpGroup.visible = isType73;

    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    if (moving) {
      swayPhase += dt * (sprinting ? 12.2 : 7.8);
    }

    const targetAim = aiming && !rallying && !reloading ? 1 : 0;
    aimAmt = THREE.MathUtils.damp(aimAmt, targetAim, isType73 ? 11.5 : 14.5, dt);
    const targetSprint = moving && sprinting && !aiming && !firing && !rallying && !reloading ? 1 : 0;
    sprintAmt = THREE.MathUtils.damp(sprintAmt, targetSprint, 10.5, dt);

    const aimStabilize = 1 - aimAmt * 0.8;
    const swayAmp = (moving ? (sprinting ? 0.022 : 0.013) : 0.003) * aimStabilize;
    const bobX = Math.cos(swayPhase) * swayAmp;
    const bobY = Math.abs(Math.sin(swayPhase)) * swayAmp * 1.15;
    const idleBreath = Math.sin(elapsedSec * 2.1) * 0.004 * aimStabilize;

    const targetRecoil = firing ? 1 : 0;
    recoilAmt = THREE.MathUtils.damp(
      recoilAmt,
      targetRecoil,
      firing ? (isPpsh ? 66 : isGlock ? 48 : isSten ? 40 : isMp40 ? 36 : isType73 ? 38 : isSovietAk ? 30 : isAk ? 34 : 26) : 16,
      dt,
    );

    const targetRally = rallying ? 1 : 0;
    rallyAmt = THREE.MathUtils.damp(rallyAmt, targetRally, 9.5, dt);

    const recoilScale = 1 - aimAmt * 0.42;

    // Trigger genuine per-shot ballistic recoil kick, reciprocating bolt/slide blowback & spinning brass shell ejection!
    if (shotSeq > lastShotSeq) {
      const firedCount = Math.min(3, shotSeq - lastShotSeq);
      lastShotSeq = shotSeq;
      boltTravel = 1.0;
      boltHoldTimer = isPpsh ? 0.011 : isGlock ? 0.02 : isSten ? 0.026 : isMp40 ? 0.03 : isType73 ? 0.035 : isSovietAk ? 0.038 : isAk ? 0.032 : 0.042;

      // Crisp per-shot kinetic recoil impulse (COD-grade rearward punch, muzzle flip & roll torque)
      const shotSign = shotSeq % 2 === 0 ? 1 : -1;
      const sideNoise = Math.sin(shotSeq * 3.71) * 0.55 + shotSign * 0.45;
      const zPunch = (isBenelliM4 ? 0.088 : isDeagle ? 0.068 : isType73 ? 0.056 : isSovietAk ? 0.054 : isAk ? 0.048 : isSten ? 0.042 : isMp40 ? 0.038 : isPpsh ? 0.028 : isGlock ? 0.036 : 0.052) * recoilScale;
      const pPunch = (isBenelliM4 ? 0.245 : isDeagle ? 0.255 : isType73 ? 0.132 : isSovietAk ? 0.136 : isAk ? 0.118 : isSten ? 0.095 : isMp40 ? 0.088 : isPpsh ? 0.072 : isGlock ? 0.145 : 0.205) * recoilScale;
      kickZ = Math.min(0.11, kickZ + zPunch * 0.58);
      kickZVel = Math.min(1.6, kickZVel + zPunch * 11.5);
      kickPitch = Math.min(0.32, kickPitch + pPunch * 0.52);
      kickPitchVel = Math.min(3.4, kickPitchVel + pPunch * 11.0);
      kickY = THREE.MathUtils.clamp(
        kickY + (isBenelliM4 ? 0.026 : isDeagle ? 0.024 : isType73 ? 0.016 : isSovietAk ? 0.017 : isAk ? 0.014 : isGlock ? 0.015 : isMp40 ? 0.011 : isPpsh ? 0.0095 : 0.012) * recoilScale,
        0,
        0.044,
      );
      kickX = THREE.MathUtils.clamp(
        kickX + sideNoise * (isType73 ? 0.0072 : isSovietAk ? 0.0078 : isAk ? 0.0068 : isGlock ? 0.0075 : isMp40 ? 0.0052 : isPpsh ? 0.0048 : 0.0055) * recoilScale,
        -0.022,
        0.022,
      );
      kickRoll = THREE.MathUtils.clamp(
        kickRoll - sideNoise * (isType73 ? 0.05 : isSovietAk ? 0.052 : isAk ? 0.046 : isGlock ? 0.058 : isMp40 ? 0.04 : isPpsh ? 0.036 : 0.042) * recoilScale,
        -0.14,
        0.14,
      );

      rightHandRig.updateMatrix();

      for (let k = 0; k < firedCount; k++) {
        const sh = fpShells[nextFpShellIdx % MAX_FP_SHELLS];
        nextFpShellIdx += 1;
        const seed = shotSeq * 1.73 + k * 2.11;
        const j1 = Math.sin(seed * 5.3);
        const j2 = Math.cos(seed * 7.1);

        if (isBenelliM4) {
          _portLocalPos.set(0.036, 0.036, -0.092);
          sh.mesh.scale.set(1.55, 1.55, 1.75);
          sh.vx = 1.95 + j1 * 0.3;
          sh.vy = 1.15 + j2 * 0.25;
          sh.vz = 0.15 + j1 * 0.15;
        } else if (isDeagle) {
          _portLocalPos.set(0.03, 0.058, -0.046);
          sh.mesh.scale.set(1.25, 1.25, 1.18);
          sh.vx = 1.65 + j1 * 0.3;
          sh.vy = 1.48 + j2 * 0.25;
          sh.vz = 0.28 + j1 * 0.15;
        } else if (isSovietAk) {
          _portLocalPos.set(0.03, 0.044, -0.088);
          sh.mesh.scale.set(0.95, 0.95, 1.42);
          sh.vx = 1.82 + j1 * 0.28;
          sh.vy = 0.88 + j2 * 0.18;
          sh.vz = -0.25 + j1 * 0.16;
        } else if (isAk) {
          _portLocalPos.set(0.028, 0.042, -0.088);
          sh.mesh.scale.set(0.84, 0.84, 1.32);
          sh.vx = 1.62 + j1 * 0.24;
          sh.vy = 0.82 + j2 * 0.16;
          sh.vz = -0.22 + j1 * 0.14;
        } else if (isPpsh) {
          _portLocalPos.set(0.018, 0.058, -0.112);
          sh.mesh.scale.set(0.92, 0.92, 0.98);
          sh.vx = 1.15 + j1 * 0.26;
          sh.vy = 1.12 + j2 * 0.22;
          sh.vz = 0.1 + j1 * 0.14;
        } else if (isType73) {
          // Type 73 / ZB-26 ejects heavy 7.92x57mm Mauser brass right-and-down
          _portLocalPos.set(0.034, 0.036, -0.042);
          sh.mesh.scale.set(0.95, 0.95, 1.5);
          sh.vx = 1.72 + j1 * 0.25;
          sh.vy = 0.65 + j2 * 0.16;
          sh.vz = -0.18 + j1 * 0.12;
        } else if (isMp40) {
          // MP40 throws 9x19mm brass cleanly right-and-up out of the receiver port
          _portLocalPos.set(0.026, 0.052, -0.115);
          sh.mesh.scale.set(0.9, 0.9, 0.9);
          sh.vx = 1.32 + j1 * 0.22;
          sh.vy = 0.94 + j2 * 0.18;
          sh.vz = 0.12 + j1 * 0.12;
        } else if (isSten) {
          _portLocalPos.set(0.034, 0.032, -0.125);
          sh.mesh.scale.set(0.95, 0.95, 0.92);
          sh.vx = 1.38 + j1 * 0.24;
          sh.vy = 0.52 + j2 * 0.16;
          sh.vz = 0.14 + j1 * 0.12;
        } else if (isGlock) {
          _portLocalPos.set(0.028, 0.06, -0.085);
          sh.mesh.scale.set(0.88, 0.88, 0.85);
          sh.vx = 1.28 + j1 * 0.26;
          sh.vy = 0.96 + j2 * 0.22;
          sh.vz = 0.22 + j1 * 0.14;
        } else {
          _portLocalPos.set(0.008, 0.065, -0.055);
          sh.mesh.scale.set(0.95, 0.95, 1.05);
          sh.vx = 0.48 + j1 * 0.18;
          sh.vy = 1.28 + j2 * 0.22;
          sh.vz = 0.24 + j1 * 0.12;
        }
        _portLocalPos.applyMatrix4(rightHandRig.matrix);
        sh.mesh.position.copy(_portLocalPos);
        sh.mesh.rotation.set(j1 * 1.5, j2 * 1.5, seed);
        sh.rx = 18 + j1 * 9;
        sh.ry = 22 + j2 * 10;
        sh.rz = 15 + j1 * 8;
        sh.age = 0;
        sh.maxAge = 0.68;
        sh.active = true;
        sh.mesh.visible = true;
      }
    }

    // Second-order damped recoil spring recovery (snappy kickback + smooth return to sight picture)
    const springK = isPpsh ? 290 : isType73 ? 215 : isSovietAk ? 225 : isAk ? 235 : isGlock ? 255 : isMp40 ? 245 : 230;
    const springDamp = isPpsh ? 29 : isType73 ? 23 : isSovietAk ? 24 : isAk ? 25 : isGlock ? 26 : isMp40 ? 25 : 24;
    kickZVel += (-springK * kickZ - springDamp * kickZVel) * dt;
    kickZ = Math.max(-0.012, kickZ + kickZVel * dt);
    kickPitchVel += (-springK * kickPitch - springDamp * kickPitchVel) * dt;
    kickPitch = Math.max(-0.02, kickPitch + kickPitchVel * dt);
    kickY = THREE.MathUtils.damp(kickY, 0, 18, dt);
    kickX = THREE.MathUtils.damp(kickX, 0, 18, dt);
    kickRoll = THREE.MathUtils.damp(kickRoll, 0, 16, dt);

    // Full 5-phase tactile reload animation (cant → mag rock/drop → fresh mag rock/lock → bolt rack → ready!)
    const rp = reloading ? Math.min(1, Math.max(0, reloadProgress)) : 0;
    const smoothstep = (a: number, b: number, v: number) => {
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    let relX = 0;
    let relY = 0;
    let relZ = 0;
    let relPitch = 0;
    let relYaw = 0;
    let relRoll = 0;
    let relBolt = 0;
    let magDropY = 0;
    let magRockX = 0;
    let magSlideZ = 0;
    let lHandX = 0;
    let lHandY = 0;
    let lHandZ = 0;

    if (reloading && rp > 0) {
      const enterW = smoothstep(0.0, 0.16, rp);
      const exitW = 1 - smoothstep(0.84, 1.0, rp);
      const cantEnv = enterW * exitW;

      // Tilt rifle inward/up so magwell and right-side charging handle are clearly visible!
      const magOutW = smoothstep(0.14, 0.34, rp) * (1 - smoothstep(0.46, 0.64, rp));
      const magSeatBump = Math.exp(-Math.pow((rp - 0.66) / 0.045, 2));
      const rackPhase = smoothstep(0.7, 0.78, rp) * (1 - smoothstep(0.81, 0.87, rp));
      const rackSlamBump = Math.exp(-Math.pow((rp - 0.86) / 0.035, 2));

      relX = -0.065 * cantEnv + 0.015 * rackPhase;
      relY = -0.055 * cantEnv - 0.025 * magOutW + 0.024 * magSeatBump - 0.014 * rackSlamBump;
      relZ = 0.055 * cantEnv + 0.022 * rackPhase;
      relPitch = 0.22 * cantEnv + 0.09 * magSeatBump - 0.055 * rackSlamBump;
      relYaw = 0.36 * cantEnv - 0.12 * smoothstep(0.68, 0.84, rp) * exitW;
      relRoll = 0.52 * cantEnv + 0.14 * smoothstep(0.68, 0.78, rp) * exitW;
      relBolt = rackPhase;

      // Authentic Soviet AK-47 rock-and-lock curved banana magazine choreography!
      const magUnload = smoothstep(0.12, 0.28, rp);
      const magGone = smoothstep(0.26, 0.42, rp);
      const magReturn = smoothstep(0.48, 0.63, rp);
      const magLockIn = smoothstep(0.61, 0.7, rp);
      const outCurve = magUnload * (1 - magLockIn);
      const dropCurve = magGone * (1 - magReturn);
      magRockX = 0.58 * outCurve;
      magDropY = -0.24 * dropCurve - 0.045 * outCurve;
      magSlideZ = -0.045 * dropCurve;

      // Left white-gloved support hand swings down to magwell → fetches fresh mag → racks bolt handle!
      const reachMag = smoothstep(0.08, 0.22, rp) * (1 - smoothstep(0.66, 0.74, rp));
      const reachRack = smoothstep(0.68, 0.76, rp) * (1 - smoothstep(0.84, 0.96, rp));
      lHandX = 0.03 * reachMag + 0.095 * reachRack;
      lHandY = -0.14 * reachMag - 0.22 * dropCurve + 0.055 * reachRack;
      lHandZ = 0.12 * reachMag + 0.16 * reachRack - 0.075 * rackPhase;
    }

    const hipX = isType73 ? 0.225 : isBenelliM4 ? 0.215 : isSten ? 0.22 : isSovietAk ? 0.205 : isAk ? 0.205 : isMp40 ? 0.21 : isPpsh ? 0.21 : isDeagle ? 0.225 : isGlock ? 0.23 : 0.24;
    const hipY = isType73 ? -0.235 : isBenelliM4 ? -0.225 : isSten ? -0.21 : isSovietAk ? -0.215 : isAk ? -0.215 : isMp40 ? -0.21 : isPpsh ? -0.215 : isDeagle ? -0.22 : isGlock ? -0.215 : -0.23;
    const hipZ = isType73 ? -0.35 : isBenelliM4 ? -0.36 : isSten ? -0.37 : isSovietAk ? -0.355 : isAk ? -0.36 : isMp40 ? -0.365 : isPpsh ? -0.35 : isDeagle ? -0.39 : isGlock ? -0.41 : -0.44;
    // Left-offset sights on ZB-26/Type 73 align cleanly past the signature top curved magazine!
    const adsX = isType73 ? 0.028 : 0.0;
    const adsY = isType73 ? -0.072 : isBenelliM4 ? -0.073 : isSten ? -0.058 : isSovietAk ? -0.07 : isAk ? -0.08 : isMp40 ? -0.064 : isPpsh ? -0.068 : isDeagle ? -0.074 : isGlock ? -0.066 : -0.078;
    const adsZ = isType73 ? -0.27 : isBenelliM4 ? -0.265 : isSten ? -0.26 : isSovietAk ? -0.255 : isAk ? -0.25 : isMp40 ? -0.26 : isPpsh ? -0.245 : isDeagle ? -0.285 : isGlock ? -0.3 : -0.33;

    const sprintCarryAmt = sprintAmt * (1 - aimAmt);
    const baseX = THREE.MathUtils.lerp(hipX, adsX, aimAmt);
    const baseY = THREE.MathUtils.lerp(hipY, adsY, aimAmt);
    const baseZ = THREE.MathUtils.lerp(hipZ, adsZ, aimAmt);
    const tacticalSprintX = isTwoHanded ? -0.065 : -0.03;
    const tacticalSprintY = isTwoHanded ? -0.035 : 0.025;
    const tacticalSprintZ = isTwoHanded ? 0.04 : 0.055;
    const tacticalSprintPitch = isTwoHanded ? -0.18 : 0.24;
    const tacticalSprintYaw = isTwoHanded ? 0.44 : 0.22;
    const tacticalSprintRoll = isTwoHanded ? 0.26 : 0.14;
    const hipCantRoll = THREE.MathUtils.lerp(isTwoHanded ? 0.04 : 0.03, 0, aimAmt);

    rightHandRig.position.set(
      baseX + bobX + kickX + tacticalSprintX * sprintCarryAmt + relX,
      baseY - bobY + idleBreath + kickY + recoilAmt * 0.005 * recoilScale + tacticalSprintY * sprintCarryAmt + relY,
      baseZ + kickZ + recoilAmt * 0.012 * recoilScale + tacticalSprintZ * sprintCarryAmt + relZ,
    );
    rightHandRig.rotation.set(
      kickPitch + recoilAmt * 0.025 * recoilScale + tacticalSprintPitch * sprintCarryAmt + relPitch,
      THREE.MathUtils.lerp(isTwoHanded ? 0.065 : 0.04, 0, aimAmt) -
        bobX * 0.65 -
        kickX * 1.4 +
        tacticalSprintYaw * sprintCarryAmt +
        relYaw,
      kickRoll + hipCantRoll + tacticalSprintRoll * sprintCarryAmt + relRoll,
    );

    // Apply rock-and-lock reload motion to Soviet AK-47 magazine, drop/insert to Desert Eagle, and thumb-feed shell to Benelli M4!
    sovietAk47FpMag.position.set(0, -0.01 + (isSovietAk ? magDropY : 0), -0.152 + (isSovietAk ? magSlideZ : 0));
    sovietAk47FpMag.rotation.set(isSovietAk ? magRockX : 0, 0, 0);
    deagleFpMag.position.set(0, -0.098 + (isDeagle ? magDropY * 0.92 : 0), 0.03 + (isDeagle ? magDropY * -0.22 : 0));
    if (isBenelliM4 && reloading && rp > 0.12 && rp < 0.72) {
      // Rhythmic double-shell thumb-feed loading pulse under the Benelli M4 breech!
      const feedCycle = ((rp - 0.12) / 0.3) % 1;
      const lift = Math.sin(feedCycle * Math.PI);
      benelliM4FpReloadShell.visible = true;
      benelliM4FpReloadShell.position.set(0, -0.088 + lift * 0.072, -0.065 - lift * 0.055);
      benelliM4FpReloadShell.rotation.x = 0.25 * (1 - lift);
    } else {
      benelliM4FpReloadShell.visible = false;
    }

    // Spring-return mechanical bolt / slide cycle (combines firing blowback AND reload bolt rack!)
    if (boltHoldTimer > 0) {
      boltHoldTimer = Math.max(0, boltHoldTimer - dt);
    } else if (boltTravel > 0) {
      boltTravel = Math.max(0, boltTravel - dt * (isPpsh ? 48 : isGlock ? 32 : isSten ? 24 : isMp40 ? 22 : isType73 ? 19 : isSovietAk ? 18 : isAk ? 21 : isBenelliM4 ? 16 : isDeagle ? 15 : 17));
    }
    const effBolt = Math.max(boltTravel, relBolt);
    c96FpBolt.position.z = -0.052 + (weapon === 'c96' ? effBolt * 0.072 : 0);
    deagleFpSlide.position.z = -0.012 + (isDeagle ? effBolt * 0.072 : 0);
    benelliM4FpBolt.position.z = -0.098 + (isBenelliM4 ? effBolt * 0.084 : 0);
    akFpBolt.position.z = -0.11 + (isAk ? effBolt * 0.088 : 0);
    sovietAk47FpBolt.position.z = -0.095 + (isSovietAk ? effBolt * 0.094 : 0);
    stenFpBolt.position.z = -0.045 + (isSten ? effBolt * 0.078 : 0);
    glock18FpSlide.position.z = -0.082 + (isGlock ? effBolt * 0.058 : 0);
    ppshFpBolt.position.z = -0.105 + (isPpsh ? effBolt * 0.078 : 0);
    mp40FpBolt.position.z = -0.105 + (isMp40 ? effBolt * 0.076 : 0);
    type73FpBolt.position.z = -0.016 + (isType73 ? effBolt * 0.086 : 0);

    // Advance spinning 1st-person brass shell casings in camera space
    for (let i = 0; i < MAX_FP_SHELLS; i++) {
      const sh = fpShells[i];
      if (!sh.active) continue;
      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.mesh.visible = false;
        continue;
      }
      sh.vy -= 7.8 * dt;
      sh.mesh.position.x += sh.vx * dt;
      sh.mesh.position.y += sh.vy * dt;
      sh.mesh.position.z += sh.vz * dt;
      sh.mesh.rotation.x += sh.rx * dt;
      sh.mesh.rotation.y += sh.ry * dt;
      sh.mesh.rotation.z += sh.rz * dt;
    }

    fpMuzzleFlash.visible = weapon === 'c96' && firing;
    deagleFpMuzzleFlash.visible = isDeagle && firing;
    benelliM4FpMuzzleFlash.visible = isBenelliM4 && firing;
    ak47FpMuzzleFlash.visible = isAk && firing;
    sovietAk47FpMuzzleFlash.visible = isSovietAk && firing;
    huochongFpMuzzleFlash.visible = isHuochong && firing;
    stenFpMuzzleFlash.visible = isSten && firing;
    glock18FpMuzzleFlash.visible = isGlock && firing;
    ppshFpMuzzleFlash.visible = isPpsh && firing;
    mp40FpMuzzleFlash.visible = isMp40 && firing;
    type73FpMuzzleFlash.visible = isType73 && firing;
    if (firing) {
      const fScale =
        ((isHuochong ? 1.48 : isBenelliM4 ? 1.44 : isDeagle ? 1.32 : isType73 ? 1.05 : isSovietAk ? 1.02 : isAk ? 0.92 : isPpsh ? 0.88 : isMp40 ? 0.86 : isSten ? 0.84 : isGlock ? 0.8 : 0.82) +
          Math.sin(elapsedSec * 90) * 0.25) *
        (1 - aimAmt * 0.35);
      const activeFlash = isHuochong
        ? huochongFpMuzzleFlash
        : isBenelliM4
          ? benelliM4FpMuzzleFlash
        : isDeagle
          ? deagleFpMuzzleFlash
          : isType73
            ? type73FpMuzzleFlash
            : isSovietAk
              ? sovietAk47FpMuzzleFlash
              : isAk
                ? ak47FpMuzzleFlash
                : isPpsh
                  ? ppshFpMuzzleFlash
                  : isMp40
                    ? mp40FpMuzzleFlash
                    : isSten
                      ? stenFpMuzzleFlash
                      : isGlock
                        ? glock18FpMuzzleFlash
                        : fpMuzzleFlash;
      activeFlash.scale.setScalar(fScale);
      activeFlash.rotation.z = elapsedSec * (isGlock ? 56 : isPpsh ? 50 : isSten ? 44 : isMp40 ? 40 : isType73 ? 38 : isSovietAk ? 34 : isAk ? 36 : isBenelliM4 ? 32 : isDeagle ? 30 : 28);
    }

    // Keep left support hand on fore-grip / mag housing and animate it during reload!
    const showSaber = !isTwoHanded || rallyAmt > 0.06;
    benelliM4LeftSupport.visible = isBenelliM4 && rallyAmt <= 0.06;
    benelliM4LeftSupport.position.set(lHandX, lHandY, lHandZ);
    ak47LeftSupport.visible = isAk && rallyAmt <= 0.06;
    ak47LeftSupport.position.set(lHandX, lHandY, lHandZ);
    sovietAk47LeftSupport.visible = isSovietAk && rallyAmt <= 0.06;
    sovietAk47LeftSupport.position.set(lHandX, lHandY, lHandZ);
    huochongLeftSupport.visible = isHuochong && rallyAmt <= 0.06;
    huochongLeftSupport.position.set(lHandX, lHandY, lHandZ);
    stenLeftSupport.visible = isSten && rallyAmt <= 0.06;
    stenLeftSupport.position.set(lHandX, lHandY, lHandZ);
    ppshLeftSupport.visible = isPpsh && rallyAmt <= 0.06;
    ppshLeftSupport.position.set(lHandX, lHandY, lHandZ);
    mp40LeftSupport.visible = isMp40 && rallyAmt <= 0.06;
    mp40LeftSupport.position.set(lHandX, lHandY, lHandZ);
    type73LeftSupport.visible = isType73 && rallyAmt <= 0.06;
    type73LeftSupport.position.set(lHandX, lHandY, lHandZ);
    leftSaberRig.visible = showSaber;
    if (showSaber) {
      const adsDropY = aimAmt * 0.14;
      leftSaberRig.position.set(
        THREE.MathUtils.lerp(-0.31 - bobX * 0.8 - aimAmt * 0.08 + lHandX, -0.14, rallyAmt),
        THREE.MathUtils.lerp(-0.42 - bobY * 0.7 + idleBreath - adsDropY + lHandY * 0.45, -0.14, rallyAmt),
        THREE.MathUtils.lerp(-0.46 + lHandZ * 0.5, -0.52, rallyAmt),
      );
      leftSaberRig.rotation.set(
        THREE.MathUtils.lerp(0.45, -0.18, rallyAmt),
        THREE.MathUtils.lerp(0.28, -0.15, rallyAmt),
        THREE.MathUtils.lerp(-0.22, -0.34, rallyAmt),
      );
    }
  };

  return { group, update };
}

