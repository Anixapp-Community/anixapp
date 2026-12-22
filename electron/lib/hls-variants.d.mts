export function parseMasterM3u8Variants(text: string, url: string): {
  variants: { height: number; bandwidth: number; url: string }[];
  hasSeparateAudio: boolean;
};
