import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { simplifyGraphics, useSimpleGraphics } from "../../app/graphics";

const SLOW_PICTURE = 1 / 22;
const SLOW_PICTURES = 120;

/**
 * The sun, and the pace of its shadows: they are drawn anew in every second picture, and nobody sees
 * one a sixtieth of a second late. A device that stays slow for a while goes on without them.
 */
export function Sunlight({ position, color, intensity, reach, mapSize }: { position: [number, number, number]; color: string; intensity: number; reach: number; mapSize: number }) {
  const gl = useThree((state) => state.gl);
  const simple = useSimpleGraphics();
  const pictures = useRef(0);
  const slow = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);
  useFrame((_, delta) => {
    pictures.current += 1;
    if (pictures.current % 2 === 0) gl.shadowMap.needsUpdate = true;
    // Long gaps are a hidden tab or a model being unpacked, not a slow device.
    if (!simple && delta < 0.5) {
      slow.current = Math.max(0, slow.current + (delta > SLOW_PICTURE ? 1 : -2));
      if (slow.current > SLOW_PICTURES) simplifyGraphics();
    }
  });
  return (
    <directionalLight
      position={position}
      color={color}
      intensity={intensity}
      castShadow={!simple}
      shadow-mapSize={[mapSize, mapSize]}
      shadow-bias={-0.0007}
      shadow-normalBias={0.02}
      shadow-camera-left={-reach}
      shadow-camera-right={reach}
      shadow-camera-top={reach}
      shadow-camera-bottom={-reach}
    />
  );
}
