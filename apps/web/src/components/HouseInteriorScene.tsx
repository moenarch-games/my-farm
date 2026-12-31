import { Html, OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import {
  Eye,
  EyeOff,
  Grid2x2,
  Grid2x2X,
  House,
  RotateCcw,
  RotateCcwSquare,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type MutableRefObject } from "react";
import * as THREE from "three";
import {
  decorationPlacementStatus,
  type DecorationDefinition,
  type HouseInteriorRoom,
  type RoomTile,
} from "@my-farm/game-model/houseInterior";
import { buildStructureMenuModel, type StructureMenuItem } from "@my-farm/game-model/structureMenu";
import { ovenProductionStatus, productionStatusLabel } from "@my-farm/game-model/structureStatus";
import { recipeName } from "@my-farm/game-model/selectors";
import { residentVisualPresentation } from "@my-farm/game-model/residentTasks";
import type { CatalogDocument, FarmCommand, FarmView } from "@my-farm/contracts";
import {
  Door,
  HOUSE_CAMERAS,
  HouseLight,
  HouseOverview,
  KitchenPeople,
  OvenWorkstation,
  PlacedDecoration,
  RoomShell,
  ROOM_TILE,
  type HouseCameraFrame,
} from "@my-farm/game-scene";
import { farmIcon } from "@my-farm/game-scene/icons";
import { FarmPicture } from "./ResourceIcon";

export type HouseRoomId = "living_room" | "kitchen" | "bedroom";
export type HouseInteriorMode = "overview" | "room";

type HouseRoomStyle = {
  id: HouseRoomId;
  label: string;
};

type Props = {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  mode: HouseInteriorMode;
  selectedRoom: HouseRoomId;
  gridEnabled: boolean;
  selectedDecorationId: string | null;
  selectedPlacementId: string | null;
  onSelectRoom: (room: HouseRoomId) => void;
  onExitRoomToOverview: () => void;
  onSetGridEnabled: (enabled: boolean) => void;
  onSelectDecoration: (decorationId: string) => void;
  onSelectPlacement: (roomId: string, placementId: string) => void;
  onPlaceDecoration: (roomId: string, decorationId: string, tile: RoomTile) => void;
  onMoveDecoration: (roomId: string, placementId: string, tile: RoomTile) => void;
  onRemoveDecoration: (roomId: string, placementId: string) => void;
  onRenameResident: (residentId: string, displayName: string) => Promise<CommandResult>;
  onRunCommand: (command: FarmCommand) => Promise<CommandResult>;
  onBackToFarm: () => void;
};

type CommandResult = { accepted: boolean; error: string | null };

const decorationEditingUnlockLevel = 5;
const tileSize = ROOM_TILE;
export const houseRooms: HouseRoomStyle[] = [
  {
    id: "living_room",
    label: "Living Room",
  },
  {
    id: "kitchen",
    label: "Kitchen",
  },
  {
    id: "bedroom",
    label: "Bedroom",
  },
];

type HouseCameraApi = {
  rotateLeft: () => void;
  rotateRight: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  reset: () => void;
};

type OrbitControlsRef = ComponentRef<typeof OrbitControls>;

export function HouseInteriorScene({
  catalog,
  view,
  nowMs,
  mode,
  selectedRoom,
  gridEnabled,
  selectedDecorationId,
  selectedPlacementId,
  onSelectRoom,
  onExitRoomToOverview,
  onSetGridEnabled,
  onSelectDecoration,
  onSelectPlacement,
  onPlaceDecoration,
  onMoveDecoration,
  onRemoveDecoration,
  onRenameResident,
  onRunCommand,
  onBackToFarm,
}: Props) {
  const [hoverTile, setHoverTile] = useState<RoomTile | null>(null);
  const [upperFloorVisible, setUpperFloorVisible] = useState(true);
  const cameraApiRef = useRef<HouseCameraApi | null>(null);
  const roomStyle = houseRooms.find((entry) => entry.id === selectedRoom) ?? houseRooms[0];
  const room =
    view.house_interior.rooms.find((entry) => entry.id === roomStyle.id) ??
    view.house_interior.rooms[0];
  const canEditDecorations = gridEnabled && view.level >= decorationEditingUnlockLevel;
  const selectedDecoration = selectedDecorationId
    ? catalog.decorations.find((entry) => entry.id === selectedDecorationId) ?? null
    : null;
  const selectedPlacement =
    selectedPlacementId !== null
      ? room.decoration_placements.find((entry) => entry.id === selectedPlacementId) ?? null
      : null;
  const selectedPlacementDecoration = selectedPlacement
    ? catalog.decorations.find((entry) => entry.id === selectedPlacement.decoration_id) ?? null
    : null;
  const activeDecoration = selectedDecoration ?? selectedPlacementDecoration;
  const preview =
    mode === "room" && canEditDecorations && activeDecoration && hoverTile
      ? {
          tile: hoverTile,
          decoration: activeDecoration,
          status: decorationPlacementStatus(catalog, room, activeDecoration.id, hoverTile, {
            ignorePlacementId: selectedPlacement?.id,
          }),
        }
      : null;
  const houseTitle = mode === "overview" ? "House Overview" : roomStyle.label;
  const cameraFrame = useMemo<HouseCameraFrame>(
    () =>
      mode === "overview"
        ? HOUSE_CAMERAS.overview
        : { ...HOUSE_CAMERAS.room, key: `room:${selectedRoom}` },
    [mode, selectedRoom],
  );
  const setCameraApi = useCallback((api: HouseCameraApi | null) => {
    cameraApiRef.current = api;
  }, []);
  const handlePlacementActivate = useCallback(
    (placement: HouseInteriorRoom["decoration_placements"][number]) => {
      if (selectedPlacementId && selectedPlacementId !== placement.id) {
        onMoveDecoration(room.id, selectedPlacementId, placement.tile);
        return;
      }
      onSelectPlacement(room.id, placement.id);
    },
    [onMoveDecoration, onSelectPlacement, room.id, selectedPlacementId],
  );

  return (
    <section className="house-interior" aria-label="House Interior">
      <Canvas
        className="house-interior__canvas"
        gl={{ preserveDrawingBuffer: true }}
        orthographic
        camera={{ position: cameraFrame.position, zoom: cameraFrame.zoom, near: 0.1, far: 100 }}
        shadows
        flat
        dpr={[1, 2]}
      >
        <HouseLight />
        <HouseCameraController frame={cameraFrame} onReady={setCameraApi} />
        {mode === "overview" ? (
          <HouseOverviewSet
            view={view}
            upperFloorVisible={upperFloorVisible}
            onSelectRoom={onSelectRoom}
            onBackToFarm={onBackToFarm}
          />
        ) : (
          <RoomSet
            catalog={catalog}
            view={view}
            nowMs={nowMs}
            room={room}
            roomStyle={roomStyle}
            preview={preview}
            gridEnabled={gridEnabled}
            selectedDecoration={activeDecoration}
            selectedPlacementId={selectedPlacement?.id ?? null}
            canEditDecorations={canEditDecorations}
            onHoverTile={setHoverTile}
            onSelectPlacement={handlePlacementActivate}
            onPlaceDecoration={onPlaceDecoration}
            onMoveDecoration={onMoveDecoration}
            onExitRoomToOverview={onExitRoomToOverview}
          />
        )}
      </Canvas>
      <HouseCameraToolbar cameraApiRef={cameraApiRef} />
      <div className="house-interior__hud">
        <div className="house-interior__title">
          <span>Farmhouse</span>
          <h1>{houseTitle}</h1>
        </div>
        <div className="house-interior__actions">
          <button
            className="house-interior__grid-toggle"
            type="button"
            aria-pressed={gridEnabled}
            onClick={() => onSetGridEnabled(!gridEnabled)}
          >
            {gridEnabled ? <Grid2x2 aria-hidden="true" focusable="false" /> : <Grid2x2X aria-hidden="true" focusable="false" />}
            <span>Grid {gridEnabled ? "On" : "Off"}</span>
          </button>
          {mode === "overview" ? (
            <button
              className="house-interior__floor-toggle"
              type="button"
              aria-pressed={upperFloorVisible}
              onClick={() => setUpperFloorVisible((visible) => !visible)}
            >
              {upperFloorVisible ? <EyeOff aria-hidden="true" focusable="false" /> : <Eye aria-hidden="true" focusable="false" />}
              <span>{upperFloorVisible ? "Hide upper floor" : "Show upper floor"}</span>
            </button>
          ) : null}
          <button className="house-interior__back" type="button" onClick={onBackToFarm}>
            <House aria-hidden="true" focusable="false" />
            <span>Back to Farm</span>
          </button>
        </div>
      </div>
      {mode === "room" && room.id === "bedroom" ? (
        <FamilyTreePanel view={view} onRenameResident={onRenameResident} />
      ) : null}
      {mode === "room" && room.id === "kitchen" ? (
        <OvenWorkstationPanel
          catalog={catalog}
          view={view}
          nowMs={nowMs}
          onRunCommand={onRunCommand}
        />
      ) : null}
      {mode === "room" ? (
        <DecorationCatalogTray
          catalog={catalog}
          preview={preview}
          gridEnabled={gridEnabled}
          selectedDecorationId={selectedDecorationId}
          selectedPlacement={selectedPlacement}
          selectedPlacementDecoration={selectedPlacementDecoration}
          canEditDecorations={canEditDecorations}
          room={room}
          activeDecoration={activeDecoration}
          selectedPlacementId={selectedPlacement?.id ?? null}
          onPlaceDecoration={onPlaceDecoration}
          onMoveDecoration={onMoveDecoration}
          onSelectDecoration={onSelectDecoration}
          onRemoveDecoration={() => {
            if (selectedPlacement) {
              onRemoveDecoration(room.id, selectedPlacement.id);
            }
          }}
        />
      ) : null}
    </section>
  );
}

function HouseCameraController({
  frame,
  onReady,
}: {
  frame: HouseCameraFrame;
  onReady: (api: HouseCameraApi | null) => void;
}) {
  const { camera, invalidate } = useThree();
  const controlsRef = useRef<OrbitControlsRef | null>(null);

  const reset = useCallback(() => {
    applyHouseCameraFrame(camera, controlsRef.current, frame);
    invalidate();
  }, [camera, frame, invalidate]);

  const rotate = useCallback(
    (radians: number) => {
      if (!(camera instanceof THREE.OrthographicCamera)) {
        return;
      }
      const target = controlsRef.current?.target ?? new THREE.Vector3(...frame.target);
      const offset = camera.position.clone().sub(target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), radians);
      camera.position.copy(target).add(offset);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      controlsRef.current?.update();
      invalidate();
    },
    [camera, frame.target, invalidate],
  );

  const zoom = useCallback(
    (factor: number) => {
      if (!(camera instanceof THREE.OrthographicCamera)) {
        return;
      }
      camera.zoom = clamp(camera.zoom * factor, frame.minZoom, frame.maxZoom);
      camera.updateProjectionMatrix();
      controlsRef.current?.update();
      invalidate();
    },
    [camera, frame.maxZoom, frame.minZoom, invalidate],
  );

  useEffect(() => {
    reset();
  }, [frame.key, reset]);

  useEffect(() => {
    const api: HouseCameraApi = {
      rotateLeft: () => rotate(Math.PI / 8),
      rotateRight: () => rotate(-Math.PI / 8),
      zoomIn: () => zoom(1.16),
      zoomOut: () => zoom(1 / 1.16),
      reset,
    };
    onReady(api);
    return () => onReady(null);
  }, [onReady, reset, rotate, zoom]);

  return (
    <OrbitControls
      ref={controlsRef}
      enableRotate
      enablePan={false}
      enableZoom
      minZoom={frame.minZoom}
      maxZoom={frame.maxZoom}
      minPolarAngle={0.58}
      maxPolarAngle={1.08}
      target={frame.target}
      mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }}
      touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }}
    />
  );
}

