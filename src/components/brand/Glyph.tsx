import { Image, type ImageSource } from 'expo-image';
import React from 'react';

export function Glyph({
  source,
  size = 22,
  color,
}: {
  source: ImageSource;
  size?: number;
  color?: string;
}) {
  return (
    <Image
      source={source}
      style={{ width: size, height: size }}
      contentFit="contain"
      tintColor={color}
    />
  );
}

export const glyphs = {
  cog: require('../../../assets/images/glyphs/cog.png'),
  sparkles: require('../../../assets/images/glyphs/sparkles.png'),
  coin: require('../../../assets/images/glyphs/coin.png'),
  pro: require('../../../assets/images/glyphs/pro.png'),
  proSolid: require('../../../assets/images/glyphs/pro-solid.png'),
  eye: require('../../../assets/images/glyphs/eye.png'),
  unlock: require('../../../assets/images/glyphs/unlock.png'),
  lockSolid: require('../../../assets/images/glyphs/lock-solid.png'),
  questionSolid: require('../../../assets/images/glyphs/question-solid.png'),
  messageSolid: require('../../../assets/images/glyphs/message-solid.png'),
  heartSolid: require('../../../assets/images/glyphs/heart-solid.png'),
  milestoneH1: require('../../../assets/images/glyphs/milestone-h1.png'),
  handshake: require('../../../assets/images/glyphs/handshake.png'),
  heartEyes: require('../../../assets/images/glyphs/heart-eyes.png'),
  chart: require('../../../assets/images/glyphs/chart.png'),
  flame: require('../../../assets/images/glyphs/flame.png'),
  crown: require('../../../assets/images/glyphs/crown.png'),
  save: require('../../../assets/images/glyphs/save.png'),
  podcast: require('../../../assets/images/glyphs/podcast.png'),
  search: require('../../../assets/images/glyphs/search.png'),
  send: require('../../../assets/images/glyphs/arrow-circle-right.png'),
  sendSolid: require('../../../assets/images/glyphs/arrow-circle-right-solid.png'),
  userPlusSolid: require('../../../assets/images/glyphs/user-plus-solid.png'),
  trash: require('../../../assets/images/glyphs/trash.png'),
  camera: require('../../../assets/images/glyphs/camera.png'),
  videoCamera: require('../../../assets/images/glyphs/video-camera.png'),
  image: require('../../../assets/images/glyphs/image.png'),
  fileImport: require('../../../assets/images/glyphs/file-import-solid.png'),
  file: require('../../../assets/images/glyphs/file.png'),
  poll: require('../../../assets/images/glyphs/poll.png'),
} as const;
