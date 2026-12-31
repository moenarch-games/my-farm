import { useEffect, useState, type ReactNode } from "react";
import type { CatalogDocument, FarmView } from "@my-farm/contracts";
import { FARM_GRID_SIZE, isTileOccupiedForPlacement, type Selection } from "@my-farm/game-model/selectors";
import {
  currentResidentFacing,
  currentResidentScenePose,
  hasActiveResidentWalk,
  isResidentInsideHouse,
  residentTaskStatus,
  residentVisualPresentation,
  residentWork,
} from "@my-farm/game-model/residentTasks";
import { tileToWorld, worldToTile } from "../coordinates";
import { CountryLife } from "./environment";
import { residentAnimal, residentCarries, residentWorkPlace } from "./farmPresentation";
import { FarmResidentFigure, type FarmResidentPresentation } from "./residents";

/** The Farm Residents who are out of doors, and the animals that keep them company. */
export function FarmPeople({
  catalog,
  view,
  nowMs,
  paused = false,
  selection,
  onSelectResident,
  over,
}: {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  paused?: boolean;
  selection: Selection;
  onSelectResident: (residentId: string) => void;
  /** What an app floats over a Resident. */
  over?: (resident: FarmResidentPresentation) => ReactNode;
}) {
  const residentNowMs = useResidentVisualNowMs(view, nowMs, paused);
  const residents = view.residents
    .slice(0, 2)
    .filter((resident) => !isResidentInsideHouse(view, resident.id, residentNowMs))
    .map((resident, index): FarmResidentPresentation => {
      const pose = currentResidentScenePose(view, resident.id, residentNowMs);
      const presentation = residentVisualPresentation(view, resident.id, residentNowMs);
      const work = residentWork(view, resident.id);
      const status = residentTaskStatus(catalog, view, resident.id, residentNowMs);
      const workAt = pose.state === "working" ? residentWorkPlace(view, resident.id) : null;
      const [x, z] = residentStand(index, pose, workAt);
      return {
        id: resident.id,
        displayName: resident.display_name,
        variant: resident.id === "man" ? "man" : "woman",
        position: [x, standsInField(view, x, z) ? 0.13 : 0, z],
        state: pose.state,
        activity: presentation.activity,
        prop: presentation.prop,
        heldTool: presentation.heldTool,
        motion: presentation.motion,
        taskLabel: work?.current_step?.label ?? status.currentTask?.label ?? status.label,
        targetLabel: pose.label,
        selected: selection?.type === "resident" && selection.id === resident.id,
        blocked: pose.state === "blocked",
        animationPaused: paused,
        facing: currentResidentFacing(view, resident.id, residentNowMs),
        workAt,
        carried: residentCarries(view, resident.id),
        animal: residentAnimal(view, resident.id),
      };
    });
  const company = residents.map(({ position: [x, , z], state }) => ({ x, z, resting: state === "idle" }));
  return (
    <group>
      {residents.map((resident) => (
        <FarmResidentFigure key={resident.id} resident={resident} onSelect={() => onSelectResident(resident.id)}>
          {over?.(resident)}
        </FarmResidentFigure>
      ))}
      <CountryLife residents={company} isFree={(x, z) => isLawnFree(view, x, z)} />
    </group>
  );
}

/** The time by which Residents are drawn: anew in every picture while one of them walks. */
function useResidentVisualNowMs(view: FarmView, nowMs: number, paused: boolean) {
  const [visualNowMs, setVisualNowMs] = useState(nowMs);

  useEffect(() => {
    setVisualNowMs(paused ? nowMs : Date.now());
  }, [nowMs, paused, view]);

  useEffect(() => {
    if (paused || !hasActiveResidentWalk(view, Date.now())) {
      return;
    }
    let frame = 0;
    const tick = () => {
      const nextNowMs = Date.now();
      setVisualNowMs(nextNowMs);
      if (hasActiveResidentWalk(view, nextNowMs)) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused, view]);

  return visualNowMs;
}

/** Where a figure stands: on its way on the path, at work a step closer to it, idle a little apart from the other. */
function residentStand(index: number, pose: ReturnType<typeof currentResidentScenePose>, workAt: [number, number] | null): [number, number] {
  const x = tileToWorld(pose.tile.x);
  const z = tileToWorld(pose.tile.y);
  if (pose.state === "walking") {
    return [x, z];
  }
  if (workAt) {
    const distance = Math.hypot(workAt[0] - x, workAt[1] - z);
    // In a Field Plot the Resident works from its edge, so that the plants stay in sight.
    return distance < 0.3 ? [x + 0.12, z + 0.44] : [x + ((workAt[0] - x) / distance) * 0.18, z + ((workAt[1] - z) / distance) * 0.18];
  }
  return index === 0 ? [x - 0.12, z + 0.1] : [x + 0.12, z - 0.1];
}

function standsInField(view: FarmView, x: number, z: number) {
  return view.field_plots.some((plot) => Math.abs(tileToWorld(plot.tile.x) - x) < 0.46 && Math.abs(tileToWorld(plot.tile.y) - z) < 0.46);
}

/** Whether an animal may walk there: on the Farm, and on nothing that is built or planted. */
function isLawnFree(view: FarmView, x: number, z: number) {
  const tile = { x: Math.round(worldToTile(x)), y: Math.round(worldToTile(z)) };
  return tile.x >= 0 && tile.y >= 0 && tile.x < FARM_GRID_SIZE && tile.y < FARM_GRID_SIZE && !isTileOccupiedForPlacement(view, tile, null);
}
