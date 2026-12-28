export {
  CONNECTFOUR_METADATA,
  CONNECTFOUR_SCHEMA_VERSION,
  CONNECTFOUR_STATS_SCHEMA_VERSION,
  connectFourPlugin,
  formatConnectFourSlotLabel,
  normalizeConnectFourStats,
  parseConnectFourLaunchMode,
  recomputeConnectFourStatsFromRecords,
  type ConnectFourStats,
} from './metadata';
export { ConnectFourGame, type ConnectFourGameProps } from './ui/ConnectFourGame';
export type {
  ConnectFourAction,
  ConnectFourBoardSize,
  ConnectFourCell,
  ConnectFourGameState,
  ConnectFourLaunchMode,
  ConnectFourOptions,
  ConnectFourPhase,
  ConnectFourSaveState,
  ConnectFourSeat,
  ConnectFourSeatSnapshot,
} from './types';
