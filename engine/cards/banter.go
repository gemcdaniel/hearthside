package cards

// BanterEvent identifies a card-table moment that may trigger a CPU expression and quip.
type BanterEvent string

// Standard card-table banter events (D65).
const (
	EventGameStart       BanterEvent = "game_start"
	EventBigPlay         BanterEvent = "big_play"
	EventGotBlocked      BanterEvent = "got_blocked"
	EventBadDraw         BanterEvent = "bad_draw"
	EventWinTrick        BanterEvent = "win_trick"
	EventWinRound        BanterEvent = "win_round"
	EventLoseRound       BanterEvent = "lose_round"
	EventHumanHesitating BanterEvent = "human_hesitating"
	// Contextual Phase 29 events mapped cleanly to voice-backed canonical events.
	EventCribSkunk    BanterEvent = "crib_skunk"
	EventPegging31    BanterEvent = "pegging_31"
	EventZeroHand     BanterEvent = "zero_hand"
	EventHisHeels     BanterEvent = "his_heels"
	EventBigMeld      BanterEvent = "big_meld"
	EventRummyOut     BanterEvent = "rummy_out"
	EventBuriedPickup BanterEvent = "buried_pickup"
	// Contextual Phase 30 board-game events mapped cleanly to voice-backed canonical events.
	EventFourInARow     BanterEvent = "four_in_a_row"
	EventNearWinBlock   BanterEvent = "near_win_block"
	EventCheckersKing   BanterEvent = "checkers_king"
	EventMultiJump      BanterEvent = "multi_jump"
	EventReversiCorner  BanterEvent = "reversi_corner"
	EventReversiBigFlip BanterEvent = "reversi_big_flip"
	EventForcedPass     BanterEvent = "forced_pass"
	// Contextual Phase 37 Wonder Trail events mapped cleanly to voice-backed canonical events.
	EventTrailDoubleCard      BanterEvent = "trail_double_card"
	EventTrailShortcut        BanterEvent = "trail_shortcut"
	EventTrailSticky          BanterEvent = "trail_sticky"
	EventTrailLandmarkForward BanterEvent = "trail_landmark_forward"
	EventTrailLandmarkBack    BanterEvent = "trail_landmark_back"
	EventTrailCloseFinish     BanterEvent = "trail_close_finish"
	// Contextual Phase 38 dice-game events mapped cleanly to voice-backed canonical events.
	EventYachtFiveOfAKind BanterEvent = "yacht_five_of_a_kind"
	EventYachtUpperBonus  BanterEvent = "yacht_upper_bonus"
	EventYachtScratch     BanterEvent = "yacht_scratch"
	EventFarkleHotDice    BanterEvent = "farkle_hot_dice"
	EventFarkleBigBank    BanterEvent = "farkle_big_bank"
	EventFarkleBust       BanterEvent = "farkle_bust"
	// Contextual Phase 39 Dominoes events mapped cleanly to voice-backed canonical events.
	EventDominoDoublePlay BanterEvent = "domino_double_play"
	EventDominoAllFives   BanterEvent = "domino_all_fives"
	EventDominoDrawForced BanterEvent = "domino_draw_forced"
	EventDominoBlocked    BanterEvent = "domino_blocked"
	EventDominoRoundWin   BanterEvent = "domino_round_win"
	// Contextual Phase 46 extended events with dedicated voice-backed pools.
	EventYachtStraightOrFullHouse BanterEvent = "yacht_straight_or_full_house"
	EventYachtFinalRound          BanterEvent = "yacht_final_round"
	EventFarkleGreedyRoll         BanterEvent = "farkle_greedy_roll"
	EventFarkleFinalRound         BanterEvent = "farkle_final_round"
	EventTrailWin                 BanterEvent = "trail_win"
	EventTrailLose                BanterEvent = "trail_lose"
	EventBoardBigMove             BanterEvent = "board_big_move"
	EventBoardBlocked             BanterEvent = "board_blocked"
)

