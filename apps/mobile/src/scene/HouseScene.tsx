import { Canvas, useThree } from "@react-three/fiber/native";
import { useLayoutEffect } from "react";
import { View } from "react-native";
import * as THREE from "three";
import type { CatalogDocument, FarmView } from "@my-farm/contracts";
import type { HouseInteriorRoom } from "@my-farm/game-model/houseInterior";
import { HOUSE_CAMERAS, HouseLight, HouseOverview, KitchenPeople, OvenWorkstation, PlacedDecoration, RoomShell, type HouseCameraFrame } from "@my-farm/game-scene";
import { styles } from "../styles";

/** The farmhouse from inside, above the lists that change it: all rooms, or the one that is open. */
export function HouseScene({
  catalog,
  view,
  nowMs,
  room,
  selectedPlacementId,
}: {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  room: HouseInteriorRoom | null;
  selectedPlacementId: string | null;
}) {
  return (
    <View style={styles.houseScene} pointerEvents="none" accessible accessibilityLabel={room ? `${room.name} from inside` : "Farmhouse from inside"}>
      <Canvas orthographic camera={{ position: HOUSE_CAMERAS.overview.position, near: 0.1, far: 100 }} gl={{ antialias: true }} flat shadows>
        <HouseLight />
        <HouseCamera frame={room ? HOUSE_CAMERAS.room : HOUSE_CAMERAS.overview} across={room ? 7.4 : 8.4} />
        {room ? (
          <>
            <RoomShell room={room} />
            {room.id === "kitchen" ? (
              <>
                <OvenWorkstation catalog={catalog} view={view} nowMs={nowMs} room={room} />
                <KitchenPeople view={view} nowMs={nowMs} room={room} />
              </>
            ) : null}
            {room.decoration_placements.map((placement) => {
              const decoration = catalog.decorations.find((entry) => entry.id === placement.decoration_id);
              return decoration ? (
                <PlacedDecoration key={placement.id} room={room} decoration={decoration} tile={placement.tile} opacity={1} selected={placement.id === selectedPlacementId} />
              ) : null;
            })}
          </>
        ) : (
          <HouseOverview view={view} />
        )}
      </Canvas>
    </View>
  );
}

/** The web app's view of the house, as near as the width of the phone allows. `across`: how wide the house is from there. */
function HouseCamera({ frame, across }: { frame: Pick<HouseCameraFrame, "position" | "target">; across: number }) {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.OrthographicCamera)) {
      return;
    }
    camera.position.set(...frame.position);
    camera.zoom = size.width / across;
    camera.lookAt(...frame.target);
    camera.updateProjectionMatrix();
  }, [across, camera, frame, size.width]);
  return null;
}
