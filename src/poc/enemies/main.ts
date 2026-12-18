// POC page: Enemy Ninjas, AI & Stealth — placeholder (3D greybox test range) until its worker lands the real proof of concept.
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import { GreyboxWorld } from '../../core/greybox';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';

const stage = createStage();
const level = makeTestLevel();
new GreyboxWorld().init(level, stage.scene, stage.renderer);
const cam = new ThirdPersonCamera();
cam.snap(level.spawns.player, 0);
pocOverlay('Enemy Ninjas, AI & Stealth', ['Coming soon: this proof of concept is being rebuilt for 3D.']);
const frame = (t: number) => {
  cam.yaw = t * 0.00008;
  cam.follow(level.spawns.player, 1 / 60, null);
  stage.applyCamera(cam);
  stage.renderer.render(stage.scene, stage.camera);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
