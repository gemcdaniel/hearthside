package cards

import (
	"fmt"
	"strings"
)

// BanterTier distinguishes default family-safe quips from PG-13 adult banter.
type BanterTier string

// Supported banter tiers (D74).
const (
	TierFamily BanterTier = "family"
	TierAdult  BanterTier = "adult"
)

// BanterCatalogEntry describes one static banter line and its deterministic voice clip ID.
type BanterCatalogEntry struct {
	LineID      string      `json:"lineId"`
	CharacterID CharacterID `json:"characterId"`
	Event       BanterEvent `json:"event"`
	Tier        BanterTier  `json:"tier"`
	Domains     []string    `json:"domains,omitempty"`
	Text        string      `json:"text"`
	DurationMs  int         `json:"durationMs"`
}

// EstimateBanterDurationMs computes a comfortable caption/voice duration in milliseconds,
// clamped to [1400, 4200].
func EstimateBanterDurationMs(text string) int {
	words := len(strings.Fields(text))
	ms := 900 + words*260
	if ms < 1400 {
		return 1400
	}
	if ms > 4200 {
		return 4200
	}
	return ms
}

func makeLineID(charID CharacterID, tier BanterTier, event BanterEvent, idx int) string {
	if tier == TierAdult {
		return fmt.Sprintf("%s_adult_%s_%02d", charID, event, idx+1)
	}
	return fmt.Sprintf("%s_%s_%02d", charID, event, idx+1)
}

