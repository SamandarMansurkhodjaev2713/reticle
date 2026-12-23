import {
  BoxGeometry,
  type BufferGeometry,
  ConstantAlphaFactor,
  CustomBlending,
  DoubleSide,
  FrontSide,
  type Material,
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
  OneFactor,
  OneMinusConstantAlphaFactor,
  ShaderMaterial,
  type IUniform,
  Vector3,
  ZeroFactor,
} from 'three';
import { HASH, INFRARED, LENS, ROOM } from './glsl';
import type { Shared } from './types';

export const makeShared = (): Shared => ({
  uLens: { value: new Vector3(1, 1, 0) },
  uLamp: { value: new Vector3(0, 0, 1) },
  uTime: { value: 0 },
  uFade: { value: 1 },
  uPixel: { value: 0.01 },
});

/**
 * Levels dissolve through the blend constant, because alpha is taken:
 * it carries the circle of confusion to the depth-of-field pass.
 */
export function dissolve<T extends Material>(material: T, shared: Shared): T {
  material.blending = CustomBlending;
  material.blendSrc = ConstantAlphaFactor;
  material.blendDst = OneMinusConstantAlphaFactor;
  material.blendSrcAlpha = OneFactor;
  material.blendDstAlpha = ZeroFactor;
  material.onBeforeRender = () => {
    material.blendAlpha = shared.uFade.value;
  };
  return material;
}

export interface Surface {
  shared: Shared;
  uniforms?: Record<string, IUniform>;
  vertex: string;
  fragment: string;
  /** Chunks the fragment shader needs on top of the lens and the room. */
  chunks?: string[];
  vertexChunks?: string[];
  bothSides?: boolean;
}

/** A hand-written surface. Its `main` writes linear light and focus; squeezing for the resolve is added here. */
export const surface = (s: Surface): ShaderMaterial =>
  dissolve(
    new ShaderMaterial({
      uniforms: { ...s.shared, ...s.uniforms },
      side: s.bothSides ? DoubleSide : FrontSide,
      vertexShader: `${(s.vertexChunks ?? []).join('\n')}\nvarying vec3 vP; varying vec3 vN; varying float vDepth;\n${s.vertex}`,
      fragmentShader: `${LENS}${ROOM}${INFRARED}${HASH}${(s.chunks ?? []).join('\n')}
uniform float uTime,uPixel,uFade; varying vec3 vP; varying vec3 vN; varying float vDepth;
${s.fragment.replace('void main()', 'void paint()')}
void main(){ paint(); gl_FragColor.rgb=press(gl_FragColor.rgb); }`,
    }),
    s.shared,
  );

export const PLAIN_VERTEX = /* glsl */ `
void main(){
  vec4 p=vec4(position,1.0);
  #ifdef USE_INSTANCING
  p=instanceMatrix*p;
  vN=mat3(instanceMatrix)*normal;
  #else
  vN=normal;
  #endif
  p=modelMatrix*p; vP=p.xyz; vN=normalize(mat3(modelMatrix)*vN);
  vec4 v=viewMatrix*p; vDepth=-v.z; gl_Position=projectionMatrix*v;
}`;

/** Three's own physical material, taught to write focus into alpha. */
export function physical(
  shared: Shared,
  parameters: MeshStandardMaterialParameters,
): MeshStandardMaterial {
  const material = dissolve(new MeshStandardMaterial(parameters), shared);
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uLens'] = shared.uLens;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LENS}`)
      .replace(
        '#include <dithering_fragment>',
        '#include <dithering_fragment>\ngl_FragColor = vec4(press(gl_FragColor.rgb), coc(vViewPosition.z));',
      )
      // With a baked light map the room's diffuse light is already in the bake.
      .replace(
        '#include <lights_fragment_maps>',
        parameters.lightMap
          ? `irradiance += texture2D(lightMap, vLightMapUv).rgb * lightMapIntensity;
radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);`
          : '#include <lights_fragment_maps>',
      );
  };
  return material;
}

/** Printed metal is etched from above, so its walls lean in. The slope is what catches the light. */
export function tapered(
  width: number,
  depth: number,
  height: number,
  lean: number,
): BufferGeometry {
  const box = new BoxGeometry(width, depth, height).toNonIndexed();
  const position = box.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) < 0) continue;
    const [x, y] = [position.getX(i), position.getY(i)];
    position.setXY(i, x - Math.sign(x) * lean, y - Math.sign(y) * lean);
  }
  box.computeVertexNormals();
  return box;
}