function applyHouseCameraFrame(
  camera: THREE.Camera,
  controls: OrbitControlsRef | null,
  frame: HouseCameraFrame,
) {
  if (!(camera instanceof THREE.OrthographicCamera)) {
    return;
  }
  camera.position.set(...frame.position);
  camera.zoom = frame.zoom;
  camera.lookAt(...frame.target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  controls?.target.set(...frame.target);
  controls?.update();
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function HouseCameraToolbar({ cameraApiRef }: { cameraApiRef: MutableRefObject<HouseCameraApi | null> }) {
  return (
    <div className="house-camera-controls" aria-label="House camera controls">
      <button type="button" aria-label="Rotate camera left" onClick={() => cameraApiRef.current?.rotateLeft()}>
        <RotateCcw aria-hidden="true" focusable="false" />
      </button>
      <button type="button" aria-label="Rotate camera right" onClick={() => cameraApiRef.current?.rotateRight()}>
        <RotateCw aria-hidden="true" focusable="false" />
      </button>
      <button type="button" aria-label="Zoom camera in" onClick={() => cameraApiRef.current?.zoomIn()}>
        <ZoomIn aria-hidden="true" focusable="false" />
      </button>
      <button type="button" aria-label="Zoom camera out" onClick={() => cameraApiRef.current?.zoomOut()}>
        <ZoomOut aria-hidden="true" focusable="false" />
      </button>
      <button type="button" aria-label="Reset camera" onClick={() => cameraApiRef.current?.reset()}>
        <RotateCcwSquare aria-hidden="true" focusable="false" />
      </button>
    </div>
  );
}

function FamilyTreePanel({
  view,
  onRenameResident,
}: {
  view: FarmView;
  onRenameResident: (residentId: string, displayName: string) => Promise<CommandResult>;
}) {
  return (
    <section className="family-tree-panel" aria-label="Family Tree">
      <div className="family-tree-panel__header">
        <span>Bedroom</span>
        <strong>Family Tree</strong>
      </div>
      <div className="family-tree-panel__residents">
        {view.residents.slice(0, 2).map((resident) => (
          <FamilyTreeResidentEditor
            key={resident.id}
            resident={resident}
            selected={resident.id === view.selected_resident_id}
            onRenameResident={onRenameResident}
          />
        ))}
      </div>
    </section>
  );
}

function FamilyTreeResidentEditor({
  resident,
  selected,
  onRenameResident,
}: {
  resident: FarmView["residents"][number];
  selected: boolean;
  onRenameResident: (residentId: string, displayName: string) => Promise<CommandResult>;
}) {
  const [draftName, setDraftName] = useState(resident.display_name);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    setDraftName(resident.display_name);
    setRenameError(null);
  }, [resident.display_name]);

  const submitRename = async () => {
    const trimmed = draftName.trim();
    if (trimmed === resident.display_name) {
      setDraftName(resident.display_name);
      setRenameError(null);
      return;
    }
    const result = await onRenameResident(resident.id, trimmed);
    if (!result.accepted) {
      setDraftName(resident.display_name);
      setRenameError(result.error ?? "Rename rejected");
      return;
    }
    setRenameError(null);
  };

  return (
    <article className={selected ? "family-tree-resident family-tree-resident--selected" : "family-tree-resident"}>
      <div className="family-tree-resident__topline">
        <strong>{resident.display_name}</strong>
        <span>{selected ? "Selected for work" : "Farm Resident"}</span>
      </div>
      <label className="family-tree-resident__name">
        <span>Display name</span>
        <input
          aria-label={`${resident.display_name} display name`}
          value={draftName}
          onChange={(event) => {
            setDraftName(event.target.value);
            setRenameError(null);
          }}
          onBlur={() => {
            void submitRename();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
            if (event.key === "Escape") {
              setDraftName(resident.display_name);
              setRenameError(null);
              event.currentTarget.blur();
            }
          }}
        />
      </label>
      <button
        type="button"
        className="family-tree-resident__rename"
        disabled={draftName.trim() === resident.display_name}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          void submitRename();
        }}
      >
        Rename
      </button>
      {renameError ? <small className="family-tree-resident__error">{renameError}</small> : null}
    </article>
  );
}