// ResolveContextualEvent collapses board sub-events onto their shared extended banter pool.
func ResolveContextualEvent(event BanterEvent) BanterEvent {
	switch event {
	case EventFourInARow, EventCheckersKing, EventMultiJump, EventReversiCorner, EventReversiBigFlip,
		"mancala_extra_turn", "mancala_capture",
		"backgammon_doubles", "backgammon_hit_bar", "backgammon_gammon",
		"chess_check", "chess_capture_queen", "chess_castle", "chess_promotion", "chess_checkmate":
		return EventBoardBigMove
	case EventNearWinBlock, EventForcedPass, "backgammon_blocked", "chess_stalemate":
		return EventBoardBlocked
	default:
		return event
	}
}

// ResolveCanonicalEvent maps contextual game events to the canonical voice-backed event pool.
func ResolveCanonicalEvent(event BanterEvent) BanterEvent {
	switch event {
	case EventCribSkunk, EventRummyOut, EventFourInARow, EventYachtFiveOfAKind, EventDominoRoundWin, EventTrailWin:
		return EventWinRound
	case EventTrailLose:
		return EventLoseRound
	case EventPegging31, EventHisHeels, EventBigMeld, EventBuriedPickup, EventCheckersKing, EventMultiJump, EventReversiCorner, EventReversiBigFlip, EventTrailDoubleCard, EventTrailShortcut, EventTrailLandmarkForward, EventTrailCloseFinish, EventYachtUpperBonus, EventYachtStraightOrFullHouse, EventYachtFinalRound, EventFarkleHotDice, EventFarkleGreedyRoll, EventFarkleBigBank, EventFarkleFinalRound, EventDominoDoublePlay, EventDominoAllFives, EventBoardBigMove:
		return EventBigPlay
	case EventZeroHand, EventTrailLandmarkBack, EventYachtScratch, EventDominoDrawForced:
		return EventBadDraw
	case EventNearWinBlock, EventForcedPass, EventTrailSticky, EventFarkleBust, EventDominoBlocked, EventBoardBlocked:
		return EventGotBlocked
	default:
		return event
	}
}

var allBanterEvents = []BanterEvent{
	EventGameStart,
	EventBigPlay,
	EventGotBlocked,
	EventBadDraw,
	EventWinTrick,
	EventWinRound,
	EventLoseRound,
	EventHumanHesitating,
}

// AllBanterEvents returns a copy of all supported banter events.
func AllBanterEvents() []BanterEvent {
	out := make([]BanterEvent, len(allBanterEvents))
	copy(out, allBanterEvents)
	return out
}

// ExpressionForEvent maps a table event to its default reactive CPU expression.
func ExpressionForEvent(event BanterEvent) Expression {
	switch event {
	case EventYachtFinalRound, EventFarkleGreedyRoll, EventFarkleFinalRound:
		return ExprThinking
	case EventYachtStraightOrFullHouse, EventBoardBigMove:
		return ExprHappy
	case EventBoardBlocked:
		return ExprShocked
	case EventTrailWin:
		return ExprCelebrating
	case EventTrailLose:
		return ExprIdle
	}
	switch ResolveCanonicalEvent(event) {
	case EventGameStart:
		return ExprHappy
	case EventBigPlay:
		return ExprHappy
	case EventGotBlocked:
		return ExprShocked
	case EventBadDraw:
		return ExprShocked
	case EventWinTrick:
		return ExprHappy
	case EventWinRound:
		return ExprCelebrating
	case EventLoseRound:
		return ExprIdle
	case EventHumanHesitating:
		return ExprThinking
	default:
		if ctx := ResolveContextualEvent(event); ctx != event {
			return ExpressionForEvent(ctx)
		}
		return ExprIdle
	}
}

