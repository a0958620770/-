import type { CraftsmanRig } from './constructionCrew';

export type RagdollImpactKind = 'body' | 'headshot' | 'blast';

export interface EnemyRagdollState {
  active: boolean;
  kind: RagdollImpactKind;
  rx: number;
  rvX: number;
  rz: number;
  rvZ: number;
  yawSpin: number;
  hipsY: number;
  hipsVY: number;
  torsoX: number;
  tvX: number;
  torsoZ: number;
  tvZ: number;
  headX: number;
  hvX: number;
  headZ: number;
  hvZ: number;
  laX: number;
  lavX: number;
  laZ: number;
  lavZ: number;
  raX: number;
  ravX: number;
  raZ: number;
  ravZ: number;
  lfX: number;
  lfvX: number;
  rfX: number;
  rfvX: number;
  llX: number;
  llvX: number;
  llZ: number;
  llvZ: number;
  rlX: number;
  rlvX: number;
  rlZ: number;
  rlvZ: number;
  bounced: boolean;
  kneelTimer: number;
}

export function createEnemyRagdollState(): EnemyRagdollState {
  return {
    active: false,
    kind: 'body',
    rx: 0,
    rvX: 0,
    rz: 0,
    rvZ: 0,
    yawSpin: 0,
    hipsY: 0.84,
    hipsVY: 0,
    torsoX: 0,
    tvX: 0,
    torsoZ: 0,
    tvZ: 0,
    headX: 0,
    hvX: 0,
    headZ: 0,
    hvZ: 0,
    laX: 0,
    lavX: 0,
    laZ: 0,
    lavZ: 0,
    raX: 0,
    ravX: 0,
    raZ: 0,
    ravZ: 0,
    lfX: 0,
    lfvX: 0,
    rfX: 0,
    rfvX: 0,
    llX: 0,
    llvX: 0,
    llZ: 0,
    llvZ: 0,
    rlX: 0,
    rlvX: 0,
    rlZ: 0,
    rlvZ: 0,
    bounced: false,
    kneelTimer: 0,
  };
}

function randRange(seed: number, min: number, max: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const f = s - Math.floor(s);
  return min + f * (max - min);
}

/**
 * Seeds limb angular velocities from the bullet/blast direction transformed
 * into the character's local facing frame so each corpse folds naturally.
 */
