import { useFrame, type ThreeElements } from "@react-three/fiber";
import { useRef } from "react";
import { Quaternion, type Group } from "three";

const parent = new Quaternion();

/** A group that always faces the player. */
export function Billboard({ children, ...group }: ThreeElements["group"]) {
  const turned = useRef<Group>(null);
  useFrame(({ camera }) => {
    if (!turned.current?.parent) return;
    turned.current.parent.getWorldQuaternion(parent).invert();
    turned.current.quaternion.copy(parent).multiply(camera.quaternion);
  });
  return (
    <group {...group}>
      <group ref={turned}>{children}</group>
    </group>
  );
}
