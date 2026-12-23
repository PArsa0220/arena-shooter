"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Character } from "@/game/client/character";
import { QUALITY, type Quality } from "@/game/client/settings";
import { Stage } from "@/game/client/stage";
import { buildWorld, type WorldView } from "@/game/client/world";
import { getMap } from "@/game/shared/maps";
import type { Appearance, MapId } from "@/game/shared/types";

/** Where the hero stands on each map. */
const SPOTS: Record<MapId, [number, number]> = { meadows: [-1.5, 17.5], outpost: [-0.5, 15], frost: [2.8, 13] };

/** Live 3D backdrop: the selected map with your character in front. */
class Showcase {
  private readonly stage: Stage;
  private world: WorldView | null = null;
  private hero: Character | null = null;
  private map: MapId | null = null;
  private heroKey = "";
  private raf = 0;
  private last = performance.now();
  private time = 0;
  private turn = 0;
  private distance = 5.2;
  private dragX: number | null = null;
  private closeUp = false;

  constructor(host: HTMLElement, private readonly quality: Quality) {
    this.stage = new Stage(host, QUALITY[quality]);
    host.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    this.raf = requestAnimationFrame(this.frame);
  }

  private onDown = (e: PointerEvent) => (this.dragX = e.clientX);
  private onUp = () => (this.dragX = null);
  private onMove = (e: PointerEvent) => {
    if (this.dragX === null) return;
    this.turn += (e.clientX - this.dragX) * 0.012;
    this.dragX = e.clientX;
  };

  setCloseUp(closeUp: boolean) {
    this.closeUp = closeUp;
  }

  setMap(map: MapId) {
    if (map === this.map) return;
    this.map = map;
    this.world?.dispose();
    this.world = buildWorld(this.stage.scene, getMap(map), QUALITY[this.quality]);
    this.world.setPickups(255);
  }

  setHero(app: Appearance | null) {
    const key = app ? Object.values(app).join() : "";
    if (key === this.heroKey) return;
    this.heroKey = key;
    this.hero?.dispose();
    this.hero = app ? new Character(app, { team: null, outline: QUALITY[this.quality].outlines }) : null;
    if (this.hero) this.stage.scene.add(this.hero.group);
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    const [x, z] = SPOTS[this.map ?? "meadows"];
    this.distance += ((this.closeUp ? 3.9 : 5.6) - this.distance) * Math.min(1, dt * 4);
    const orbit = Math.sin(this.time * 0.13) * 0.22;
    const camera = this.stage.camera;
    camera.fov = 45;
    camera.position.set(x + Math.sin(orbit) * this.distance, this.closeUp ? 1.7 : 2.25, z + Math.cos(orbit) * this.distance);
    camera.lookAt(x, this.closeUp ? 1.05 : 1.25, z);
    // Shift the picture so the hero stands clear of the menu panel.
    const { width, height } = this.stage;
    if (width > 1024) camera.setViewOffset(width, height, -Math.min(width * 0.23, 330), 0, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    if (this.hero) {
      this.hero.group.position.set(x, 0, z);
      // Characters face -Z, so half a turn looks at the camera.
      this.hero.group.rotation.y = Math.PI + 0.25 + this.turn;
      this.hero.update(dt, { speed: 0, ground: true, pitch: 0, alive: true, protected: false, boosted: false, weapon: 1 });
    }
    this.world?.update(dt, this.time);
    this.stage.render();
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    this.hero?.dispose();
    this.world?.dispose();
    this.stage.dispose();
  }
}

export default function MenuScene({
  map, appearance, quality, closeUp,
}: {
  map: MapId;
  appearance: Appearance | null;
  quality: Quality;
  closeUp: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [showcase, setShowcase] = useState<Showcase | null>(null);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    let scene: Showcase | null = null;
    const timer = setTimeout(() => {
      try {
        scene = new Showcase(host.current!, quality);
        setShowcase(scene);
      } catch (error) {
        console.error(error);
        setUnsupported(true);
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      scene?.dispose();
      setShowcase(null);
    };
  }, [quality]);

  useEffect(() => {
    if (!showcase) return;
    showcase.setMap(map);
    showcase.setHero(appearance);
    showcase.setCloseUp(closeUp);
  }, [showcase, map, appearance, closeUp]);

  return (
    <div ref={host} className="absolute inset-0 cursor-grab bg-gradient-to-b from-[#2b76e5] to-[#c4eaff]">
      {unsupported && (
        <p className="absolute right-6 bottom-6 max-w-xs rounded-xl bg-ink p-4 text-sm font-bold">
          This game needs WebGL. Turn on hardware acceleration in your browser settings, then reload.
        </p>
      )}
    </div>
  );
}
