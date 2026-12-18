// Steering movement + chase / mouse-look camera — the two pieces a port into the main game needs (see NOTES.md):
//   1. INPUT MAPPING (the stage-2 port): SteerDriver — `map(raw, player)` per fixed step and `wrapCombat(kit.combat)`;
//      the camera stays the game's own (MainFollowCamera mirrors it for the harness).
//   2. Earlier camera experiments: ChaseCamera ('hybrid' = stage 1.5; 'chase' = stage 1), kept for comparison.
// SteerSession shows the wiring with the real Sim / player / combat kit (the POC page and the metrics use it).
export { SteerDriver } from './driver';
export { SteeringController, STEER, moveInCameraFrame, type SteerHint, type SteerState, type SteerSubject } from './steering';
export { MainFollowCamera } from './mainCamera';
export { ChaseCamera, CHASE, probeHit, probeRay, thinSolid, type ChaseMode, type ChaseSubject } from './chaseCamera';
export { SteerSession, type CameraMode, type SessionOptions } from './session';
