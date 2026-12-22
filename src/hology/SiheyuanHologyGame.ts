import { GameInstance, inject, Service, ViewController, World } from '@hology/core/gameplay';
import { RenderingView } from '@hology/core/rendering';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setFlagLowEndProfile } from '../scene/flagAnimation';
import { optimizeSceneMaterials, optimizeSceneShadows } from '../scene/meshOptimizer';
import {
  AtmosphereWeatherActor,
  BattlefieldCombatActor,
  CommanderViewActor,
  SiheyuanArchitectureActor,
  VillageEconomyActor,
} from './BattlefieldActors';
import { BattlefieldBridgeService } from './BattlefieldBridgeService';
import { SiheyuanHologyRenderingView } from './SiheyuanHologyRenderingView';

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

/**
 * Primary Hology Engine GameInstance managing scene actor spawning,
 * GPU batching / material optimization, matrix freezing, and teardown.
 */
@Service()
export class SiheyuanHologyGame extends GameInstance {
  private readonly world = inject(World);
  private readonly viewController = inject(ViewController);
  private readonly renderingView = inject(RenderingView) as unknown as SiheyuanHologyRenderingView;

  atmosphereActor!: AtmosphereWeatherActor;
  commanderActor!: CommanderViewActor;
  architectureActor!: SiheyuanArchitectureActor;
  villageActor!: VillageEconomyActor;
  combatActor!: BattlefieldCombatActor;

  private optimizedMaterialsHandle: { dispose: () => void } | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private unloaded = false;

  private get bridge(): BattlefieldBridgeService {
    return this.renderingView.bridge;
  }