function HouseOverviewSet({
  view,
  upperFloorVisible,
  onSelectRoom,
  onBackToFarm,
}: {
  view: FarmView;
  upperFloorVisible: boolean;
  onSelectRoom: (room: HouseRoomId) => void;
  onBackToFarm: () => void;
}) {
  return (
    <group>
      <HouseOverview view={view} upperFloorVisible={upperFloorVisible} />
      {upperFloorVisible ? (
        <Html position={[0, 1.3, -1.6]} center wrapperClass="farm-scene-marker-wrapper">
          <div className="farm-scene-marker" data-testid="house-overview-second-floor" aria-label="House Overview second floor" />
        </Html>
      ) : null}
      <HouseDoor
        label="Living Room"
        ariaLabel="Enter Living Room"
        testId="house-door-living-room"
        position={[-1.44, 0.08, 1.74]}
        rotation={[0, 0, 0]}
        labelOffset={[-0.2, 1.2, 0.1]}
        labelScreenOffset={[-108, 18]}
        onActivate={() => onSelectRoom("living_room")}
      />
      <HouseDoor
        label="Kitchen"
        ariaLabel="Enter Kitchen"
        testId="house-door-kitchen"
        position={[1.44, 0.08, 1.74]}
        rotation={[0, 0, 0]}
        labelOffset={[0.2, 1.2, 0.1]}
        labelScreenOffset={[98, 18]}
        onActivate={() => onSelectRoom("kitchen")}
      />
      {upperFloorVisible ? (
        <>
          <HouseDoor
            label="Bedroom"
            ariaLabel="Enter Bedroom"
            testId="house-door-bedroom"
            position={[0, 1.1, -0.56]}
            rotation={[0, 0, 0]}
            labelOffset={[0.1, 1.3, 0.1]}
            labelScreenOffset={[0, -58]}
            onActivate={() => onSelectRoom("bedroom")}
          />
          <Html position={[0, 1.9, -1.6]} center wrapperClass="farm-scene-marker-wrapper">
            <div
              className="farm-scene-marker"
              data-testid="house-overview-bedroom-upstairs"
              aria-label="Bedroom upstairs"
            />
          </Html>
        </>
      ) : null}
      <HouseDoor
        label="Front Door"
        ariaLabel="Exit Farmhouse to Farm"
        testId="house-door-front"
        position={[0, 0.02, 2.0]}
        rotation={[0, 0, 0]}
        labelOffset={[0, 0.6, 0.1]}
        labelScreenOffset={[0, 64]}
        onActivate={onBackToFarm}
      />
      <Html position={[0, 1.25, 0]} center wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="house-overview" aria-label="House Overview" />
      </Html>
    </group>
  );
}

