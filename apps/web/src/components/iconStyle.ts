import { ICON_COLUMNS, ICON_ROWS, iconCell, type FarmIcon } from "@my-farm/game-scene/icons";

export const ICON_SHEET = "farm-kits/toy-farm/toy-farm.icons.webp";

/** Shows one picture of the Farm's icon sheet as the background of an element of any size. */
export function iconStyle(icon: FarmIcon) {
  const [column, row] = iconCell(icon);
  return {
    backgroundImage: `url("${import.meta.env.BASE_URL}${ICON_SHEET}")`,
    backgroundSize: `${ICON_COLUMNS * 100}% ${ICON_ROWS * 100}%`,
    backgroundPosition: `${(column / (ICON_COLUMNS - 1)) * 100}% ${(row / (ICON_ROWS - 1)) * 100}%`,
  };
}
