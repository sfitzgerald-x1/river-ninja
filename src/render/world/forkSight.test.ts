import {expect, it} from 'vitest';
import * as T from 'three';
import {FoliageFade} from './foliageFade';

it('keeps the shaft front-sided and reserves the additional lens veil for the sprays',()=>{
  const fade=new FoliageFade();
  for(const joined of [true,false]) {
    const m=new T.MeshLambertMaterial({side:T.DoubleSide});
    m.defines={INK_CROWN_END:50,...joined ? {INK_FORK_WOOD:1} : {}};
    fade.bindTree(m);
    const shader={vertexShader:'void main() {}',fragmentShader:'void main() {}',uniforms:{}};
    m.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
    expect(shader.vertexShader.includes('vForkHeight=section.z<0. ? 1. : 0.')).toBe(joined);
    expect(shader.fragmentShader.includes('!gl_FrontFacing && vForkHeight==0.')).toBe(joined);
    expect(shader.fragmentShader.includes('lensCut*=smoothstep(0.,.12,vForkHeight)')).toBe(joined);
    expect(shader.fragmentShader).toContain(joined?'treeCoverage(groveRay)':'treeCoverage(-vViewPosition');
    expect(shader.fragmentShader).toContain('if (canopyCoverage<threshold) discard');
  }
});
