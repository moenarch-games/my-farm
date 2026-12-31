import { AnimationMixer, LoopOnce, LoopRepeat, type AnimationAction, type AnimationClip, type Mesh, type Object3D, type SkinnedMesh } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { farmPlatform } from "../platform";
import { farmMaterial, kitFile, kitJson } from "./pieces";

// The Farm's animals: toys of asset-tooling's `toy-farm` kit, one file each with its clips.

export type AnimalName = "cow" | "calf" | "hen" | "chick" | "dog" | "cat";

type Catalogue = { clips: { name: string; seconds: number; loop: boolean; travel?: { metresPerSecond: number } }[] };
type Model = { scene: Object3D; clips: Map<string, AnimationClip>; facts: Map<string, { seconds: number; loop: boolean; speed: number }> };

const models = new Map<AnimalName, Promise<Model>>();
export function loadAnimal(name: AnimalName): Promise<Model> {
  let model = models.get(name);
  if (!model) {
    const file = `toy-farm.animal.${name}`;
    model = Promise.all([
      farmPlatform().model(kitFile("toy-farm", `${file}.glb`)),
      kitJson<Catalogue>("toy-farm", `${file}.animation-catalogue.json`),
    ]).then(([{ scene, animations }, catalogue]) => ({
      scene,
      clips: new Map(animations.map((clip) => [clip.name, clip])),
      facts: new Map(catalogue.clips.map((clip) => [clip.name, { seconds: clip.seconds, loop: clip.loop, speed: clip.travel?.metresPerSecond ?? 0 }])),
    }));
    models.set(name, model);
  }
  return model;
}

/** What an animal does next: a clip, how often, and whether it goes somewhere first. */
export type Intent = { clips: readonly string[]; times?: number; to?: readonly [number, number]; face?: readonly [number, number]; hurry?: boolean };

export type AnimalMind = (animal: Animal) => Intent;

const FADE = 0.3;
const TURN_PER_SECOND = 2.6;

/** One animal: it goes where its mind sends it, with its feet on the ground, and then does something there. */
export class Animal {
  readonly figure: Object3D;
  x = 0;
  z = 0;
  yaw = 0;
  /** What it does now, for whoever asks. */
  doing = "Idle";
  private readonly mixer: AnimationMixer;
  private action: AnimationAction | null = null;
  private intent: Intent = { clips: ["Idle"] };
  private queue: string[] = [];
  private left = 0;
  private going = false;
  private pace = 0;

