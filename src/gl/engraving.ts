import { CanvasTexture, LinearMipmapLinearFilter } from 'three';

/** Small lettering as a mask: white where the metal or the laser mark is. */
export function engraving(lines: readonly string[], width: number, height: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  if (pen) {
    const step = height / lines.length;
    pen.fillStyle = '#fff';
    pen.textBaseline = 'middle';
    pen.font = `600 ${Math.round(step * 0.72)}px Arial, sans-serif`;
    lines.forEach((line, i) => pen.fillText(line, step * 0.1, step * (i + 0.54), width * 0.98));
  }
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return texture;
}
