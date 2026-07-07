/** Detector public surface. */
export { SecurityDetector } from './detectors';
export type { DetectorDeps } from './detectors';
export type { DetectorEvent, SecurityFlag } from './types';
export {
  newState,
  ruleRepeatedFailedToolCalls,
  ruleAgentIdentityAnomaly,
  ruleUnusualRetrievalVolume,
  rulePromptSizeSpike,
  ruleHighRiskActionAttempt,
  ALL_RULES,
} from './rules';
export type { DetectorState } from './rules';
