import { Component, Suspense, use, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { Euler, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import type { ThreeElements } from "@react-three/fiber";
import { farmMaterial, loadFarmPieces, loadHomePieces, type PieceKit } from "./pieces";

export const useFarmPieces = (): PieceKit => use(loadFarmPieces());
export const useHomePieces = (): PieceKit => use(loadHomePieces());

type PieceProps = Omit<ThreeElements["mesh"], "geometry" | "args"> & { name: string };

/** One outdoor piece, good or tool of the kit. */
export function Piece({ name, ...mesh }: PieceProps) {
  const kit = useFarmPieces();
  return <mesh castShadow receiveShadow material={farmMaterial} {...mesh} geometry={kit.geometry(name)} />;
}

/** One piece of the house. */
export function HomePiece({ name, ...mesh }: PieceProps) {
  const kit = useHomePieces();
  return <mesh castShadow receiveShadow material={farmMaterial} {...mesh} geometry={kit.geometry(name)} />;
}

/** Where a copy of a piece stands: x, z, its turn about Y, its size, and y. */
export type Spot = readonly [x: number, z: number, turn?: number, size?: number, y?: number];

const matrix = new Matrix4();
const place = new Vector3();
const spin = new Quaternion();
const lean = new Euler();
const size = new Vector3();

/** Many copies of one piece that never move, in one draw call. */
export function Copies({ name, spots, home = false, shadow = true }: { name: string; spots: readonly Spot[]; home?: boolean; shadow?: boolean }) {
  const kit = use(home ? loadHomePieces() : loadFarmPieces());
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    spots.forEach(([x, z, turn = 0, scale = 1, y = 0], index) => {
      mesh.current!.setMatrixAt(index, matrix.compose(place.set(x, y, z), spin.setFromEuler(lean.set(0, turn, 0)), size.setScalar(scale)));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [spots]);
  const args = useMemo(() => [kit.geometry(name), farmMaterial, spots.length] as const, [kit, name, spots.length]);
  return <instancedMesh key={spots.length} ref={mesh} args={[...args]} castShadow={shadow} receiveShadow raycast={() => undefined} />;
}

class KitBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.warn("Farm artwork could not be loaded", error);
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Draws `children` once their kit is there. The Farm stays playable without it, on plain shapes. */
export function WithKit({ fallback = null, children }: { fallback?: ReactNode; children: ReactNode }) {
  return (
    <KitBoundary fallback={fallback}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </KitBoundary>
  );
}
