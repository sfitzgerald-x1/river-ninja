import type { Box3, BufferGeometry } from 'three';

export type Surface = {name:string; geo:BufferGeometry; box:Box3};
export function inspect(pieces:Surface[]): {
  names:string[]; triangles:number[]; colors:string[];
  center:number[]; normal:number[]; area:number;
}[];