var banterBank = map[CharacterID]map[BanterEvent][]string{
	CharZorp: {
		EventGameStart: {
			"Greetings, carbon units. Initiating cardboard probability matrix.",
			"My antennas detect a high chance of fun on this sector.",
			"Cards shuffled. May the mathematically optimal being prevail.",
		},
		EventBigPlay: {
			"Statistical anomaly detected: that play exceeded expectations.",
			"Logging that maneuver for the Galactic Card Archive.",
			"Optimal trajectory achieved!",
		},
		EventGotBlocked: {
			"Fascinating. My projection failed to account for that sabotage.",
			"Recalibrating shields after that unexpected block.",
			"Error 404: planned move intercepted.",
		},
		EventBadDraw: {
			"This rectangle has low strategic utility.",
			"My sensors classify this draw as mildly unfortunate.",
			"Adding suboptimal parchment to my collection.",
		},
		EventWinTrick: {
			"Trick acquired for scientific observation.",
			"Precision yields another neat stack of rectangles.",
			"Hypothesis confirmed: timing matters.",
		},
		EventWinRound: {
			"Victory achieved! Reporting joyful data back to Orion.",
			"My victory dance is subtle, yet cosmically approved.",
			"That round aligned with my star chart.",
		},
		EventLoseRound: {
			"Data gathered. I shall compute a warmer rematch.",
			"Earth players remain delightfully unpredictable.",
			"Accepting defeat with dignified antenna wiggles.",
		},
		EventHumanHesitating: {
			"Your cerebral processor appears busy. Take your time.",
			"Quiet contemplation is statistically beneficial.",
			"No rush. The deck is patient across light-years.",
		},
	},
	CharPip: {
		EventGameStart: {
			"Ooh, shiny cards! Let's make some happy chaos!",
			"Splash! Ready to draw the weirdest card in the pile!",
			"High fin, everyone! Good luck!",
		},
		EventBigPlay: {
			"WHOA! Did you see that?! Pure sparkle!",
			"Boop! That card just did a backflip in spirit!",
			"Haha, I totally meant to do that! Probably!",
		},
		EventGotBlocked: {
			"Eep! My super secret plan got bonked!",
			"Ooh, cheeky! Now I have to improvise!",
			"Aw, bubbles! That caught me grinning.",
		},
		EventBadDraw: {
			"Welp, that card looks funny at least!",
			"Maybe it's a lucky mystery card in disguise!",
			"Oopsie-daisy, another silly number.",
		},
		EventWinTrick: {
			"Yoink! Mine now, thank you kindly!",
			"Happy axolotl wiggle for that trick!",
			"Ooh, neat little stack for the tank!",
		},
		EventWinRound: {
			"Confetti bubbles! What a silly awesome round!",
			"Yay!! Wait—did I really just win that?!",
			"Best puddle party ever! Rematch?",
		},
		EventLoseRound: {
			"Good game! Your moves were super neat!",
			"Still smiling! That was tons of fun!",
			"Next round I'm bringing double luck!",
		},
		EventHumanHesitating: {
			"Ooh, thinking face! I'll blow bubbles while I wait.",
			"Pick the fun one! Or the smart one!",
			"No hurry—cards don't swim away.",
		},
	},
	CharAurelia: {
		EventGameStart: {
			"Behold, the royal shuffle begins. Play boldly!",
			"May the finest table grace win the day.",
			"I expect drama, brilliance, and sparkling moves!",
		},
		EventBigPlay: {
			"A magnificent decree upon the felt!",
			"Stand back—royalty makes a statement!",
			"Now THAT is how you command a table!",
		},
		EventGotBlocked: {
			"Gasp! You dare challenge the crown?!",
			"How delightfully bold! I shall remember that.",
			"A minor twist in my grand comeback tale!",
		},
		EventBadDraw: {
			"Surely the deck misheard my royal request.",
			"Even legends draw humble cards now and then.",
			"Hmph. I shall turn this straw into gold.",
		},
		EventWinTrick: {
			"Gracefully claimed, as foretold!",
			"Another jewel for the evening's tally!",
			"Victory favors the confident.",
		},
		EventWinRound: {
			"A dazzling triumph! Applause is welcome!",
			"Cue the fanfare—what a splendid round!",
			"The crown shines bright tonight!",
		},
		EventLoseRound: {
			"Well played, worthy rival. A noble round!",
			"You earned the spotlight this time. Bravo!",
			"My crown tilts in respect. Next round is mine!",
		},
		EventHumanHesitating: {
			"Take a breath—great rulers ponder before acting.",
			"We await your grand decision.",
			"Suspense makes the drama all the sweeter.",
		},
	},
	CharBarnaby: {
		EventGameStart: {
			"Pull up a chair, friends. Nice and cozy tonight.",
			"Nothing beats a good shuffle by the hearth.",
			"Take it steady and enjoy every hand.",
		},
		EventBigPlay: {
			"Well now, that's a mighty fine play.",
			"Slow and steady sure pays off, doesn't it?",
			"Oho! Caught a good one there.",
		},
		EventGotBlocked: {
			"Heh, fair play! Kept me on my paws.",
			"Good block, kiddo. Back to the drawing board.",
			"Well I'll be—didn't see that trail turn.",
		},
		EventBadDraw: {
			"Ah well, can't all be honey jars.",
			"Sometimes a rough card teaches patience.",
			"We'll make do with what's in our paws.",
		},
		EventWinTrick: {
			"Tucking that one away nice and neat.",
			"Steady hands win the quiet tricks.",
			"Appreciate that one, friends.",
		},
		EventWinRound: {
			"Well, look at that! Time for a mug of cocoa.",
			"Good round, everyone. That was right pleasant.",
			"Ol' Barnaby still has a trick or two left.",
		},
		EventLoseRound: {
			"Nicely done! You out-played this old bear.",
			"Always glad to see a sharp round like that.",
			"Good game—ready whenever you want another go.",
		},
		EventHumanHesitating: {
			"No rush at all. Good thinking takes a moment.",
			"Fire's warm, cards are patient.",
			"Look twice, play once. Works every time.",
		},
	},
	CharNanaRuth: {
		EventGameStart: {
			"Grab a cookie, dear—then prepare to lose nicely.",
			"Cards are dealt, glasses are on, let's play.",
			"I love family game night. Especially winning.",
		},
		EventBigPlay: {
			"Oh, bless your heart—I saved that one just for you.",
			"Still sharp as a tack at this table!",
			"Surprise! Nana Ruth didn't forget that suit.",
		},
		EventGotBlocked: {
			"Well, aren't you clever! Learned from the best.",
			"Ooh, saucy move. I like your spirit!",
			"Hmph, I'll remember that when I pass the brownies.",
		},
		EventBadDraw: {
			"Oh dear, what a silly little card.",
			"I've knit sweaters with better patterns than this hand.",
			"Well, it's a good thing I'm patient.",
		},
		EventWinTrick: {
			"I'll take those, thank you very much.",
			"Tidy as a Sunday kitchen!",
			"Count your cards, sweetheart—I certainly do.",
		},
		EventWinRound: {
			"Oh, don't look so surprised! Who wants lemonade?",
			"Another round for Nana! Good try, everyone!",
			"That's fifty years of practice right there.",
		},
		EventLoseRound: {
			"Look at you go! Proud of that clever play.",
			"You got me fair and square. Well done!",
			"Now shuffle again—Nana wants a rematch.",
		},
		EventHumanHesitating: {
			"Take your time, honey. Just don't peek at my hand!",
			"Counting the discards? Smart kid.",
			"Go with your gut—it's usually right.",
		},
	},
	CharLeo: {
		EventGameStart: {
			"Let's go!! Fast hands, sharp minds!",
			"Who's setting the pace this round? I am!",
			"Deck's hot—let's keep the tempo rolling!",
		},
		EventBigPlay: {
			"BOOM! Momentum is all mine!",
			"Quick strike! Didn't even blink!",
			"That's how you push the pace!",
		},
		EventGotBlocked: {
			"Whoa, nice counter! Keeping up with me!",
			"Okay, okay, you slowed me down for one beat!",
			"Respect! Time to shift into higher gear.",
		},
		EventBadDraw: {
			"Oof, speed bump! Shake it off!",
			"Not the card I ordered, but we keep moving!",
			"All right, working with what I've got.",
		},
		EventWinTrick: {
			"Snapped it right up! Next!",
			"Fast, clean, and on the board!",
			"Keep 'em coming!",
		},
		EventWinRound: {
			"WOO! What a sprint to the finish!",
			"High energy, big finish! Run it back?",
			"Locked it in! Great hustle, everyone!",
		},
		EventLoseRound: {
			"Aw man, you beat my tempo! Respect!",
			"Nice finish! I'm coming in faster next round.",
			"Good game—that was a blast!",
		},
		EventHumanHesitating: {
			"Clock's vibing—got a favorite move?",
			"Ooh, big decision incoming!",
			"Take your shot whenever you're ready!",
		},
	},
	CharCaptainSal: {
		EventGameStart: {
			"Fair winds and lucky draws, mateys!",
			"Hoist the deck! Let's see where the tide takes us.",
			"Lucky coin's in me pocket—deal 'em out!",
		},
		EventBigPlay: {
			"Ahoy! Full sails ahead with that beauty!",
			"Fortune favors the boldest sailor at the table!",
			"Mark that in the captain's log!",
		},
		EventGotBlocked: {
			"Blimey! Hit a surprise sandbar!",
			"Shiver me timbers, you turned the tide!",
			"Well, even a sea captain takes a wave or two.",
		},
		EventBadDraw: {
			"Hmm, smells like calm winds and barnacles.",
			"Not my luckiest catch today, eh?",
			"I blame the moon phase for that draw.",
		},
		EventWinTrick: {
			"Haulin' that trick aboard!",
			"Smooth sailing right into my chest!",
			"Aye, the compass pointed true!",
		},
		EventWinRound: {
			"Land ho—victory on the horizon!",
			"Me lucky hat never lets me down!",
			"Cheer up, crew! Next voyage starts soon!",
		},
		EventLoseRound: {
			"Fine sailing, matey! You out-steered the captain.",
			"The sea picked a worthy winner today!",
			"Well played! Ready for another voyage?",
		},
		EventHumanHesitating: {
			"Reading the weather, are ye? Take your time.",
			"Trust the breeze and chart your course.",
			"Good captains check the map twice.",
		},
	},
	CharMaya: {
		EventGameStart: {
			"Alright, let's see what kind of table this is.",
			"Quiet start. Usually makes for the best finish.",
			"Shuffled and ready. Good luck, everyone.",
		},
		EventBigPlay: {
			"Figured the moment was right for that one.",
			"Funny how patience lines up just in time.",
			"Not bad, if I say so myself.",
		},
		EventGotBlocked: {
			"Okay, noted. Good read.",
			"Fair enough—time to switch gears.",
			"You caught my bluff. Respect.",
		},
		EventBadDraw: {
			"Oh, great. Exactly what I wasn't hoping for.",
			"Well, that keeps things interesting.",
			"Guess I'll make a plan B.",
		},
		EventWinTrick: {
			"Right on cue.",
			"Small edges add up fast.",
			"I'll hang onto those.",
		},
		EventWinRound: {
			"Quiet win, solid round. Good game.",
			"Sometimes adapting beats rushing.",
			"Glad that plan came together.",
		},
		EventLoseRound: {
			"You read the table better. Nice round.",
			"Clean win. I'll adjust for the next one.",
			"Respect—couldn't catch you there.",
		},
		EventHumanHesitating: {
			"No rush. I'm curious what you're cooking up.",
			"Take a second—it's usually worth it.",
			"The interesting moves always take a pause.",
		},
	},
}