export function initEnemyRagdoll(
  state: EnemyRagdollState,
  rig: CraftsmanRig,
  curYaw: number,
  hitNx: number,
  hitNz: number,
  kind: RagdollImpactKind,
  seed: number,
  blastPower = 0,
): void {
  const sinY = Math.sin(curYaw);
  const cosY = Math.cos(curYaw);
  // Project world hit vector onto soldier's local forward (+Z) & right (+X)
  const localFwd = hitNx * sinY + hitNz * cosY;
  const localRight = hitNx * cosY - hitNz * sinY;
  const fwdSign = Math.abs(localFwd) > 0.15 ? Math.sign(localFwd) : -1;

  state.active = true;
  state.kind = kind;
  state.rx = rig.root.rotation.x;
  state.rz = rig.root.rotation.z;
  state.hipsY = rig.hips.position.y || 0.84;
  state.torsoX = rig.torso.rotation.x;
  state.torsoZ = rig.torso.rotation.z;
  state.headX = rig.head.rotation.x;
  state.headZ = rig.head.rotation.z;
  state.laX = rig.leftArm.rotation.x;
  state.laZ = rig.leftArm.rotation.z;
  state.raX = rig.rightArm.rotation.x;
  state.raZ = rig.rightArm.rotation.z;
  state.lfX = rig.leftForearm.rotation.x;
  state.rfX = rig.rightForearm.rotation.x;
  state.llX = rig.leftLeg.rotation.x;
  state.llZ = rig.leftLeg.rotation.z;
  state.rlX = rig.rightLeg.rotation.x;
  state.rlZ = rig.rightLeg.rotation.z;
  state.bounced = false;

  const r1 = randRange(seed + 1, -1, 1);
  const r2 = randRange(seed + 2, -1, 1);
  const r3 = randRange(seed + 3, -1, 1);
  const r4 = randRange(seed + 4, -1, 1);

  if (kind === 'headshot') {
    state.kneelTimer = 0;
    state.hipsVY = -0.15;
    state.rvX = fwdSign * randRange(seed + 5, 6.2, 8.8);
    state.rvZ = localRight * randRange(seed + 6, 1.4, 2.8) + r1 * 0.9;
    state.yawSpin = r2 * 2.2;
    state.tvX = fwdSign * randRange(seed + 7, 2.2, 3.6);
    state.tvZ = r3 * 1.4;
    state.hvX = fwdSign * 14.5;
    state.hvZ = r4 * 6.5;
    state.lavX = -fwdSign * randRange(seed + 8, 2.5, 5.2);
    state.lavZ = -randRange(seed + 9, 2.8, 5.6);
    state.ravX = -fwdSign * randRange(seed + 10, 2.2, 4.9);
    state.ravZ = randRange(seed + 11, 2.8, 5.8);
    state.lfvX = randRange(seed + 12, -4.5, -1.6);
    state.rfvX = randRange(seed + 13, -4.8, -1.4);
    state.llvX = randRange(seed + 14, -2.8, 2.2);
    state.rlvX = randRange(seed + 15, -2.4, 2.8);
    state.llvZ = -randRange(seed + 16, 0.5, 1.8);
    state.rlvZ = randRange(seed + 17, 0.5, 1.8);
  } else if (kind === 'blast') {
    const p = 0.8 + Math.min(1.4, blastPower * 0.9);
    state.kneelTimer = 0;
    state.hipsVY = 0.4;
    state.rvX = fwdSign * randRange(seed + 5, 7.0, 12.0) * p;
    state.rvZ = (localRight * 4.5 + r1 * 3.8) * p;
    state.yawSpin = r2 * 6.5 * p;
    state.tvX = r3 * 5.2 * p;
    state.tvZ = r4 * 3.8 * p;
    state.hvX = -fwdSign * 9.5 * p;
    state.hvZ = r1 * 7.2 * p;
    state.lavX = randRange(seed + 8, -9.0, 6.0) * p;
    state.lavZ = -randRange(seed + 9, 4.5, 9.5) * p;
    state.ravX = randRange(seed + 10, -8.5, 6.5) * p;
    state.ravZ = randRange(seed + 11, 4.5, 9.5) * p;
    state.lfvX = randRange(seed + 12, -8.0, -2.0);
    state.rfvX = randRange(seed + 13, -8.5, -2.0);
    state.llvX = randRange(seed + 14, -6.5, 6.5) * p;
    state.rlvX = randRange(seed + 15, -6.5, 6.5) * p;
    state.llvZ = -randRange(seed + 16, 1.2, 3.6);
    state.rlvZ = randRange(seed + 17, 1.2, 3.6);
  } else {
    // Body shot: brief limp buckle/kneel losing strength, then gravity ragdoll tumble
    state.kneelTimer = randRange(seed + 18, 0.36, 0.52);
    state.hipsVY = -0.32;
    state.rvX = fwdSign * randRange(seed + 5, 0.55, 1.15);
    state.rvZ = localRight * 0.9 + r1 * 0.55;
    state.yawSpin = r2 * 0.95;
    state.tvX = randRange(seed + 7, 2.2, 3.4);
    state.tvZ = r3 * 0.85;
    state.hvX = randRange(seed + 8, 2.8, 4.6);
    state.hvZ = r4 * 1.9;
    state.lavX = randRange(seed + 9, 1.4, 2.8);
    state.lavZ = -randRange(seed + 10, 0.8, 1.9);
    state.ravX = randRange(seed + 11, 1.2, 2.6);
    state.ravZ = randRange(seed + 12, 0.8, 2.1);
    state.lfvX = randRange(seed + 13, -3.6, -1.5);
    state.rfvX = randRange(seed + 14, -3.8, -1.4);
    state.llvX = randRange(seed + 15, -3.4, -1.8);
    state.rlvX = randRange(seed + 16, 1.4, 3.0);
    state.llvZ = -randRange(seed + 17, 0.4, 1.1);
    state.rlvZ = randRange(seed + 19, 0.4, 1.2);
  }
}

function solveJoint(
  pos: number,
  vel: number,
  dt: number,
  minVal: number,
  maxVal: number,
  damping: number,
  restitution: number,
  gravityPull = 0,
): [number, number] {
  let v = vel + gravityPull * dt;
  v *= Math.exp(-damping * dt);
  let p = pos + v * dt;
  if (p < minVal) {
    p = minVal;
    if (v < -0.12) {
      v = -v * restitution;
    } else {
      v = 0;
    }
  } else if (p > maxVal) {
    p = maxVal;
    if (v > 0.12) {
      v = -v * restitution;
    } else {
      v = 0;
    }
  }
  return [p, v];
}

