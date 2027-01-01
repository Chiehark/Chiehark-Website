export const avatarSize = 160;
export const avatarBytes = avatarSize * avatarSize * 4;
export function crop(width: number, height: number, zoom: number) {
  const side = Math.min(width, height) / zoom;
  return [(width - side) / 2, (height - side) / 2, side, side] as const;
}