function HouseDoor({
  label,
  ariaLabel,
  testId,
  position,
  rotation,
  labelOffset = [0, 1.22, 0.1],
  labelScreenOffset = [0, 0],
  onActivate,
}: {
  label: string;
  ariaLabel: string;
  testId: string;
  position: [number, number, number];
  rotation: [number, number, number];
  labelOffset?: [number, number, number];
  labelScreenOffset?: [number, number];
  onActivate: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <group position={position} rotation={rotation}>
      <Door hovered={hovered} />
      <mesh
        position={[0, 0.52, 0]}
        onPointerEnter={(event) => {
          event.stopPropagation();
          setHovered(true);
        }}
        onPointerLeave={() => setHovered(false)}
        onClick={(event) => {
          event.stopPropagation();
          onActivate();
        }}
      >
        <boxGeometry args={[0.76, 1.08, 0.24]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <Html position={labelOffset} center wrapperClass="house-door-label-wrapper">
        <button
          type="button"
          className="house-door-label"
          aria-label={ariaLabel}
          data-testid={testId}
          style={{ transform: `translate(${labelScreenOffset[0]}px, ${labelScreenOffset[1]}px)` }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onActivate();
          }}
        >
          {label}
        </button>
      </Html>
    </group>
  );
}

function RoomSet({
  catalog,
  view,
  nowMs,
  room,
  roomStyle,
  preview,
  gridEnabled,
  selectedDecoration,
  selectedPlacementId,
  canEditDecorations,
  onHoverTile,
  onSelectPlacement,
  onPlaceDecoration,
  onMoveDecoration,
  onExitRoomToOverview,
}: {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  room: HouseInteriorRoom;
  roomStyle: HouseRoomStyle;
  preview: { tile: RoomTile; decoration: DecorationDefinition; status: ReturnType<typeof decorationPlacementStatus> } | null;
  gridEnabled: boolean;
  selectedDecoration: DecorationDefinition | null;
  selectedPlacementId: string | null;
  canEditDecorations: boolean;
  onHoverTile: (tile: RoomTile | null) => void;
  onSelectPlacement: (placement: HouseInteriorRoom["decoration_placements"][number]) => void;
  onPlaceDecoration: (roomId: string, decorationId: string, tile: RoomTile) => void;
  onMoveDecoration: (roomId: string, placementId: string, tile: RoomTile) => void;
  onExitRoomToOverview: () => void;
}) {
  const floorHeight = room.height * tileSize;
  return (
    <group>
      <RoomShell room={room} gridEnabled={gridEnabled} />
      <HouseDoor
        label="Door"
        ariaLabel={`Exit ${roomStyle.label} to House Overview`}
        testId={`house-door-exit-${room.id}`}
        position={[0, 0, floorHeight / 2 + 0.2]}
        rotation={[0, 0, 0]}
        onActivate={onExitRoomToOverview}
      />
      {room.id === "kitchen" ? (
        <OvenWorkstation catalog={catalog} view={view} nowMs={nowMs} room={room}>
          <Html position={[0, 0.68, 0]} center wrapperClass="farm-scene-marker-wrapper">
            <div
              className="farm-scene-marker"
              data-testid="house-kitchen-oven"
              aria-label={view.owned_farmhouse_upgrades.includes("oven") ? "Kitchen Oven Workstation" : "Locked Kitchen Oven Workstation"}
            />
          </Html>
        </OvenWorkstation>
      ) : null}
      {room.id === "kitchen" ? <KitchenPeople view={view} nowMs={nowMs} room={room} over={(resident) => <KitchenMark view={view} nowMs={nowMs} resident={resident} />} /> : null}
      <RoomFloorTileTargets
        room={room}
        selectedDecoration={selectedDecoration}
        selectedPlacementId={selectedPlacementId}
        canEditDecorations={canEditDecorations}
        gridEnabled={gridEnabled}
        onHoverTile={onHoverTile}
        onPlaceDecoration={onPlaceDecoration}
        onMoveDecoration={onMoveDecoration}
      />
      {room.decoration_placements.map((placement) => {
        const decoration = catalog.decorations.find((entry) => entry.id === placement.decoration_id);
        const placementInteractive = selectedPlacementId === null || placement.id === selectedPlacementId;
        return decoration ? (
          <PlacedDecoration
            key={placement.id}
            room={room}
            decoration={decoration}
            tile={placement.tile}
            opacity={1}
            selected={placement.id === selectedPlacementId}
            onActivate={placementInteractive ? () => onSelectPlacement(placement) : undefined}
          >
            {placementInteractive ? (
              <PlacementMark
                label={`${decoration.name} placement at Room Tile ${placement.tile.x},${placement.tile.y}`}
                selected={placement.id === selectedPlacementId}
                onActivate={() => onSelectPlacement(placement)}
              />
            ) : null}
          </PlacedDecoration>
        ) : null;
      })}
      {preview ? (
        <PlacedDecoration
          room={room}
          decoration={preview.decoration}
          tile={preview.tile}
          opacity={0.62}
          invalid={!preview.status.fits}
          selected={false}
        />
      ) : null}
      <Html position={[0, 1.1, 0]} center wrapperClass="farm-scene-marker-wrapper">
        <div
          className="farm-scene-marker"
          data-testid={`house-room-${room.id}`}
          aria-label={`${roomStyle.label} room`}
        />
      </Html>
    </group>
  );
}