function stepRagdollSubstep(
  state: EnemyRagdollState,
  dt: number,
): number {
  const targetFlatPitch = Math.PI * 0.488;
  const sinRx = Math.sin(state.rx);
  const cosRx = Math.cos(state.rx);
  const sinRz = Math.sin(state.rz);
  let impactImpulse = 0;

  if (state.kneelTimer > 0) {
    state.kneelTimer = Math.max(0, state.kneelTimer - dt);
    // Gravity sinks hips downward as legs give out before losing balance
    state.hipsVY -= 2.4 * dt;
    state.hipsY += state.hipsVY * dt;
    if (state.hipsY < 0.44) {
      state.hipsY = 0.44;
      if (state.hipsVY < -0.3) {
        // Knee-hit jolt subtly swings head and limp arms forward
        state.hvX += 2.6;
        state.lavX += 1.5;
        state.ravX += 1.4;
      }
      state.hipsVY = 0;
    }
    const fallSign = Math.abs(state.rx) > 0.03 ? Math.sign(state.rx) : state.rvX >= 0 ? 1 : -1;
    state.rvX += fallSign * (2.6 + 3.2 * Math.abs(sinRx)) * dt;
    if (state.kneelTimer <= 0.02) {
      state.rvX += fallSign * 3.8;
      state.lavZ -= 2.6;
      state.ravZ += 2.8;
      state.lfvX -= 1.8;
      state.rfvX -= 1.8;
    }
  } else {
    // Physical inverted-pendulum gravity torque proportional to sin(tilt)
    const absRx = Math.abs(state.rx);
    if (absRx < targetFlatPitch) {
      const sign = absRx > 0.015 ? Math.sign(state.rx) : state.rvX >= 0 ? 1 : -1;
      const gAccel = state.kind === 'headshot' ? 23.0 : state.kind === 'blast' ? 17.5 : 15.2;
      const lever = Math.max(0.24, Math.abs(sinRx) + 0.14 * cosRx);
      state.rvX += sign * gAccel * lever * dt;
    }
    // Smoothly drop hips to floor height as torso approaches horizontal
    const flatRatio = Math.min(1, absRx / targetFlatPitch);
    const targetHipsY = 0.84 - flatRatio * flatRatio * 0.64;
    const hipsErr = targetHipsY - state.hipsY;
    state.hipsVY += hipsErr * 34.0 * dt;
    state.hipsVY *= Math.exp(-9.5 * dt);
    state.hipsY += state.hipsVY * dt;
    if (state.hipsY < 0.18) {
      state.hipsY = 0.18;
      state.hipsVY = Math.max(0, state.hipsVY * -0.18);
    }
  }

  // Root pitch integration + ground-slap impulse transfer into limbs
  const prevRvX = state.rvX;
  state.rvX *= Math.exp(-(state.kneelTimer > 0 ? 3.0 : 1.55) * dt);
  state.rx += state.rvX * dt;
  if (state.rx > targetFlatPitch) {
    state.rx = targetFlatPitch;
    if (state.rvX > 0.9) {
      impactImpulse = Math.min(8.5, state.rvX * 0.72);
      state.rvX = -state.rvX * (state.bounced ? 0.12 : 0.34);
      state.bounced = true;
    } else {
      state.rvX = 0;
    }
  } else if (state.rx < -targetFlatPitch) {
    state.rx = -targetFlatPitch;
    if (state.rvX < -0.9) {
      impactImpulse = Math.min(8.5, Math.abs(state.rvX) * 0.72);
      state.rvX = -state.rvX * (state.bounced ? 0.12 : 0.34);
      state.bounced = true;
    } else {
      state.rvX = 0;
    }
  }

  // Root angular acceleration couples directly into upper-body whip (inertial lag)
  const rootAccel = Math.max(-28, Math.min(28, (state.rvX - prevRvX) / dt));
  const flatFactor = Math.min(1, Math.abs(state.rx) / targetFlatPitch);

  if (impactImpulse > 0) {
    const dir = state.rx >= 0 ? -1 : 1;
    state.tvX += dir * impactImpulse * 0.38;
    state.hvX += dir * impactImpulse * 0.92;
    state.hvZ += (state.rz >= 0 ? 1 : -1) * impactImpulse * 0.32;
    state.lavX += dir * impactImpulse * 0.55;
    state.ravX += dir * impactImpulse * 0.48;
    state.lavZ -= impactImpulse * 0.58;
    state.ravZ += impactImpulse * 0.58;
    state.lfvX -= impactImpulse * 0.62;
    state.rfvX -= impactImpulse * 0.6;
    state.llvX -= dir * impactImpulse * 0.36;
    state.rlvX += dir * impactImpulse * 0.34;
    state.rvZ += (state.rz >= 0 ? 1 : -1) * impactImpulse * 0.12;
  }

  // Root roll & yaw settling
  const rollGrav = 5.4 * sinRz * (1 - flatFactor * 0.65);
  [state.rz, state.rvZ] = solveJoint(state.rz, state.rvZ, dt, -0.58, 0.58, 2.9, 0.28, -rollGrav);
  state.yawSpin *= Math.exp(-(2.4 + flatFactor * 3.2) * dt);

  // Orientation-coupled gravity pulls so limbs actually hang and settle naturally
  const inertialWhip = -rootAccel * 0.085;
  const gX = -sinRx * 9.81;
  const gZ = sinRz * 7.5;
  const gVert = 1.0 - Math.abs(sinRx);
  const settleDamp = flatFactor * 2.2;

  [state.torsoX, state.tvX] = solveJoint(
    state.torsoX,
    state.tvX + inertialWhip * 0.55 * dt,
    dt,
    -0.5,
    0.66,
    3.1 + settleDamp,
    0.26,
    gX * 0.22 - state.torsoX * 1.4,
  );
  [state.torsoZ, state.tvZ] = solveJoint(
    state.torsoZ,
    state.tvZ,
    dt,
    -0.38,
    0.38,
    3.4 + settleDamp,
    0.22,
    gZ * 0.2 - state.torsoZ * 1.8,
  );

  // Head pendulum (looser neck swing + crisp rebound)
  [state.headX, state.hvX] = solveJoint(
    state.headX,
    state.hvX + inertialWhip * 1.45 * dt,
    dt,
    -0.86,
    0.78,
    2.65 + settleDamp * 0.85,
    0.34,
    gX * 0.32 - Math.sin(state.headX + state.torsoX) * 2.6 * gVert,
  );
  [state.headZ, state.hvZ] = solveJoint(
    state.headZ,
    state.hvZ,
    dt,
    -0.68,
    0.68,
    2.8 + settleDamp * 0.9,
    0.28,
    gZ * 0.38 - state.headZ * 1.6,
  );

  // Upper arms drape outward and follow gravity as body rotates flat
  [state.laX, state.lavX] = solveJoint(
    state.laX,
    state.lavX + inertialWhip * 0.95 * dt,
    dt,
    -1.72,
    1.42,
    2.15 + settleDamp * 0.95,
    0.3,
    gX * 0.34 - Math.sin(state.laX + state.rx) * 3.1,
  );
  [state.laZ, state.lavZ] = solveJoint(
    state.laZ,
    state.lavZ,
    dt,
    -1.52,
    0.08,
    2.35 + settleDamp,
    0.32,
    -3.2 * (0.45 + flatFactor * 0.55) + gZ * 0.25,
  );
  [state.raX, state.ravX] = solveJoint(
    state.raX,
    state.ravX + inertialWhip * 0.9 * dt,
    dt,
    -1.72,
    1.42,
    2.15 + settleDamp * 0.95,
    0.3,
    gX * 0.31 - Math.sin(state.raX + state.rx) * 2.9,
  );
  [state.raZ, state.ravZ] = solveJoint(
    state.raZ,
    state.ravZ,
    dt,
    -0.08,
    1.52,
    2.35 + settleDamp,
    0.32,
    3.2 * (0.45 + flatFactor * 0.55) + gZ * 0.25,
  );

  // Forearms / elbows bend naturally with secondary whip then relax slightly
  [state.lfX, state.lfvX] = solveJoint(
    state.lfX,
    state.lfvX + inertialWhip * 1.15 * dt,
    dt,
    -1.65,
    0.04,
    2.55 + settleDamp * 0.9,
    0.26,
    -1.9 * (0.4 + 0.6 * cosRx) - Math.sin(state.lfX) * 1.2,
  );
  [state.rfX, state.rfvX] = solveJoint(
    state.rfX,
    state.rfvX + inertialWhip * 1.12 * dt,
    dt,
    -1.65,
    0.04,
    2.55 + settleDamp * 0.9,
    0.26,
    -1.9 * (0.4 + 0.6 * cosRx) - Math.sin(state.rfX) * 1.2,
  );

  // Legs splay softly and bounce flat when hitting the ground
  [state.llX, state.llvX] = solveJoint(
    state.llX,
    state.llvX - inertialWhip * 0.65 * dt,
    dt,
    -0.96,
    0.82,
    2.55 + settleDamp * 1.05,
    0.26,
    gX * 0.16 - Math.sin(state.llX + state.rx) * 2.1,
  );
  [state.llZ, state.llvZ] = solveJoint(
    state.llZ,
    state.llvZ,
    dt,
    -0.56,
    0.06,
    2.9 + settleDamp * 1.1,
    0.22,
    -1.15 * (0.35 + flatFactor * 0.65),
  );
  [state.rlX, state.rlvX] = solveJoint(
    state.rlX,
    state.rlvX - inertialWhip * 0.65 * dt,
    dt,
    -0.96,
    0.82,
    2.55 + settleDamp * 1.05,
    0.26,
    gX * 0.16 - Math.sin(state.rlX + state.rx) * 2.1,
  );
  [state.rlZ, state.rlvZ] = solveJoint(
    state.rlZ,
    state.rlvZ,
    dt,
    -0.06,
    0.56,
    2.9 + settleDamp * 1.1,
    0.22,
    1.15 * (0.35 + flatFactor * 0.65),
  );

  return state.yawSpin * dt;
}

