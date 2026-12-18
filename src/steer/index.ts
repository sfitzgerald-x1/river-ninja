// Steering movement + chase / mouse-look camera — the two pieces a port into the main game needs (see NOTES.md):
//   1. INPUT MAPPING: SteeringController (raw WASD InputState → the motor's camera-relative InputState) and
//      steerCombat (adds its facing hints to the real combat module's directive).
//   2. CAMERA: ChaseCamera ('hybrid' = mouse orbits it, recentres when idle; 'chase' = stage 1).
// SteerSession shows the wiring with the real Sim / player / combat kit (the POC page and the metrics use it).
export { SteeringController, STEER, type SteerHint, type SteerState, type SteerSubject } from './steering';
export { ChaseCamera, CHASE, probeHit, probeRay, thinSolid, type ChaseMode, type ChaseSubject } from './chaseCamera';
export { SteerSession, steerCombat, type SessionOptions } from './session';
