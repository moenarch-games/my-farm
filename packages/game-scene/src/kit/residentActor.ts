import { AnimationMixer, Group, LoopOnce, LoopRepeat, Matrix4, Mesh, Vector3, type AnimationAction, type Object3D } from "three";
import type { ResidentHeldTool, ResidentMotionState, ResidentVisualActivity, ResidentVisualProp } from "@my-farm/game-model/residentTasks";
import type { PeopleKit, PersonVariant } from "./people";
import { farmMaterial, type PieceKit } from "./pieces";

/** What a Resident is to be seen doing. All of it follows from the Farm's own state. */
export type ResidentOrder = {
  activity: ResidentVisualActivity;
  prop: ResidentVisualProp;
  heldTool: ResidentHeldTool;
  motion: ResidentMotionState;
  /** What lies in the crate or the basket. */
  carried: string | null;
  /** The animal that is cared for, if any. */
  animal: "cow" | "hen" | null;
};

/** Something held: at a socket of the kit, or on the ground (`at`, in the person's own metres). */
type Hold = {
  item: string;
  /** From which kit: people's props by default, or a piece of the farm. */
  from?: "farm";
  socket?: string;
  at?: [number, number, number];
  size?: number;
  /** Only between these shares of the movement. */
  during?: [number, number];
};
type Scene = { moves: readonly string[]; holds: readonly Hold[] };

const FADE_SECONDS = 0.22;
const LOAD = "chest.load";

const TOOLS: Record<ResidentHeldTool, Hold | null> = {
  none: null,
  hoe: { item: "hoe", socket: "hand_r.staff" },
  sickle: { item: "sickle", socket: "hand_r.weapon" },
  mixing_bowl: { item: "mixing-bowl", socket: LOAD },
  oven_mitt: { item: "tool-oven_mitt", from: "farm", socket: "hand_r.weapon", size: 1.5 },
  feed_bucket: { item: "feed-bucket", socket: "hand_r.hang" },
  collection_pail: { item: "bucket", socket: "hand_r.hang" },
  wrench: { item: "spanner", socket: "hand_r.weapon" },
  tool_bundle: { item: "toolbox", socket: "hand_r.hang" },
};
/** Tools that are carried before the chest, with both arms. */
const IN_BOTH_ARMS: ReadonlySet<ResidentHeldTool> = new Set(["mixing_bowl"]);
const IN_ONE_HAND: ReadonlySet<ResidentHeldTool> = new Set(["feed_bucket", "collection_pail", "tool_bundle"]);

/** What a movement needs besides what the Resident holds anyway. */
const WITH_MOVE: Record<string, readonly Hold[]> = {
  Drink: [{ item: "cup", socket: "hand_r.weapon" }],
  Eat: [{ item: "bread-roll", socket: "hand_r.weapon" }],
  Feed: [{ item: "feed-bowl", socket: "hand_l.bowl" }],
};

const RESTING: Record<PersonVariant, readonly string[]> = {
  woman: ["Idle", "Idle_Look", "Idle_Shift", "Drink", "Idle_Hips", "Wave"],
  man: ["Idle_Hips", "Idle", "Eat", "Idle_Look", "Idle_Shift", "Nod"],
};

/** A crate with what is carried in it. */
function load(carried: string | null, hold: Omit<Hold, "item" | "from">, box = "crate"): Hold[] {
  const crate: Hold = { item: box, from: "farm", size: 1.6, ...hold };
  return carried ? [crate, { ...crate, item: `item-${carried}`, size: 1.45 }] : [crate];
}

function carrying(order: ResidentOrder) {
  return order.prop === "basket" || order.prop === "crate" || order.prop === "oven_tray" || IN_BOTH_ARMS.has(order.heldTool);
}

/** Which movements show an order, in turn, and what is in the Resident's hands meanwhile. */
export function sceneFor(order: ResidentOrder, variant: PersonVariant, moving: boolean): Scene {
  const tool = TOOLS[order.heldTool];
  const inHand = tool ? [tool] : [];
  if (moving) {
    if (order.prop === "basket" || order.prop === "crate") return { moves: ["Jog_Carry"], holds: load(order.carried, { socket: LOAD }) };
    if (order.prop === "oven_tray") return { moves: ["Jog_Carry"], holds: [{ item: "oven-tray", socket: LOAD }] };
    if (carrying(order)) return { moves: ["Jog_Carry"], holds: inHand };
    return { moves: [IN_ONE_HAND.has(order.heldTool) ? "Jog_Bucket" : "Jog"], holds: inHand };
  }
  if (order.motion === "blocked") {
    return { moves: ["Shrug", "Idle_Look", "Shake_Head", "Idle_Hips"], holds: order.prop === "none" ? inHand : [] };
  }
  if (order.motion !== "working") return { moves: RESTING[variant], holds: [] };
  switch (order.activity) {
    case "planting":
      return { moves: ["Hoe", "Plant"], holds: [{ item: "hoe", socket: "hand_r.staff" }, { item: "seed-bag", socket: "pelvis.bag" }] };
    case "harvesting":
      return { moves: ["Harvest"], holds: [...inHand, ...load(order.carried, { at: [-0.55, 0, 0.3] }, "basket")] };
    case "picking_up_items":
      return { moves: ["Lift"], holds: [...load(order.carried, { at: [0, 0, 0.42], during: [0, 0.45] }), ...load(order.carried, { socket: LOAD, during: [0.45, 1] })] };
    case "depositing_inventory":
      return { moves: ["Pick_Low"], holds: load(order.carried, { at: [0, 0, 0.5] }) };
    case "feeding_animal":
      return { moves: ["Feed"], holds: [{ item: "feed-bucket", at: [0.5, 0.27, 0.1] }] };
    case "collecting_animal_product":
      return order.animal === "cow"
        ? { moves: ["Milk"], holds: [{ item: "tool-collection_pail", from: "farm", at: [0, 0, 0.42], size: 1.7 }] }
        : { moves: ["Pick_Low"], holds: load("egg", { at: [0, 0, 0.5] }, "basket") };
    case "starting_oven":
      return { moves: ["Carry", "Use"], holds: [{ item: "mixing-bowl", socket: LOAD }] };
    case "collecting_oven":
      return { moves: ["Use", "Carry"], holds: [{ item: "oven-tray", socket: LOAD }, { item: "item-bread", from: "farm", socket: LOAD, size: 1.4 }] };
    case "collecting_machine":
      return { moves: ["Use", "Repair"], holds: inHand };
    default:
      return { moves: ["Use"], holds: inHand };
  }
}