/**
 * Steps the damped multi-limb ragdoll simulation with 2x sub-stepping for smooth
 * pendulum joint swings and crisp ground-slap bounce. Returns updated yaw.
 */
export function stepEnemyRagdoll(
  state: EnemyRagdollState,
  rig: CraftsmanRig,
  dtRaw: number,
  baseX: number,
  baseY: number,
  baseZ: number,
  baseYaw: number,
): number {
  const dt = Math.min(0.05, Math.max(0.001, dtRaw));
  const substeps = dt > 0.018 ? 2 : 1;
  const subDt = dt / substeps;
  let yawDelta = 0;
  for (let s = 0; s < substeps; s++) {
    yawDelta += stepRagdollSubstep(state, subDt);
  }
  const nextYaw = baseYaw + yawDelta;

  // Apply to Three.js rig
  rig.root.position.set(baseX, baseY, baseZ);
  rig.root.rotation.set(state.rx, nextYaw, state.rz);
  rig.hips.position.y = state.hipsY;
  rig.torso.rotation.set(state.torsoX, 0, state.torsoZ);
  rig.head.rotation.set(state.headX, 0, state.headZ);
  rig.leftArm.rotation.set(state.laX, 0, state.laZ);
  rig.leftForearm.rotation.x = state.lfX;
  rig.rightArm.rotation.set(state.raX, 0, state.raZ);
  rig.rightForearm.rotation.x = state.rfX;
  rig.leftLeg.rotation.set(state.llX, 0, state.llZ);
  rig.rightLeg.rotation.set(state.rlX, 0, state.rlZ);

  return nextYaw;
}

export function resetEnemyRagdoll(state: EnemyRagdollState, rig: CraftsmanRig, yaw: number): void {
  state.active = false;
  state.bounced = false;
  state.kneelTimer = 0;
  state.rx = 0;
  state.rvX = 0;
  state.rz = 0;
  state.rvZ = 0;
  state.yawSpin = 0;
  state.hipsY = 0.84;
  state.hipsVY = 0;
  rig.hips.position.y = 0.84;
  rig.root.rotation.set(0, yaw, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.leftArm.rotation.set(0, 0, 0);
  rig.leftForearm.rotation.set(0, 0, 0);
  rig.rightArm.rotation.set(0, 0, 0);
  rig.rightForearm.rotation.set(0, 0, 0);
  rig.leftLeg.rotation.set(0, 0, 0);
  rig.rightLeg.rotation.set(0, 0, 0);
}