function KitchenMark({ view, nowMs, resident }: { view: FarmView; nowMs: number; resident: FarmView["residents"][number] }) {
  const presentation = residentVisualPresentation(view, resident.id, nowMs);
  return (
    <Html position={[0, 0.52, 0]} center wrapperClass="farm-scene-marker-wrapper">
      <div
        className="farm-scene-marker"
        data-testid={`house-resident-${resident.id}`}
        data-resident-activity={presentation.activity}
        data-resident-prop={presentation.prop}
        data-resident-tool={presentation.heldTool}
        aria-label={`${resident.display_name} at Kitchen Oven`}
      />
    </Html>
  );
}

function PlacementMark({ label, selected, onActivate }: { label: string; selected: boolean; onActivate: () => void }) {
  return (
    <Html position={[0, 0.26, 0]} center wrapperClass="house-placement-marker-wrapper" zIndexRange={[30, 10]}>
      <button
        type="button"
        className={selected ? "house-placement-marker house-placement-marker--selected" : "house-placement-marker"}
        aria-label={label}
        aria-pressed={selected}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onActivate();
        }}
      />
    </Html>
  );
}

function RoomFloorTileTargets({
  room,
  selectedDecoration,
  selectedPlacementId,
  canEditDecorations,
  gridEnabled,
  onHoverTile,
  onPlaceDecoration,
  onMoveDecoration,
}: {
  room: HouseInteriorRoom;
  selectedDecoration: DecorationDefinition | null;
  selectedPlacementId: string | null;
  canEditDecorations: boolean;
  gridEnabled: boolean;
  onHoverTile: (tile: RoomTile | null) => void;
  onPlaceDecoration: (roomId: string, decorationId: string, tile: RoomTile) => void;
  onMoveDecoration: (roomId: string, placementId: string, tile: RoomTile) => void;
}) {
  const tiles = useMemo(
    () =>
      Array.from({ length: room.width * room.height }, (_, index) => ({
        x: index % room.width,
        y: Math.floor(index / room.width),
      })),
    [room.height, room.width],
  );
  const actionEnabled = gridEnabled && canEditDecorations && (Boolean(selectedDecoration) || Boolean(selectedPlacementId));

  if (!gridEnabled) {
    return null;
  }

  return (
    <group>
      {tiles.map((tile) => {
        const x = (tile.x + 0.5 - room.width / 2) * tileSize;
        const z = (tile.y + 0.5 - room.height / 2) * tileSize;
        const activate = () => {
          if (!actionEnabled) {
            return;
          }
          if (selectedPlacementId) {
            onMoveDecoration(room.id, selectedPlacementId, tile);
            return;
          }
          if (selectedDecoration) {
            onPlaceDecoration(room.id, selectedDecoration.id, tile);
          }
        };
        return (
          <group key={`${tile.x},${tile.y}`} position={[x, 0.026, z]}>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              onPointerEnter={(event) => {
                event.stopPropagation();
                onHoverTile(tile);
              }}
              onPointerLeave={() => onHoverTile(null)}
              onClick={(event) => {
                event.stopPropagation();
                activate();
              }}
            >
              <planeGeometry args={[tileSize * 0.92, tileSize * 0.92]} />
              <meshBasicMaterial
                color={actionEnabled ? "#fff7d0" : "#20312b"}
                transparent
                opacity={actionEnabled ? 0.08 : 0.02}
                depthWrite={false}
              />
            </mesh>
            <Html
              position={[0, 0.04, 0]}
              center
              wrapperClass="house-room-tile-marker-wrapper"
              zIndexRange={actionEnabled ? [80, 40] : [10, 0]}
            >
              <button
                type="button"
                className="house-room-tile-marker"
                aria-label={`Room Tile ${tile.x},${tile.y}`}
                disabled={!actionEnabled}
                style={{ pointerEvents: actionEnabled ? "auto" : "none" }}
                onPointerEnter={() => onHoverTile(tile)}
                onFocus={() => onHoverTile(tile)}
                onPointerLeave={() => onHoverTile(null)}
                onBlur={() => onHoverTile(null)}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  activate();
                }}
              />
            </Html>
          </group>
        );
      })}
    </group>
  );
}

