import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { QualityPreset } from "./settings";

/** Vertical FOV for a horizontal FOV given at 16:9. */
export const verticalFov = (horizontal: number) =>
  THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(horizontal) / 2) * (9 / 16)));

/** Renderer, scene, camera and post processing shared by the game and the menu. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(65, 1, 0.08, 700);
  width = 1;
  height = 1;
  private composer: EffectComposer | null = null;
  private readonly observer: ResizeObserver;

  constructor(
    private readonly host: HTMLElement,
    preset: QualityPreset,
    private readonly overlay?: { scene: THREE.Scene; camera: THREE.PerspectiveCamera },
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: !preset.bloom && preset.msaa > 0,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(
      preset.pixelRatio < 1 ? preset.pixelRatio : Math.min(window.devicePixelRatio, preset.pixelRatio),
    );
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = preset.shadows > 0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    host.appendChild(canvas);

    if (preset.bloom) {
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: preset.msaa });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      if (overlay) {
        const pass = new RenderPass(overlay.scene, overlay.camera);
        pass.clear = false;
        pass.clearDepth = true;
        this.composer.addPass(pass);
      }
      // High threshold: only emissive parts and hot effects should glow.
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.45, 1.15));
      this.composer.addPass(new OutputPass());
    } else {
      this.renderer.autoClear = false;
    }

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  private resize() {
    this.width = Math.max(1, this.host.clientWidth);
    this.height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(this.width, this.height, false);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(this.width, this.height);
    for (const camera of [this.camera, this.overlay?.camera]) {
      if (!camera) continue;
      camera.aspect = this.width / this.height;
      camera.updateProjectionMatrix();
    }
  }

  render() {
    if (this.composer) {
      this.composer.render();
      return;
    }
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (this.overlay) {
      this.renderer.clearDepth();
      this.renderer.render(this.overlay.scene, this.overlay.camera);
    }
  }

  dispose() {
    this.observer.disconnect();
    for (const pass of this.composer?.passes ?? []) pass.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