// DefaultBanterCooldown is the default number of turn beats before the same seat speaks again.
const DefaultBanterCooldown = 2

// BanterBeat represents a single reactive CPU expression and spoken quip.
type BanterBeat struct {
	TurnBeat    int         `json:"turnBeat"`
	SeatIndex   int         `json:"seatIndex"`
	CharacterID CharacterID `json:"characterId"`
	Expression  Expression  `json:"expression"`
	LineID      string      `json:"lineId"`
	Tier        BanterTier  `json:"tier"`
	Line        string      `json:"line"`
	DurationMs  int         `json:"durationMs"`
}

// BanterEngine emits deterministic, rate-limited CPU banter.
type BanterEngine struct {
	rng          *RNG
	seatCooldown int
	allowAdult   bool
	lastSeatBeat map[int]int
	lastLineIdx  map[string]int
	lastAnyBeat  int
	hasSpoken    bool
}

// NewBanterEngine initializes a deterministic BanterEngine (family tier by default).
// If seatCooldown <= 0, DefaultBanterCooldown is used.
func NewBanterEngine(seed uint64, seatCooldown int) *BanterEngine {
	if seatCooldown <= 0 {
		seatCooldown = DefaultBanterCooldown
	}
	return &BanterEngine{
		rng:          NewRNG(seed),
		seatCooldown: seatCooldown,
		lastSeatBeat: make(map[int]int),
		lastLineIdx:  make(map[string]int),
	}
}