function OvenWorkstationPanel({
  catalog,
  view,
  nowMs,
  onRunCommand,
}: {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  onRunCommand: (command: FarmCommand) => Promise<CommandResult>;
}) {
  const model = buildStructureMenuModel(catalog, view, { type: "farmhouse" }, nowMs);
  const owned = view.owned_farmhouse_upgrades.includes("oven");
  const firstJob = view.oven.queue[0] ?? null;
  const firstRecipeName = firstJob ? recipeName(catalog, firstJob.recipe_id) : null;
  const status = ovenProductionStatus(catalog, view, nowMs);
  const statusText =
    firstJob?.status === "pending_start"
      ? `Starting ${firstRecipeName}`
      : productionStatusLabel("Kitchen Oven", catalog, status) ?? (owned ? "Oven queue empty" : "Oven not owned");
  const items = model?.items ?? [];

  return (
    <section className="oven-workstation-panel" aria-label="Kitchen Oven Workstation">
      <div className="oven-workstation-panel__header">
        <span>Kitchen</span>
        <strong>Oven Workstation</strong>
      </div>
      <p data-testid="kitchen-oven-status">{statusText}</p>
      <div className="oven-workstation-panel__items">
        {items.map((item) => (
          <OvenWorkstationButton key={item.id} item={item} onRunCommand={onRunCommand} />
        ))}
      </div>
    </section>
  );
}

