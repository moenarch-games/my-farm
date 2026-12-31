import { Image, View, type ImageSourcePropType } from "react-native";
import { farmIcon, ICON_COLUMNS, ICON_ROWS, iconCell, type FarmIcon } from "@my-farm/game-scene/icons";
import { bundled, ICON_SHEET } from "../farmPlatform";

/** One picture of the Farm's icon sheet: a good, a building, a coin. */
export function FarmPicture({ icon, size = 24 }: { icon: FarmIcon; size?: number }) {
  const [column, row] = iconCell(icon);
  return (
    <View style={{ width: size, height: size, overflow: "hidden" }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Image
        source={bundled(ICON_SHEET) as ImageSourcePropType}
        resizeMode="stretch"
        fadeDuration={0}
        style={{ position: "absolute", left: -column * size, top: -row * size, width: ICON_COLUMNS * size, height: ICON_ROWS * size }}
      />
    </View>
  );
}

/** The picture of a good, if there is one. */
export function ItemPicture({ itemId, size }: { itemId: string; size?: number }) {
  const icon = farmIcon(`item-${itemId}`);
  return icon ? <FarmPicture icon={icon} size={size} /> : null;
}