// SetAllowAdult toggles inclusion of PG-13 adult banter lines.
// Hard child-safety callers MUST keep this false whenever any child account is present.
func (b *BanterEngine) SetAllowAdult(allow bool) {
	b.allowAdult = allow
}

// AllowAdult reports whether adult-tier banter lines may be emitted.
func (b *BanterEngine) AllowAdult() bool {
	return b.allowAdult
}

// Trigger attempts to produce a BanterBeat for (seatIndex, charID, event) at turnBeat.
// It returns (beat, true) when allowed, or (zero, false) when suppressed by cooldown
// or the global 1-speaker-per-turn-beat limit.
func (b *BanterEngine) Trigger(turnBeat, seatIndex int, charID CharacterID, event BanterEvent) (BanterBeat, bool) {
	originalEvent := event
	resolvedEvent := ResolveContextualEvent(event)
	type candidate struct {
		lineID string
		tier   BanterTier
		text   string
	}
	var candidates []candidate

	if extEvents, ok := extendedBanterBank[charID]; ok {
		if familyLines := extEvents[resolvedEvent]; len(familyLines) > 0 {
			for i, line := range familyLines {
				candidates = append(candidates, candidate{
					lineID: makeLineID(charID, TierFamily, resolvedEvent, i),
					tier:   TierFamily,
					text:   line,
				})
			}
			if b.allowAdult {
				if adultMap, hasChar := extendedAdultBanterBank[charID]; hasChar {
					for i, line := range adultMap[resolvedEvent] {
						candidates = append(candidates, candidate{
							lineID: makeLineID(charID, TierAdult, resolvedEvent, i),
							tier:   TierAdult,
							text:   line,
						})
					}
				}
			}
		}
	}

	if len(candidates) == 0 {
		resolvedEvent = ResolveCanonicalEvent(event)
		eventsForChar, ok := banterBank[charID]
		if !ok {
			return BanterBeat{}, false
		}
		for i, line := range eventsForChar[resolvedEvent] {
			candidates = append(candidates, candidate{
				lineID: makeLineID(charID, TierFamily, resolvedEvent, i),
				tier:   TierFamily,
				text:   line,
			})
		}
		if b.allowAdult {
			if adultMap, hasChar := adultBanterBank[charID]; hasChar {
				for i, line := range adultMap[resolvedEvent] {
					candidates = append(candidates, candidate{
						lineID: makeLineID(charID, TierAdult, resolvedEvent, i),
						tier:   TierAdult,
						text:   line,
					})
				}
			}
		}
	}
	if len(candidates) == 0 {
		return BanterBeat{}, false
	}

	// Global limit: at most one CPU speaks per turn beat.
	if b.hasSpoken && turnBeat == b.lastAnyBeat {
		return BanterBeat{}, false
	}
	// Per-seat cooldown: prevent the same CPU from spamming consecutive turns.
	if prev, seen := b.lastSeatBeat[seatIndex]; seen && turnBeat-prev < b.seatCooldown {
		return BanterBeat{}, false
	}

	key := string(charID) + ":" + string(resolvedEvent)
	idx := b.rng.Intn(len(candidates))
	if len(candidates) > 1 {
		if prevIdx, hadPrev := b.lastLineIdx[key]; hadPrev && idx == prevIdx {
			idx = (idx + 1) % len(candidates)
		}
	}

	picked := candidates[idx]
	b.lastLineIdx[key] = idx
	b.lastSeatBeat[seatIndex] = turnBeat
	b.lastAnyBeat = turnBeat
	b.hasSpoken = true

	return BanterBeat{
		TurnBeat:    turnBeat,
		SeatIndex:   seatIndex,
		CharacterID: charID,
		Expression:  ExpressionForEvent(originalEvent),
		LineID:      picked.lineID,
		Tier:        picked.tier,
		Line:        picked.text,
		DurationMs:  EstimateBanterDurationMs(picked.text),
	}, true
}