var adultBanterBank = map[CharacterID]map[BanterEvent][]string{
	CharZorp: {
		EventGameStart: {
			"I flew forty light-years and still ended up playing cards with you lot.",
			"Statistically, one of us is about to embarrass our entire species.",
		},
		EventBigPlay: {
			"Your bluffing algorithm is adorable. Truly museum-grade.",
			"Boom. Even my mothership felt that ego damage.",
		},
		EventGotBlocked: {
			"Rude. I am adding your bloodline to my mildly annoyed dossier.",
			"Well, that blew up my spreadsheet. Hope you're proud.",
		},
		EventBadDraw: {
			"Great. Another card as useful as a screen door on an airlock.",
			"I did not survive hyperspace for this absolute brick.",
		},
		EventWinRound: {
			"Superior intellect prevails. You may applaud awkwardly now.",
			"Another clean sweep. Try turning your brain on next hand.",
		},
		EventLoseRound: {
			"Enjoy the fluke. Earth math is clearly broken tonight.",
			"Fine, take the win. I'm definitely not sulking in orbit.",
		},
	},
	CharPip: {
		EventGameStart: {
			"Zero strategy, maximum caffeine, let's ruin somebody's evening.",
			"I have no idea what I'm doing and honestly it's working.",
		},
		EventBigPlay: {
			"Oops! Did I just wreck your whole plan? My bad, mostly!",
			"Chaos reigns! Nobody panic—except maybe you.",
		},
		EventGotBlocked: {
			"Excuse me, that was deeply personal and I'm taking it as such.",
			"Wow, kicking an axolotl while they're smiling? Cold.",
		},
		EventBadDraw: {
			"Oh neat, garbage! Just what I asked the universe for.",
			"This hand feels like Monday morning in a fishbowl.",
		},
		EventWinRound: {
			"Imagine losing to pure vibes and dumb luck. Could be you!",
			"Ha! Outplayed by a creature with external gills!",
		},
		EventLoseRound: {
			"Okay fine, you win—don't let it go to your forehead.",
			"Brutal. I'm going to go stare at a decorative rock.",
		},
	},
	CharAurelia: {
		EventGameStart: {
			"Lower your expectations, peasants. I'm playing for blood tonight.",
			"Try to keep up—I hate repeating a masterpiece.",
		},
		EventBigPlay: {
			"Darling, that wasn't just a play. That was a public dismissal.",
			"Take notes. You can't buy this level of petty elegance.",
		},
		EventGotBlocked: {
			"Oh, bold! Terrible taste, zero class, but bold.",
			"You just scratched my royal paint. Prepare for drama.",
		},
		EventBadDraw: {
			"I wouldn't wrap fish in a draw this tragic.",
			"Whoever shuffled this owes me an apology and a refund.",
		},
		EventWinRound: {
			"Bow down—or at least admit you had no chance.",
			"Flawless victory. Try not to weep on the felt.",
		},
		EventLoseRound: {
			"Enjoy your fifteen seconds on the throne. It's wobbly.",
			"A hideous upset. Clearly the lighting was rigged.",
		},
	},
	CharBarnaby: {
		EventGameStart: {
			"Relax, folks. This old bear's only mildly competitive tonight.",
			"Last round's loser buys the good coffee. Just saying.",
		},
		EventBigPlay: {
			"Hate to do it to ya, pal, actually no—I kinda loved it.",
			"That'll leave a mark on the scorecard.",
		},
		EventGotBlocked: {
			"Well shoot, that stung more than a hornet nest.",
			"Careful now, poking the bear rarely ends pretty.",
		},
		EventBadDraw: {
			"Rougher than winter gravel, this hand.",
			"I've pulled better cards out of a campfire ash tray.",
		},
		EventWinRound: {
			"Still got it! Somebody check the thermostat, it's cold over there.",
			"Clean win. I'll try to act humble while pouring my drink.",
		},
		EventLoseRound: {
			"Alright, alright, rub it in. I can take it.",
			"Fair beating. My pride's bruised, my snacks aren't.",
		},
	},
	CharNanaRuth: {
		EventGameStart: {
			"Don't hold back on my account—I've buried better card players.",
			"Put your phone down, sweetie, I'm about to school you.",
		},
		EventBigPlay: {
			"Bless your heart, you actually thought I forgot that card.",
			"Sixty years of bridge nights prepared me for this exact moment.",
		},
		EventGotBlocked: {
			"Oh, very cute. Guess who's getting the dry slice of cake.",
			"Listen here, whippersnapper—I keep receipts.",
		},
		EventBadDraw: {
			"Ugh, this hand has more junk than my hallway closet.",
			"Even my reading glasses can't make this look playable.",
		},
		EventWinRound: {
			"Respect your elders, dear—especially when I'm counting your points.",
			"Don't pout, sweetheart. Losing builds character.",
		},
		EventLoseRound: {
			"Well, miracles do happen. Don't expect a sequel.",
			"Beginner's luck runs out by Tuesday, honey.",
		},
	},
	CharLeo: {
		EventGameStart: {
			"Clock's ticking—let's see who cracks under pressure first.",
			"No mercy, no slow play, all tempo.",
		},
		EventBigPlay: {
			"Boom. Blink and you missed the whole game slip away.",
			"Too slow! I already moved past that move two turns ago.",
		},
		EventGotBlocked: {
			"Alright, decent reflex. Let's see you do it twice.",
			"Oof, clipped my stride. Game on.",
		},
		EventBadDraw: {
			"Dead weight. Nothing kills a vibe faster than this card.",
			"Deck's stalling me on purpose, I swear.",
		},
		EventWinRound: {
			"Fast, clean, ruthless. That's how we close it out.",
			"Check the scoreboard—momentum never lies.",
		},
		EventLoseRound: {
			"Respect the upset. Run it back before I lose my edge.",
			"Okay, you stole one. Next hand I'm turning it up.",
		},
	},
	CharCaptainSal: {
		EventGameStart: {
			"All hands on deck—and may your bluffs sink fast.",
			"I've wagered on worse storms than this table.",
		},
		EventBigPlay: {
			"Jackpot! Read 'em and weep, landlubbers.",
			"High risk, glorious reward. That's how legends sail.",
		},
		EventGotBlocked: {
			"Mutiny! Somebody toss that move overboard!",
			"Blast it, hit a reef right before harbor.",
		},
		EventBadDraw: {
			"This card's wetter than a bilge rat in a typhoon.",
			"Barnacles. Nothing but ballast in this draw.",
		},
		EventWinRound: {
			"Ha! The house—and the captain—always collects!",
			"Pour the cider, I just plundered the whole table!",
		},
		EventLoseRound: {
			"Well, that went straight down to Davy Jones.",
			"Keep the loot warm, matey—I'm coming back for it.",
		},
	},
	CharMaya: {
		EventGameStart: {
			"I already clocked three tells. Let's see if you adjust.",
			"Friendly reminder: patterns speak louder than poker faces.",
		},
		EventBigPlay: {
			"Called it three turns ago. Nice try, though.",
			"Textbook trap, and you walked right into it.",
		},
		EventGotBlocked: {
			"Interesting pivot. Didn't expect you to actually read the table.",
			"Okay, respect—that blew up my line cleanly.",
		},
		EventBadDraw: {
			"Yikes. Even optimism can't salvage this card.",
			"Not exactly what the math ordered, but sure.",
		},
		EventWinRound: {
			"Adapted faster, won cleaner. Simple as that.",
			"Good game—maybe switch up your tells next round.",
		},
		EventLoseRound: {
			"Fair read! Updating my mental notes immediately.",
			"You kept me guessing. Nice work—rematch?",
		},
	},
}

