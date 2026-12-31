// The icon sheet of asset-tooling's `toy-farm` kit: 128 px pictures rendered from the Farm's own
// models. The cells are written out here, so that a list needs no download to know its picture;
// the web's crop-art test holds them against the pinned kit's descriptor.
export const ICON_COLUMNS = 8;
const SHEET = [
  "item-wheat", "item-corn", "item-soybean", "item-carrot", "item-potato", "item-tomato", "item-chicken_feed", "item-cow_feed",
  "item-egg", "item-milk", "item-bread", "item-corn_bread", "item-potato_bread", "item-carrot_cake", "item-tomato_tart", "item-coin",
  "item-star", "tool-hoe", "tool-sickle", "tool-mixing_bowl", "tool-oven_mitt", "tool-feed_bucket", "tool-collection_pail", "tool-wrench",
  "home-bed", "home-table", "home-chair", "home-sofa", "home-rug", "home-plant", "home-cabinet", "home-lamp",
  "home-kitchen_counter", "home-oven", "build-silo", "build-barn", "build-farmhouse", "build-feed_mill", "build-chicken_coop", "build-cow_pasture",
  "build-delivery_board", "build-tool_shed", "build-farm_shop",
] as const;
export type FarmIcon = (typeof SHEET)[number];
export const FARM_ICONS: readonly FarmIcon[] = SHEET;
export const ICON_ROWS = Math.ceil(SHEET.length / ICON_COLUMNS);

const known: ReadonlySet<string> = new Set(SHEET);
/** The picture of that name, if the sheet has one. */
export const farmIcon = (name: string): FarmIcon | null => (known.has(name) ? (name as FarmIcon) : null);

export function iconCell(icon: FarmIcon): [column: number, row: number] {
  const index = SHEET.indexOf(icon);
  return [index % ICON_COLUMNS, Math.floor(index / ICON_COLUMNS)];
}
