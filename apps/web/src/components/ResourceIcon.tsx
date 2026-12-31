import type { ItemKind } from "@my-farm/contracts";
import { farmIcon, type FarmIcon } from "@my-farm/game-scene/icons";
import { iconStyle } from "./iconStyle";

type ResourceIconProps =
  | {
      type: "item";
      itemId: string;
      itemKind?: ItemKind;
    }
  | {
      type: "coins" | "xp" | "level" | "silo" | "barn";
    };

const SYSTEM_ICONS: Record<Exclude<ResourceIconProps["type"], "item">, FarmIcon> = {
  coins: "item-coin",
  xp: "item-star",
  level: "item-star",
  silo: "build-silo",
  barn: "build-barn",
};

/** The picture of a good or of what the Farm counts, rendered from the Farm's own models. */
export function ResourceIcon(props: ResourceIconProps) {
  const icon = props.type === "item" ? farmIcon(`item-${props.itemId}`) : SYSTEM_ICONS[props.type];
  const name = props.type === "item" ? props.itemId.replaceAll("_", "-") : props.type;
  if (!icon) {
    // A good the kit does not know yet: its first letter on the colour of its kind.
    const kind = props.type === "item" ? (props.itemKind ?? "item").replaceAll("_", "-") : "item";
    return <span className={`resource-icon resource-icon--${kind}`} data-glyph={name.charAt(0).toUpperCase()} aria-hidden="true" />;
  }
  return (
    <span className={`resource-icon resource-icon--pictured resource-icon--${name}`} aria-hidden="true">
      <FarmPicture icon={icon} className="resource-icon__art" />
    </span>
  );
}

/** One picture of the Farm's icon sheet, as large as its element. */
export function FarmPicture({ icon, className }: { icon: FarmIcon; className?: string }) {
  return <span className={className ? `farm-picture ${className}` : "farm-picture"} style={iconStyle(icon)} aria-hidden="true" />;
}