function OvenWorkstationButton({
  item,
  onRunCommand,
}: {
  item: StructureMenuItem;
  onRunCommand: (command: FarmCommand) => Promise<CommandResult>;
}) {
  const label = item.reason ? `${item.label} - ${item.reason}` : item.label;
  return (
    <button
      type="button"
      className="oven-workstation-panel__item"
      disabled={item.disabled || !item.command}
      onClick={() => {
        if (item.command) {
          void onRunCommand(item.command);
        }
      }}
    >
      <span>{label}</span>
    </button>
  );
}

function DecorationCatalogTray({
  catalog,
  preview,
  gridEnabled,
  selectedDecorationId,
  selectedPlacement,
  selectedPlacementDecoration,
  canEditDecorations,
  room,
  activeDecoration,
  selectedPlacementId,
  onPlaceDecoration,
  onMoveDecoration,
  onSelectDecoration,
  onRemoveDecoration,
}: {
  catalog: CatalogDocument;
  preview: { tile: RoomTile; status: ReturnType<typeof decorationPlacementStatus> } | null;
  gridEnabled: boolean;
  selectedDecorationId: string | null;
  selectedPlacement: HouseInteriorRoom["decoration_placements"][number] | null;
  selectedPlacementDecoration: DecorationDefinition | null;
  canEditDecorations: boolean;
  room: HouseInteriorRoom;
  activeDecoration: DecorationDefinition | null;
  selectedPlacementId: string | null;
  onPlaceDecoration: (roomId: string, decorationId: string, tile: RoomTile) => void;
  onMoveDecoration: (roomId: string, placementId: string, tile: RoomTile) => void;
  onSelectDecoration: (decorationId: string) => void;
  onRemoveDecoration: () => void;
}) {
  const statusText = placementStatusText(
    gridEnabled,
    canEditDecorations,
    preview,
    selectedPlacement,
    selectedPlacementDecoration,
  );
  return (
    <section className="decoration-dock" aria-label="Decoration catalog">
      <div className="decoration-dock__status" data-testid="decoration-placement-status">
        {statusText}
        {selectedPlacement && selectedPlacementDecoration ? (
          <button type="button" className="decoration-dock__remove" onClick={onRemoveDecoration}>
            Remove {selectedPlacementDecoration.name}
          </button>
        ) : null}
      </div>
      <RoomTileCoordinateControls
        catalog={catalog}
        room={room}
        activeDecoration={activeDecoration}
        selectedPlacementId={selectedPlacementId}
        gridEnabled={gridEnabled}
        canEditDecorations={canEditDecorations}
        onPlaceDecoration={onPlaceDecoration}
        onMoveDecoration={onMoveDecoration}
      />
      <nav className="decoration-tray" aria-label="Decorations">
        {catalog.decorations.map((decoration) => (
          <button
            key={decoration.id}
            type="button"
            className={
              decoration.id === selectedDecorationId
                ? "decoration-card decoration-card--selected"
                : "decoration-card"
            }
            disabled={!gridEnabled || !canEditDecorations}
            aria-pressed={decoration.id === selectedDecorationId}
            onClick={() => onSelectDecoration(decoration.id)}
          >
            <DecorationPicture id={decoration.id} />
            <span>{decoration.name}</span>
            <small>
              {decoration.footprint.width}x{decoration.footprint.height}
            </small>
          </button>
        ))}
      </nav>
    </section>
  );
}