  async onStart(): Promise<void> {
    if (this.unloaded) return;

    this.bridge.callbacks.onLoadProgress?.(24, '生成青磚琉璃瓦、黨徽與 PBR 材質...');
    await yieldFrame();
    if (this.unloaded) return;

    // 1. Spawn Atmosphere & Weather Actor + Commander View Actor (defines tick order 1 & 2)
    this.atmosphereActor = await this.world.spawnActor(AtmosphereWeatherActor);
    if (this.unloaded) return;
    this.commanderActor = await this.world.spawnActor(CommanderViewActor);
    if (this.unloaded) return;

    this.bridge.callbacks.onLoadProgress?.(44, '構築京華四合院、農田與胡同市集...');
    await yieldFrame();
    if (this.unloaded) return;

    // 2. Spawn Siheyuan Architecture & Village Economy Actors (tick order 3 & 4)
    this.architectureActor = await this.world.spawnActor(SiheyuanArchitectureActor);
    if (this.unloaded) return;
    this.architectureActor.buildWithMaterials(this.atmosphereActor.materials);

    this.villageActor = await this.world.spawnActor(VillageEconomyActor);
    if (this.unloaded) return;
    this.villageActor.buildWithMaterials(this.atmosphereActor.materials);

    this.bridge.callbacks.onLoadProgress?.(68, '部署南京城總司令部、空軍基地與敵軍坦克連...');
    await yieldFrame();
    if (this.unloaded) return;

    // 3. Spawn Battlefield Combat Actor (tick order 5) and wire cross-actor links
    this.combatActor = await this.world.spawnActor(BattlefieldCombatActor);
    if (this.unloaded) return;
    this.combatActor.buildCombat(
      this.atmosphereActor.materials,
      this.architectureActor.built.destructibleBuildings,
      this.commanderActor,
    );

    this.villageActor.bindSentry(this.combatActor.sentrySystem);
    this.commanderActor.attachViewmodelAndTargets(
      this.atmosphereActor.materials,
      this.architectureActor.built,
      this.combatActor.sentrySystem,
    );
    this.atmosphereActor.bindCollaborators(
      this.architectureActor.built,
      this.architectureActor.crew.siteLights,
      this.combatActor.sentrySystem,
    );

    this.bridge.callbacks.onLoadProgress?.(86, '載入天候光影與著色器編譯...');
    await yieldFrame();
    if (this.unloaded) return;

    const scene = this.world.scene;
    const isSoftwareGl = this.renderingView.isSoftwareGl;
    const isLowEndIGpu = this.renderingView.isLowEndIGpu;
    const isUltraLow = isSoftwareGl || isLowEndIGpu;
    const maxAniso = isUltraLow
      ? 1
      : this.bridge.performanceMode
        ? 2
        : Math.min(this.renderingView.renderer.capabilities.getMaxAnisotropy(), 8);

    setFlagLowEndProfile(isUltraLow || this.bridge.performanceMode);

    // Build a procedural studio environment reflection map so bare metals, chrome firearms,
    // bronze fittings, gilded statues, armor, and clearcoat flags catch realistic reflections.
    const pmremGenerator = new THREE.PMREMGenerator(this.renderingView.renderer);
    pmremGenerator.compileEquirectangularShader();
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = isUltraLow ? 0.45 : 0.68;
    this.envTarget = envTarget;
    pmremGenerator.dispose();

    // Strip all secondary PointLights on HD 4600 / software GL so shaders compile with NUM_POINT_LIGHTS 0
    if (isUltraLow) {
      const lightsToDetach: THREE.Object3D[] = [];
      scene.traverse((obj) => {
        if (obj instanceof THREE.PointLight) {
          lightsToDetach.push(obj);
        }
      });
      for (let i = 0; i < lightsToDetach.length; i++) {
        lightsToDetach[i].parent?.remove(lightsToDetach[i]);
      }
    }

    // 4. Optimize materials while preserving PBR metals, bump/normal relief, Phong speculars,
    //    and crisp trilinear + anisotropic filtering on capable GPUs.
    this.optimizedMaterialsHandle = optimizeSceneMaterials(
      scene,
      envTarget.texture,
      maxAniso,
      isUltraLow || this.bridge.performanceMode,
    );
    if (!isUltraLow) {
      optimizeSceneShadows(scene, 3.0);
    }

    this.architectureActor.built.postOptimizeMerge();
    this.architectureActor.crew.postOptimizeMerge();
    this.villageActor.farmland.postOptimizeMerge();
    this.villageActor.mineSystem.postOptimizeMerge();
    this.villageActor.stableSystem.postOptimizeMerge();
    this.villageActor.marketSystem.postOptimizeMerge();
    this.villageActor.teaPavilionSystem.postOptimizeMerge();
    this.villageActor.courtyardChessSystem.postOptimizeMerge();
    this.villageActor.herbMountainSystem.postOptimizeMerge();
    this.combatActor.sentrySystem.postOptimizeMerge();
    this.combatActor.initBatcher();

    // Freeze recursive matrixWorld traversal across ~8,000 static meshes; actors sync dynamic parts surgically
    scene.updateMatrixWorld(true);
    scene.matrixWorldAutoUpdate = false;

    if (!isSoftwareGl) {
      this.renderingView.renderer.compile(scene, this.commanderActor.camera);
    }

    // Ensure ViewController tick rate matches native high-FPS mode
    this.viewController.timeScale = 1;
    this.bridge.callbacks.onLoadProgress?.(100, '全軍整備完畢，進入戰場');
  }

  onUnload(): void {
    this.unloaded = true;
    this.optimizedMaterialsHandle?.dispose();
    this.optimizedMaterialsHandle = null;
    if (this.world?.scene && this.envTarget && this.world.scene.environment === this.envTarget.texture) {
      this.world.scene.environment = null;
    }
    this.envTarget?.dispose();
    this.envTarget = null;
  }
}

export const HOLOGY_BATTLEFIELD_ACTORS = {
  AtmosphereWeatherActor,
  CommanderViewActor,
  SiheyuanArchitectureActor,
  VillageEconomyActor,
  BattlefieldCombatActor,
};