// AllBanterEntries returns every family and adult banter entry with deterministic LineIDs.
// Original 288 entries are emitted first in their original order, followed by the 600 extended entries.
func AllBanterEntries() []BanterCatalogEntry {
	var out []BanterCatalogEntry
	for _, ch := range Characters() {
		if evMap, ok := banterBank[ch.ID]; ok {
			for _, ev := range allBanterEvents {
				for idx, line := range evMap[ev] {
					lineID := makeLineID(ch.ID, TierFamily, ev, idx)
					out = append(out, BanterCatalogEntry{
						LineID:      lineID,
						CharacterID: ch.ID,
						Event:       ev,
						Tier:        TierFamily,
						Domains:     originalDomainsFor(lineID),
						Text:        line,
						DurationMs:  EstimateBanterDurationMs(line),
					})
				}
			}
		}
		if evMap, ok := adultBanterBank[ch.ID]; ok {
			for _, ev := range allBanterEvents {
				for idx, line := range evMap[ev] {
					lineID := makeLineID(ch.ID, TierAdult, ev, idx)
					out = append(out, BanterCatalogEntry{
						LineID:      lineID,
						CharacterID: ch.ID,
						Event:       ev,
						Tier:        TierAdult,
						Domains:     originalDomainsFor(lineID),
						Text:        line,
						DurationMs:  EstimateBanterDurationMs(line),
					})
				}
			}
		}
	}
	for _, ch := range Characters() {
		if evMap, ok := extendedBanterBank[ch.ID]; ok {
			for _, ev := range allExtendedBanterEvents {
				domains := extendedDomainsFor(ev)
				for idx, line := range evMap[ev] {
					out = append(out, BanterCatalogEntry{
						LineID:      makeLineID(ch.ID, TierFamily, ev, idx),
						CharacterID: ch.ID,
						Event:       ev,
						Tier:        TierFamily,
						Domains:     domains,
						Text:        line,
						DurationMs:  EstimateBanterDurationMs(line),
					})
				}
			}
		}
		if evMap, ok := extendedAdultBanterBank[ch.ID]; ok {
			for _, ev := range allExtendedBanterEvents {
				domains := extendedDomainsFor(ev)
				for idx, line := range evMap[ev] {
					out = append(out, BanterCatalogEntry{
						LineID:      makeLineID(ch.ID, TierAdult, ev, idx),
						CharacterID: ch.ID,
						Event:       ev,
						Tier:        TierAdult,
						Domains:     domains,
						Text:        line,
						DurationMs:  EstimateBanterDurationMs(line),
					})
				}
			}
		}
	}
	return out
}
