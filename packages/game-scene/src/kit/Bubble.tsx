import { use, useMemo } from "react";
import { BufferGeometry, CircleGeometry, Float32BufferAttribute, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Texture } from "three";
import { farmPlatform } from "../platform";
import { Billboard } from "./Billboard";
import { ICON_COLUMNS, ICON_ROWS, iconCell, type FarmIcon } from "./farmIcons";

// The pictures of the lists, floating in the Farm: what is ready, and what an animal wants.

let sheet: Promise<Texture> | null = null;
const loadSheet = () => (sheet ??= farmPlatform().picture(farmPlatform().iconSheet).then((texture) => {
  texture.colorSpace = SRGBColorSpace;
  return texture;
}));

let picture: MeshBasicMaterial | null = null;
const cells = new Map<FarmIcon, BufferGeometry>();
function cellGeometry(icon: FarmIcon) {
  let geometry = cells.get(icon);
  if (!geometry) {
    const [column, row] = iconCell(icon);
    geometry = new PlaneGeometry(1, 1);
    const [u0, u1] = [column / ICON_COLUMNS, (column + 1) / ICON_COLUMNS];
    const [v0, v1] = [1 - (row + 1) / ICON_ROWS, 1 - row / ICON_ROWS];
    geometry.setAttribute("uv", new Float32BufferAttribute([u0, v1, u1, v1, u0, v0, u1, v0], 2));
    cells.set(icon, geometry);
  }
  return geometry;
}
const disc = new CircleGeometry(0.62, 28);
const paper = new MeshBasicMaterial({ color: "#fffdf4", toneMapped: false });
const rims = {
  ready: new MeshBasicMaterial({ color: "#f4b52e", toneMapped: false }),
  wanted: new MeshBasicMaterial({ color: "#7fb6d6", toneMapped: false }),
  full: new MeshBasicMaterial({ color: "#e2523f", toneMapped: false }),
};

export type BubbleTone = keyof typeof rims;

/** A picture in a round bubble that faces the player. */
export function Bubble({ icon, tone, position, size = 0.34 }: { icon: FarmIcon; tone: BubbleTone; position: [number, number, number]; size?: number }) {
  const texture = use(loadSheet());
  const material = useMemo(() => (picture ??= new MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.05, toneMapped: false })), [texture]);
  return (
    <Billboard position={position} scale={size}>
      <mesh geometry={disc} material={rims[tone]} scale={1.16} position={[0, 0, -0.02]} renderOrder={3} />
      <mesh geometry={disc} material={paper} position={[0, 0, -0.01]} renderOrder={4} />
      <mesh geometry={cellGeometry(icon)} material={material} scale={0.98} renderOrder={5} />
    </Billboard>
  );
}