function DecorationPicture({ id }: { id: string }) {
  const icon = farmIcon(`home-${id}`);
  return icon ? <FarmPicture icon={icon} className="decoration-card__picture" /> : <span className="decoration-card__picture" />;
}

function RoomTileCoordinateControls({
  catalog,
  room,
  activeDecoration,
  selectedPlacementId,
  gridEnabled,
  canEditDecorations,
  onPlaceDecoration,
  onMoveDecoration,
}: {
  catalog: CatalogDocument;
  room: HouseInteriorRoom;
  activeDecoration: DecorationDefinition | null;
  selectedPlacementId: string | null;
  gridEnabled: boolean;
  canEditDecorations: boolean;
  onPlaceDecoration: (roomId: string, decorationId: string, tile: RoomTile) => void;
  onMoveDecoration: (roomId: string, placementId: string, tile: RoomTile) => void;
}) {
  const [tile, setTile] = useState<RoomTile>({ x: 0, y: 0 });
  const actionEnabled = gridEnabled && canEditDecorations && Boolean(activeDecoration);
  const status = activeDecoration
    ? decorationPlacementStatus(catalog, room, activeDecoration.id, tile, {
        ignorePlacementId: selectedPlacementId,
      })
    : null;
  const disabled = !actionEnabled || !status?.fits;

  useEffect(() => {
    setTile((current) => ({
      x: clamp(current.x, 0, Math.max(0, room.width - 1)),
      y: clamp(current.y, 0, Math.max(0, room.height - 1)),
    }));
  }, [room.height, room.width]);

  const runAction = () => {
    if (disabled || !activeDecoration) {
      return;
    }
    if (selectedPlacementId) {
      onMoveDecoration(room.id, selectedPlacementId, tile);
      return;
    }
    onPlaceDecoration(room.id, activeDecoration.id, tile);
  };

  return (
    <div className="room-tile-coordinate-controls" aria-label="Room Tile coordinates">
      <label>
        <span>X</span>
        <input
          aria-label="Room Tile X"
          type="number"
          min={0}
          max={Math.max(0, room.width - 1)}
          value={tile.x}
          disabled={!gridEnabled || !canEditDecorations}
          onChange={(event) => {
            const next = Number.parseInt(event.currentTarget.value, 10);
            setTile((current) => ({
              ...current,
              x: Number.isFinite(next) ? clamp(next, 0, Math.max(0, room.width - 1)) : current.x,
            }));
          }}
        />
      </label>
      <label>
        <span>Y</span>
        <input
          aria-label="Room Tile Y"
          type="number"
          min={0}
          max={Math.max(0, room.height - 1)}
          value={tile.y}
          disabled={!gridEnabled || !canEditDecorations}
          onChange={(event) => {
            const next = Number.parseInt(event.currentTarget.value, 10);
            setTile((current) => ({
              ...current,
              y: Number.isFinite(next) ? clamp(next, 0, Math.max(0, room.height - 1)) : current.y,
            }));
          }}
        />
      </label>
      <button type="button" disabled={disabled} onClick={runAction}>
        {selectedPlacementId ? "Move" : "Place"}
      </button>
    </div>
  );
}

function placementStatusText(
  gridEnabled: boolean,
  canEditDecorations: boolean,
  preview: { tile: RoomTile; status: ReturnType<typeof decorationPlacementStatus> } | null,
  selectedPlacement: HouseInteriorRoom["decoration_placements"][number] | null,
  selectedPlacementDecoration: DecorationDefinition | null,
) {
  if (!gridEnabled) {
    return "Grid off; turn on grid to edit Decorations.";
  }
  if (!canEditDecorations) {
    return "Decoration placement unlocks at Farm level 5";
  }
  if (!preview) {
    if (selectedPlacement && selectedPlacementDecoration) {
      return `Selected ${selectedPlacementDecoration.name} at Room Tile ${selectedPlacement.tile.x},${selectedPlacement.tile.y}. Choose a Room Tile to move it.`;
    }
    return "Choose a Decoration, then choose a Room Tile";
  }
  if (preview.status.fits) {
    return `Fits on Room Tile ${preview.tile.x},${preview.tile.y}`;
  }
  return preview.status.reason === "overlap"
    ? `Blocked: overlaps at Room Tile ${preview.tile.x},${preview.tile.y}`
    : `Blocked: out of bounds at Room Tile ${preview.tile.x},${preview.tile.y}`;
}
