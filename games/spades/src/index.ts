export {
  SPADES_METADATA,
  SPADES_SCHEMA_VERSION,
  SPADES_STATS_SCHEMA_VERSION,
  formatSpadesSlotLabel,
  normalizeSpadesStats,
  parseSpadesLaunchMode,
  recomputeSpadesStatsFromRecords,
  spadesPlugin,
  type SpadesStats,
} from './metadata';
export { HandSummaryModal, type HandSummaryModalProps } from './ui/HandSummaryModal';
export { MatchEndModal, type MatchEndModalProps } from './ui/MatchEndModal';
export { SpadesGame, type SpadesGameProps } from './ui/SpadesGame';
export type {
  ActionKind,
  BanterEvent,
  SpadesAction,
  SpadesGameState,
  SpadesLaunchMode,
  SpadesPhase,
  SpadesPublicSeat,
  SpadesRoundSummary,
  SpadesSaveState,
  SpadesSeat,
  SpadesSeatSnapshot,
  SpadesTrick,
  SpadesTrickPlay,
  TeamHandBreakdown,
} from './types';
