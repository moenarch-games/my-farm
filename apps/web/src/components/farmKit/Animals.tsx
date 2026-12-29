import { useFrame } from "@react-three/fiber";
import { use, useEffect, useMemo, useRef } from "react";
import type { Group } from "three";
import { usePrefersReducedMotion } from "../farmScene/usePrefersReducedMotion";
import { Animal, chanceOf, loadAnimal, type AnimalMind, type AnimalName } from "./animals";
import { Bubble, type BubbleTone } from "./icons";
import type { FarmIcon } from "../farmIcons";

/** One animal that lives where it stands, on its own `mind`. `state` is what makes it think again. */
export function LiveAnimal({
  name,
  look,
  size,
  at,
  mind,
  state = "",
  bubble,
  watch,
}: {
  name: AnimalName;
  look: string;
  size: number;
  /** Where it begins: x, z and which way it looks. */
  at: readonly [number, number, number];
  mind: AnimalMind;
  state?: string;
  /** What floats over it. */
  bubble?: { icon: FarmIcon; tone: BubbleTone } | null;
  /** Hears of the animal once it is there, so that others can follow it. */
  watch?: (animal: Animal | null) => void;
}) {
  const model = use(loadAnimal(name));
  const reducedMotion = usePrefersReducedMotion();
  const animal = useMemo(() => {
    const made = new Animal(model, name, look, size, chanceOf(`${name} ${look} ${at.join()}`));
    made.place(...at);
    return made;
    // Where it began matters only once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, name, look, size]);
  const thinking = useRef(mind);
  thinking.current = mind;
  const over = useRef<Group>(null);
  useEffect(() => animal.reconsider(), [animal, state]);
  useEffect(() => {
    watch?.(animal);
    return () => {
      watch?.(null);
      animal.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animal]);
  const height = HEIGHTS[name] * size;
  useFrame(({ clock }, delta) => {
    animal.update(Math.min(delta, 0.1), (who) => thinking.current(who), reducedMotion);
    over.current?.position.set(animal.x, height + 0.32 + (reducedMotion ? 0 : Math.sin(clock.elapsedTime * 2.4 + at[0]) * 0.025), animal.z);
  });
  return (
    <>
      <primitive object={animal.figure} />
      <group ref={over}>{bubble ? <Bubble {...bubble} position={[0, 0, 0]} size={0.3} /> : null}</group>
    </>
  );
}

/** How tall each is in the kit, in metres. */
const HEIGHTS: Record<AnimalName, number> = { cow: 1.45, calf: 1.2, hen: 0.5, chick: 0.125, dog: 0.66, cat: 0.5 };
