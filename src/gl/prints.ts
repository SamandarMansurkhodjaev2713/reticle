import {
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RGFormat,
  SRGBColorSpace,
  Texture,
} from 'three';

export interface Print {
  readonly width: number;
  readonly height: number;
  /** One or two channels of plain numbers take a quarter or half the memory of a colour picture. */
  readonly channels: 1 | 2 | 4;
  readonly mips?: boolean;
}

/** Fetches a picture made by the scripts in art/, unpacks it off the page's thread and stands it y up. */
export async function print(url: string, { width, height, channels, mips }: Print) {
  const file = await fetch(url);
  const bitmap = await createImageBitmap(await file.blob(), {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: 'high',
    imageOrientation: channels === 4 ? 'none' : 'flipY',
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.generateMipmaps = Boolean(mips);
  texture.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter;
  texture.anisotropy = mips ? 8 : 1;
  texture.unpackAlignment = 1;
  texture.colorSpace = channels === 4 ? SRGBColorSpace : NoColorSpace;
  if (channels === 1) texture.format = RedFormat;
  if (channels === 2) texture.format = RGFormat;
  texture.needsUpdate = true;
  // the copy in main memory is of no use once the card has its own
  texture.onUpdate = () => {
    bitmap.close();
    texture.onUpdate = null;
  };
  return texture;
}
