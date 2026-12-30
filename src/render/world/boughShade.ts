/** Ink under the crown, not a second shadow map. Units are relative to the
 * first fork. Sample one continuous wash on either side of a graft: no UV
 * seam, per-limb restart or camera-facing pattern. Leave the dry grain in it. */
export const boughShade=`
  vec3 underCrown(vec3 p, float sky, float dense) {
    // Tilt the pools towards the rising light. Broken edges between the
    // overlapping fans let strips of sky light reach the upper surfaces.
    vec2 w=p.xz+vec2(.34,-.23)*p.y;
    float pool=sin(w.x*1.64+.71*w.y)+.81*cos(2.13*w.y-.53*w.x);
    float openSky=smoothstep(.14,1.55,pool);
    // Blossom and snow come down almost to the shoulder. The maple
    // has taller, more open scaffolding between the bole and the first fan.
    float cover=smoothstep(-.29-.25*dense,2.12-.76*dense,p.y+.19*pool);
    float underside=smoothstep(-.71,.63,-sky);
    float depth=cover*(.42+.21*underside-.36*openSky+dense*(.035+.12*underside));
    return vec3(1.)-depth*vec3(.97,1.,.93);
  }
`;