/** One Resident's figure, its movements and what it holds. */
export class ResidentActor {
  readonly figure: Object3D;
  private readonly mixer: AnimationMixer;
  private action: AnimationAction | null = null;
  private blink: AnimationAction | null = null;
  private move = "";
  private left = 0;
  private turn = 0;
  private sceneKey = "";
  private scene: Scene = { moves: [], holds: [] };
  private held: { node: Group; during?: [number, number] }[] = [];

  constructor(private readonly people: PeopleKit, private readonly pieces: PieceKit, private readonly variant: PersonVariant) {
    this.figure = people.person(variant);
    this.mixer = new AnimationMixer(this.figure);
    this.turn = variant === "woman" ? 0 : 2;
  }

  private optional(name: string) {
    try {
      return this.mixer.clipAction(this.people.move(name));
    } catch {
      return null;
    }
  }

  /** `speed`: how fast the figure moves over the ground, in its own metres a second. `still`: no motion at all. */
  update(seconds: number, order: ResidentOrder, speed: number, still: boolean) {
    const moving = speed > 0.35;
    const key = [moving, order.activity, order.prop, order.heldTool, order.motion, order.carried, order.animal].join();
    if (key !== this.sceneKey) {
      this.sceneKey = key;
      this.scene = sceneFor(order, this.variant, moving);
      if (!this.scene.moves.includes(this.move) || order.motion !== "idle") this.turn = moving || order.motion === "working" ? 0 : this.turn;
      this.next(still);
    } else if (this.left <= 0 && !still) {
      this.turn += 1;
      this.next(false);
    }
    if (!this.blink) {
      this.blink = this.optional("Blink");
      if (this.blink) {
        this.blink.reset().play();
        this.blink.time = this.variant === "woman" ? 0 : this.blink.getClip().duration * 0.4;
      }
    }
    this.left -= seconds;
    if (this.action && moving) {
      this.action.timeScale = Math.min(1.8, Math.max(0.55, speed / this.people.facts(this.move).speed));
      this.left = 1;
    }
    this.mixer.update(still ? 0 : seconds);
    const share = this.action ? this.action.time / this.action.getClip().duration : 0;
    for (const { node, during } of this.held) node.visible = !during || (share >= during[0] && share <= during[1]);
  }

  private next(still: boolean) {
    const { moves, holds } = this.scene;
    const name = moves[this.turn % moves.length]!;
    if (name !== this.move) {
      const action = this.mixer.clipAction(this.people.move(name));
      const { loop, seconds } = this.people.facts(name);
      action.reset();
      action.setLoop(loop ? LoopRepeat : LoopOnce, Infinity);
      action.clampWhenFinished = true;
      action.timeScale = 1;
      if (this.action && !still) {
        action.fadeIn(FADE_SECONDS);
        this.action.fadeOut(FADE_SECONDS);
      } else {
        this.action?.stop();
      }
      action.play();
      this.action = action;
      this.move = name;
      this.left = loop ? seconds * Math.max(1, Math.round(5 / seconds)) : seconds - FADE_SECONDS;
    } else if (this.action) {
      // The same again: a movement that does not loop starts over.
      if (this.action.loop === LoopOnce) this.action.reset().play();
      this.left = this.people.facts(name).seconds - (this.action.loop === LoopOnce ? 0.02 : 0);
    }
    this.hold([...holds, ...(WITH_MOVE[name] ?? [])]);
  }

  private hold(holds: readonly Hold[]) {
    for (const { node } of this.held) node.removeFromParent();
    this.held = holds.map((hold) => {
      const node = new Group();
      const size = hold.size ?? 1;
      if (hold.from === "farm") {
        const mesh = new Mesh(this.pieces.geometry(hold.item), farmMaterial);
        mesh.scale.setScalar(size);
        // Loads of the farm stand on their own ground; the kit's hang about the middle of what is held.
        if (hold.socket === LOAD) mesh.position.y = hold.item.startsWith("item-") ? -0.06 : -0.12;
        node.add(mesh);
      } else {
        const { geometry, matrix, material } = this.people.prop(hold.item);
        const mesh = new Mesh(geometry, material);
        mesh.applyMatrix4(new Matrix4().makeScale(size, size, size).multiply(matrix));
        node.add(mesh);
      }
      for (const mesh of node.children) mesh.castShadow = true;
      if (hold.socket) {
        const { joint, offset } = this.people.socket(hold.socket);
        node.applyMatrix4(offset);
        this.figure.getObjectByName(joint)?.add(node);
      } else {
        node.position.copy(new Vector3(...(hold.at ?? [0, 0, 0])));
        this.figure.add(node);
      }
      return { node, during: hold.during };
    });
  }

  /** Lets go of everything; an actor that is updated again afterwards starts anew. */
  dispose() {
    this.hold([]);
    this.action = null;
    this.blink = null;
    this.move = "";
    this.sceneKey = "";
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.figure);
  }
}
