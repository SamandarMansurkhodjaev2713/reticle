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
import { HASH, INFRARED, LENS, ROOM, STUDIO } from './glsl';
import type { Shared } from './types';

export const makeShared = (): Shared => ({
  uLens: { value: new Vector3(1, 1, 0) },
  uLamp: { value: new Vector3(0, 0, 1) },
  uTime: { value: 0 },
  uFade: { value: 1 },
  uPixel: { value: 0.01 },
  uDim: { value: 1 },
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
      fragmentShader: `${LENS}${ROOM}${STUDIO}${INFRARED}${HASH}${(s.chunks ?? []).join('\n')}
uniform float uTime,uPixel,uFade; varying vec3 vP; varying vec3 vN; varying float vDepth;
${s.fragment.replace('void main()', 'void paint()')}
void main(){ paint(); gl_FragColor=sane(vec4(press(gl_FragColor.rgb),gl_FragColor.a)); }`,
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

/** What a material does beyond its flat numbers, written for the point `vSpot`, in level units. */
export interface Finish {
  uniforms?: Record<string, IUniform>;
  head?: string;
  /** May change `diffuseColor`, `roughnessFactor`, `metalnessFactor`, `normal` and `totalEmissiveRadiance`. */
  body?: string;
}

/**
 * Three's own physical material, taught two things. It writes focus into alpha. And it sees the same
 * room as the hand-written surfaces, as a formula: no reflection map to bake before the first frame,
 * and the visitor's lamp moves across gold as it does across silicon.
 */
export function physical(
  shared: Shared,
  parameters: MeshStandardMaterialParameters,
  finish: Finish = {},
): MeshStandardMaterial {
  const material = dissolve(new MeshStandardMaterial(parameters), shared);
  // three shares programs between materials whose hooks look alike, and these differ only in their text
  material.customProgramCacheKey = () => `${finish.head ?? ''}${finish.body ?? ''}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uLens'] = shared.uLens;
    shader.uniforms['uLamp'] = shared.uLamp;
    shader.uniforms['uPixel'] = shared.uPixel;
    shader.uniforms['uDim'] = shared.uDim;
    Object.assign(shader.uniforms, finish.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot,vNormalWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
#ifdef USE_INSTANCING
vSpot=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz; vNormalWorld=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal);
#else
vSpot=(modelMatrix*vec4(transformed,1.0)).xyz; vNormalWorld=normalize(mat3(modelMatrix)*objectNormal);
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vSpot,vNormalWorld; uniform float uPixel;\n${LENS}${ROOM}${STUDIO}${HASH}${finish.head ?? ''}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>\n${finish.body ?? ''}`,
      )
      .replace(
        '#include <dithering_fragment>',
        '#include <dithering_fragment>\ngl_FragColor = sane(vec4(press(gl_FragColor.rgb), coc(vViewPosition.z)));',
      )
      .replace(
        '#include <lights_fragment_maps>',
        /* glsl */ `
vec3 seen=normalize(mix(reflect(-geometryViewDir,geometryNormal),geometryNormal,pow2(material.roughness)));
${
  // With baked light the room's diffuse part is already in the bake, and what the bake left dark
  // is hidden from the lamps, so it must not shine either.
  parameters.lightMap
    ? `vec3 baked=texture2D(lightMap,vLightMapUv).rgb;
float seenBy=smoothstep(0.0,0.42,dot(baked,vec3(0.33)));
irradiance+=baked*lightMapIntensity;
radiance+=studio(inverseTransformDirection(seen,viewMatrix),material.roughness)*mix(0.12,1.0,seenBy);`
    : `radiance+=room(inverseTransformDirection(seen,viewMatrix),material.roughness);
irradiance+=PI*0.8*room(inverseTransformDirection(geometryNormal,viewMatrix),1.0);`
}`,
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
