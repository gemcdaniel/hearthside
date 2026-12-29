import type { CharacterAvatarId } from '@hearthside/game-core';
import bearAvatarUrl from '../../../../assets/avatars/bear.webp';
import bunnyAvatarUrl from '../../../../assets/avatars/bunny.webp';
import catAvatarUrl from '../../../../assets/avatars/cat.webp';
import foxAvatarUrl from '../../../../assets/avatars/fox.webp';
import hedgehogAvatarUrl from '../../../../assets/avatars/hedgehog.webp';
import otterAvatarUrl from '../../../../assets/avatars/otter.webp';
import owlAvatarUrl from '../../../../assets/avatars/owl.webp';
import pandaAvatarUrl from '../../../../assets/avatars/panda.webp';
import pupAvatarUrl from '../../../../assets/avatars/pup.webp';
import squirrelAvatarUrl from '../../../../assets/avatars/squirrel.webp';
import hearthsideMarkUrl from '../../../../assets/branding/hearthside-mark.webp';
import backgammonCoverUrl from '../../../../assets/covers/backgammon-cover.webp';
import checkersCoverUrl from '../../../../assets/covers/checkers-cover.webp';
import chessCoverUrl from '../../../../assets/covers/chess-cover.webp';
import clearingsCoverUrl from '../../../../assets/games/clearings-cover.webp';
import connectFourCoverUrl from '../../../../assets/covers/connect-four-cover.webp';
import crazyEightsCoverUrl from '../../../../assets/covers/crazy-eights-cover.webp';
import cribbageCoverUrl from '../../../../assets/covers/cribbage-cover.webp';
import crownsCoverUrl from '../../../../assets/games/crowns-cover.webp';
import dailyBannerUrl from '../../../../assets/games/daily-banner.webp';
import dominoesCoverUrl from '../../../../assets/covers/dominoes-cover.webp';
import euchreCoverUrl from '../../../../assets/covers/euchre-cover.webp';
import farkleCoverUrl from '../../../../assets/covers/farkle-cover.webp';
import freecellCoverUrl from '../../../../assets/covers/freecell-cover.webp';
import ginRummyCoverUrl from '../../../../assets/covers/gin-rummy-cover.webp';
import goFishCoverUrl from '../../../../assets/covers/go-fish-cover.webp';
import heartsCoverUrl from '../../../../assets/covers/hearts-cover.webp';
import lettergridCoverUrl from '../../../../assets/games/lettergrid-cover.webp';
import mancalaCoverUrl from '../../../../assets/covers/mancala-cover.webp';
import nonogramsCoverUrl from '../../../../assets/games/nonograms-cover.webp';
import reversiCoverUrl from '../../../../assets/covers/reversi-cover.webp';
import rummy500CoverUrl from '../../../../assets/covers/rummy-500-cover.webp';
import solitaireCoverUrl from '../../../../assets/covers/solitaire-cover.webp';
import spadesCoverUrl from '../../../../assets/covers/spades-cover.webp';
import sudokuCoverUrl from '../../../../assets/games/sudoku-cover.webp';
import wonderTrailCoverUrl from '../../../../assets/covers/wonder-trail-cover.webp';
import wordsearchCoverUrl from '../../../../assets/games/wordsearch-cover.webp';
import wordtilesCoverUrl from '../../../../assets/games/wordtiles-cover.webp';
import yachtCoverUrl from '../../../../assets/covers/yacht-cover.webp';

export const HEARTHSIDE_MARK_URL = hearthsideMarkUrl;
export const DAILY_BANNER_URL = dailyBannerUrl;

export const GAME_COVER_ART_URLS: Readonly<Record<string, string>> = {
  sudoku: sudokuCoverUrl,
  wordtiles: wordtilesCoverUrl,
  wordsearch: wordsearchCoverUrl,
  lettergrid: lettergridCoverUrl,
  nonograms: nonogramsCoverUrl,
  clearings: clearingsCoverUrl,
  crowns: crownsCoverUrl,
  crazyeights: crazyEightsCoverUrl,
  gofish: goFishCoverUrl,
  hearts: heartsCoverUrl,
  euchre: euchreCoverUrl,
  spades: spadesCoverUrl,
  ginrummy: ginRummyCoverUrl,
  cribbage: cribbageCoverUrl,
  rummy500: rummy500CoverUrl,
  solitaire: solitaireCoverUrl,
  connectfour: connectFourCoverUrl,
  checkers: checkersCoverUrl,
  reversi: reversiCoverUrl,
  mancala: mancalaCoverUrl,
  backgammon: backgammonCoverUrl,
  chess: chessCoverUrl,
  wondertrail: wonderTrailCoverUrl,
  yacht: yachtCoverUrl,
  farkle: farkleCoverUrl,
  dominoes: dominoesCoverUrl,
  freecell: freecellCoverUrl,
};

export const CHARACTER_AVATAR_URLS: Readonly<Record<CharacterAvatarId, string>> = {
  bear: bearAvatarUrl,
  bunny: bunnyAvatarUrl,
  cat: catAvatarUrl,
  fox: foxAvatarUrl,
  hedgehog: hedgehogAvatarUrl,
  otter: otterAvatarUrl,
  owl: owlAvatarUrl,
  panda: pandaAvatarUrl,
  pup: pupAvatarUrl,
  squirrel: squirrelAvatarUrl,
};