  constructor(private readonly model: Model, readonly name: AnimalName, look: string, readonly size: number, private readonly chance: () => number) {
    this.figure = cloneSkinned(model.scene);
    this.figure.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      mesh.visible = mesh.name === `${name}.${look}` || mesh.name === `${name}${look}`;
      mesh.material = farmMaterial;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      (mesh as SkinnedMesh).frustumCulled = false;
    });
    this.figure.scale.setScalar(size);
    this.mixer = new AnimationMixer(this.figure);
  }

  place(x: number, z: number, yaw: number) {
    [this.x, this.z, this.yaw] = [x, z, yaw];
  }

  /** Forget what it was about to do: its state has changed. */
  reconsider() {
    this.queue = [];
    if (this.doing !== "Rest" && this.doing !== "Sleep") this.left = Math.min(this.left, 0.3);
  }

  random(from = 0, to = 1) {
    return from + (to - from) * this.chance();
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.chance() * list.length) % list.length]!;
  }

  update(seconds: number, mind: AnimalMind, still: boolean) {
    if (still) {
      if (!this.action) this.play("Idle");
      this.mixer.update(0);
      this.stand();
      return;
    }
    if (this.going && this.intent.to) this.go(seconds, this.intent.to);
    else {
      this.pace = 0;
      if (this.intent.face) this.turnTo(this.intent.face, seconds);
      this.left -= seconds;
      if (this.left <= 0) {
        const next = this.queue.shift();
        if (next) this.start(next);
        else this.think(mind);
      }
    }
    this.mixer.update(seconds);
    this.stand();
  }

  private think(mind: AnimalMind) {
    this.intent = mind(this);
    this.queue = Array.from({ length: this.intent.times ?? 1 }, () => this.intent.clips).flat();
    this.going = !!this.intent.to && Math.hypot(this.intent.to[0] - this.x, this.intent.to[1] - this.z) > 0.12 * this.size + 0.05;
    if (!this.going) this.start(this.queue.shift() ?? "Idle");
  }

  private go(seconds: number, [x, z]: readonly [number, number]) {
    const dx = x - this.x;
    const dz = z - this.z;
    const distance = Math.hypot(dx, dz);
    const off = this.turnTo([x, z], seconds);
    const gait = this.intent.hurry ? (this.model.facts.has("Trot") ? "Trot" : "Run") : "Walk";
    const full = this.model.facts.get(gait)!.speed * this.size;
    // It walks round a corner rather than turning on the spot, and slows down where it wants to be.
    const wanted = full * Math.max(0.45, Math.cos(Math.min(Math.abs(off), 1.2))) * Math.min(1, 0.5 + distance / (full * 0.6));
    this.pace += (wanted - this.pace) * Math.min(1, seconds * 6);
    if (this.doing !== gait) this.play(gait);
    this.action!.timeScale = Math.max(0.35, this.pace / full);
    const step = Math.min(distance, this.pace * seconds);
    // Along its nose: feet do not slip sideways.
    this.x += Math.sin(this.yaw) * step;
    this.z += Math.cos(this.yaw) * step;
    if (distance < 0.1 * this.size + 0.04 || (distance < full * 0.5 && Math.abs(off) > 1.5)) {
      this.going = false;
      this.start(this.queue.shift() ?? "Idle");
    }
  }

  private turnTo([x, z]: readonly [number, number], seconds: number) {
    const wanted = Math.atan2(x - this.x, z - this.z);
    const off = Math.atan2(Math.sin(wanted - this.yaw), Math.cos(wanted - this.yaw));
    this.yaw += Math.sign(off) * Math.min(Math.abs(off), TURN_PER_SECOND * seconds);
    return off;
  }

  private start(name: string) {
    const facts = this.model.facts.get(name);
    if (!facts) return void this.play("Idle");
    this.play(name);
    this.action!.timeScale = 1;
    // A clip that ends hands over a little before its last pose.
    this.left = facts.loop ? facts.seconds : facts.seconds - 0.12;
  }

  private play(name: string) {
    const clip = this.model.clips.get(name)!;
    const loop = this.model.facts.get(name)!.loop;
    const action = this.mixer.clipAction(clip);
    if (action !== this.action || !loop) {
      const from = this.action;
      action.reset();
      action.setLoop(loop ? LoopRepeat : LoopOnce, Infinity);
      action.clampWhenFinished = true;
      action.play();
      if (from && from !== action) {
        action.fadeIn(FADE);
        from.fadeOut(FADE);
      } else if (!from && loop) {
        action.time = this.chance() * clip.duration;
      }
      this.action = action;
    }
    this.doing = name;
  }

  private stand() {
    this.figure.position.x = this.x;
    this.figure.position.z = this.z;
    this.figure.rotation.y = this.yaw;
  }

  /** Lets go of everything; an animal that is updated again afterwards goes on from where it stands. */
  dispose() {
    this.action = null;
    this.doing = "";
    this.queue = [];
    this.left = 0;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.figure);
  }
}

/** The same numbers for the same animal every time. */
export function chanceOf(key: string) {
  let state = 2166136261;
  for (let index = 0; index < key.length; index += 1) state = Math.imul(state ^ key.charCodeAt(index), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) + 0x6d2b79f5;
    state ^= state >>> 13;
    return (state >>> 0) / 4294967296;
  };
}
