package cards

// allExtendedBanterEvents lists the 25 Phase 46 contextual banter events in deterministic order.
var allExtendedBanterEvents = []BanterEvent{
	// Wonder Trail (8)
	EventTrailDoubleCard,
	EventTrailShortcut,
	EventTrailSticky,
	EventTrailLandmarkForward,
	EventTrailLandmarkBack,
	EventTrailCloseFinish,
	EventTrailWin,
	EventTrailLose,
	// Yacht Dice (5)
	EventYachtFiveOfAKind,
	EventYachtUpperBonus,
	EventYachtStraightOrFullHouse,
	EventYachtScratch,
	EventYachtFinalRound,
	// Farkle (5)
	EventFarkleHotDice,
	EventFarkleGreedyRoll,
	EventFarkleBust,
	EventFarkleBigBank,
	EventFarkleFinalRound,
	// Dominoes & Board Games (7)
	EventDominoDoublePlay,
	EventDominoDrawForced,
	EventDominoAllFives,
	EventDominoBlocked,
	EventDominoRoundWin,
	EventBoardBigMove,
	EventBoardBlocked,
}

var extendedEventDomains = map[BanterEvent][]string{
	// Wonder Trail
	EventTrailDoubleCard:      {"trail"},
	EventTrailShortcut:        {"trail"},
	EventTrailSticky:          {"trail"},
	EventTrailLandmarkForward: {"trail"},
	EventTrailLandmarkBack:    {"trail"},
	EventTrailCloseFinish:     {"trail"},
	EventTrailWin:             {"trail"},
	EventTrailLose:            {"trail"},
	// Yacht Dice
	EventYachtFiveOfAKind:         {"dice"},
	EventYachtUpperBonus:          {"dice"},
	EventYachtStraightOrFullHouse: {"dice"},
	EventYachtScratch:             {"dice"},
	EventYachtFinalRound:          {"dice"},
	// Farkle
	EventFarkleHotDice:    {"dice"},
	EventFarkleGreedyRoll: {"dice"},
	EventFarkleBust:       {"dice"},
	EventFarkleBigBank:    {"dice"},
	EventFarkleFinalRound: {"dice"},
	// Dominoes & Board Games
	EventDominoDoublePlay: {"board"},
	EventDominoDrawForced: {"board"},
	EventDominoAllFives:   {"board"},
	EventDominoBlocked:    {"board"},
	EventDominoRoundWin:   {"board"},
	EventBoardBigMove:     {"board"},
	EventBoardBlocked:     {"board"},
}

func extendedDomainsFor(ev BanterEvent) []string {
	src := extendedEventDomains[ev]
	out := make([]string, len(src))
	copy(out, src)
	return out
}

func originalDomainsFor(lineID string) []string {
	if src, ok := originalLineDomains[lineID]; ok {
		out := make([]string, len(src))
		copy(out, src)
		return out
	}
	return []string{"card"}
}

// originalLineDomains preserves the exact ["card"] vs ["any"] classifications
// for all 288 original voice-backed lines.
var originalLineDomains = map[string][]string{
	"zorp_game_start_01":               {"card"},
	"zorp_game_start_02":               {"any"},
	"zorp_game_start_03":               {"card"},
	"zorp_big_play_01":                 {"any"},
	"zorp_big_play_02":                 {"card"},
	"zorp_big_play_03":                 {"any"},
	"zorp_got_blocked_01":              {"any"},
	"zorp_got_blocked_02":              {"any"},
	"zorp_got_blocked_03":              {"any"},
	"zorp_bad_draw_01":                 {"card"},
	"zorp_bad_draw_02":                 {"card"},
	"zorp_bad_draw_03":                 {"card"},
	"zorp_win_trick_01":                {"card"},
	"zorp_win_trick_02":                {"card"},
	"zorp_win_trick_03":                {"card"},
	"zorp_win_round_01":                {"any"},
	"zorp_win_round_02":                {"any"},
	"zorp_win_round_03":                {"any"},
	"zorp_lose_round_01":               {"any"},
	"zorp_lose_round_02":               {"any"},
	"zorp_lose_round_03":               {"any"},
	"zorp_human_hesitating_01":         {"any"},
	"zorp_human_hesitating_02":         {"any"},
	"zorp_human_hesitating_03":         {"card"},
	"zorp_adult_game_start_01":         {"card"},
	"zorp_adult_game_start_02":         {"any"},
	"zorp_adult_big_play_01":           {"card"},
	"zorp_adult_big_play_02":           {"card"},
	"zorp_adult_got_blocked_01":        {"any"},
	"zorp_adult_got_blocked_02":        {"any"},
	"zorp_adult_bad_draw_01":           {"card"},
	"zorp_adult_bad_draw_02":           {"card"},
	"zorp_adult_win_round_01":          {"any"},
	"zorp_adult_win_round_02":          {"card"},
	"zorp_adult_lose_round_01":         {"any"},
	"zorp_adult_lose_round_02":         {"any"},
	"pip_game_start_01":                {"card"},
	"pip_game_start_02":                {"card"},
	"pip_game_start_03":                {"any"},
	"pip_big_play_01":                  {"any"},
	"pip_big_play_02":                  {"card"},
	"pip_big_play_03":                  {"any"},
	"pip_got_blocked_01":               {"any"},
	"pip_got_blocked_02":               {"any"},
	"pip_got_blocked_03":               {"any"},
	"pip_bad_draw_01":                  {"card"},
	"pip_bad_draw_02":                  {"card"},
	"pip_bad_draw_03":                  {"card"},
	"pip_win_trick_01":                 {"card"},
	"pip_win_trick_02":                 {"card"},
	"pip_win_trick_03":                 {"card"},
	"pip_win_round_01":                 {"any"},
	"pip_win_round_02":                 {"any"},
	"pip_win_round_03":                 {"any"},
	"pip_lose_round_01":                {"any"},
	"pip_lose_round_02":                {"any"},
	"pip_lose_round_03":                {"any"},
	"pip_human_hesitating_01":          {"any"},
	"pip_human_hesitating_02":          {"any"},
	"pip_human_hesitating_03":          {"card"},
	"pip_adult_game_start_01":          {"any"},
	"pip_adult_game_start_02":          {"any"},
	"pip_adult_big_play_01":            {"any"},
	"pip_adult_big_play_02":            {"any"},
	"pip_adult_got_blocked_01":         {"any"},
	"pip_adult_got_blocked_02":         {"any"},
	"pip_adult_bad_draw_01":            {"card"},
	"pip_adult_bad_draw_02":            {"card"},
	"pip_adult_win_round_01":           {"any"},
	"pip_adult_win_round_02":           {"any"},
	"pip_adult_lose_round_01":          {"any"},
	"pip_adult_lose_round_02":          {"any"},
	"aurelia_game_start_01":            {"card"},
	"aurelia_game_start_02":            {"any"},
	"aurelia_game_start_03":            {"any"},
	"aurelia_big_play_01":              {"card"},
	"aurelia_big_play_02":              {"any"},
	"aurelia_big_play_03":              {"any"},
	"aurelia_got_blocked_01":           {"any"},
	"aurelia_got_blocked_02":           {"any"},
	"aurelia_got_blocked_03":           {"any"},
	"aurelia_bad_draw_01":              {"card"},
	"aurelia_bad_draw_02":              {"card"},
	"aurelia_bad_draw_03":              {"card"},
	"aurelia_win_trick_01":             {"card"},
	"aurelia_win_trick_02":             {"card"},
	"aurelia_win_trick_03":             {"card"},
	"aurelia_win_round_01":             {"any"},
	"aurelia_win_round_02":             {"any"},
	"aurelia_win_round_03":             {"any"},
	"aurelia_lose_round_01":            {"any"},
	"aurelia_lose_round_02":            {"any"},
	"aurelia_lose_round_03":            {"any"},
	"aurelia_human_hesitating_01":      {"any"},
	"aurelia_human_hesitating_02":      {"any"},
	"aurelia_human_hesitating_03":      {"any"},
	"aurelia_adult_game_start_01":      {"any"},
	"aurelia_adult_game_start_02":      {"any"},
	"aurelia_adult_big_play_01":        {"any"},
	"aurelia_adult_big_play_02":        {"any"},
	"aurelia_adult_got_blocked_01":     {"any"},
	"aurelia_adult_got_blocked_02":     {"any"},
	"aurelia_adult_bad_draw_01":        {"card"},
	"aurelia_adult_bad_draw_02":        {"card"},
	"aurelia_adult_win_round_01":       {"any"},
	"aurelia_adult_win_round_02":       {"card"},
	"aurelia_adult_lose_round_01":      {"any"},
	"aurelia_adult_lose_round_02":      {"any"},
	"barnaby_game_start_01":            {"any"},
	"barnaby_game_start_02":            {"card"},
	"barnaby_game_start_03":            {"card"},
	"barnaby_big_play_01":              {"any"},
	"barnaby_big_play_02":              {"any"},
	"barnaby_big_play_03":              {"any"},
	"barnaby_got_blocked_01":           {"any"},
	"barnaby_got_blocked_02":           {"card"},
	"barnaby_got_blocked_03":           {"any"},
	"barnaby_bad_draw_01":              {"card"},
	"barnaby_bad_draw_02":              {"card"},
	"barnaby_bad_draw_03":              {"card"},
	"barnaby_win_trick_01":             {"card"},
	"barnaby_win_trick_02":             {"card"},
	"barnaby_win_trick_03":             {"card"},
	"barnaby_win_round_01":             {"any"},
	"barnaby_win_round_02":             {"any"},
	"barnaby_win_round_03":             {"card"},
	"barnaby_lose_round_01":            {"any"},
	"barnaby_lose_round_02":            {"any"},
	"barnaby_lose_round_03":            {"any"},
	"barnaby_human_hesitating_01":      {"any"},
	"barnaby_human_hesitating_02":      {"card"},
	"barnaby_human_hesitating_03":      {"any"},
	"barnaby_adult_game_start_01":      {"any"},
	"barnaby_adult_game_start_02":      {"any"},
	"barnaby_adult_big_play_01":        {"any"},
	"barnaby_adult_big_play_02":        {"card"},
	"barnaby_adult_got_blocked_01":     {"any"},
	"barnaby_adult_got_blocked_02":     {"any"},
	"barnaby_adult_bad_draw_01":        {"card"},
	"barnaby_adult_bad_draw_02":        {"card"},
	"barnaby_adult_win_round_01":       {"any"},
	"barnaby_adult_win_round_02":       {"any"},
	"barnaby_adult_lose_round_01":      {"any"},
	"barnaby_adult_lose_round_02":      {"any"},
	"nana_ruth_game_start_01":          {"any"},
	"nana_ruth_game_start_02":          {"card"},
	"nana_ruth_game_start_03":          {"any"},
	"nana_ruth_big_play_01":            {"card"},
	"nana_ruth_big_play_02":            {"any"},
	"nana_ruth_big_play_03":            {"card"},
	"nana_ruth_got_blocked_01":         {"any"},
	"nana_ruth_got_blocked_02":         {"any"},
	"nana_ruth_got_blocked_03":         {"any"},
	"nana_ruth_bad_draw_01":            {"card"},
	"nana_ruth_bad_draw_02":            {"card"},
	"nana_ruth_bad_draw_03":            {"card"},
	"nana_ruth_win_trick_01":           {"card"},
	"nana_ruth_win_trick_02":           {"card"},
	"nana_ruth_win_trick_03":           {"card"},
	"nana_ruth_win_round_01":           {"any"},
	"nana_ruth_win_round_02":           {"any"},
	"nana_ruth_win_round_03":           {"any"},
	"nana_ruth_lose_round_01":          {"any"},
	"nana_ruth_lose_round_02":          {"any"},
	"nana_ruth_lose_round_03":          {"card"},
	"nana_ruth_human_hesitating_01":    {"card"},
	"nana_ruth_human_hesitating_02":    {"any"},
	"nana_ruth_human_hesitating_03":    {"any"},
	"nana_ruth_adult_game_start_01":    {"card"},
	"nana_ruth_adult_game_start_02":    {"any"},
	"nana_ruth_adult_big_play_01":      {"card"},
	"nana_ruth_adult_big_play_02":      {"any"},
	"nana_ruth_adult_got_blocked_01":   {"any"},
	"nana_ruth_adult_got_blocked_02":   {"any"},
	"nana_ruth_adult_bad_draw_01":      {"card"},
	"nana_ruth_adult_bad_draw_02":      {"card"},
	"nana_ruth_adult_win_round_01":     {"any"},
	"nana_ruth_adult_win_round_02":     {"any"},
	"nana_ruth_adult_lose_round_01":    {"any"},
	"nana_ruth_adult_lose_round_02":    {"any"},
	"leo_game_start_01":                {"card"},
	"leo_game_start_02":                {"any"},
	"leo_game_start_03":                {"card"},
	"leo_big_play_01":                  {"any"},
	"leo_big_play_02":                  {"any"},
	"leo_big_play_03":                  {"any"},
	"leo_got_blocked_01":               {"any"},
	"leo_got_blocked_02":               {"any"},
	"leo_got_blocked_03":               {"any"},
	"leo_bad_draw_01":                  {"card"},
	"leo_bad_draw_02":                  {"card"},
	"leo_bad_draw_03":                  {"card"},
	"leo_win_trick_01":                 {"card"},
	"leo_win_trick_02":                 {"card"},
	"leo_win_trick_03":                 {"card"},
	"leo_win_round_01":                 {"any"},
	"leo_win_round_02":                 {"any"},
	"leo_win_round_03":                 {"any"},
	"leo_lose_round_01":                {"any"},
	"leo_lose_round_02":                {"any"},
	"leo_lose_round_03":                {"any"},
	"leo_human_hesitating_01":          {"any"},
	"leo_human_hesitating_02":          {"any"},
	"leo_human_hesitating_03":          {"any"},
	"leo_adult_game_start_01":          {"any"},
	"leo_adult_game_start_02":          {"any"},
	"leo_adult_big_play_01":            {"any"},
	"leo_adult_big_play_02":            {"any"},
	"leo_adult_got_blocked_01":         {"any"},
	"leo_adult_got_blocked_02":         {"any"},
	"leo_adult_bad_draw_01":            {"card"},
	"leo_adult_bad_draw_02":            {"card"},
	"leo_adult_win_round_01":           {"any"},
	"leo_adult_win_round_02":           {"any"},
	"leo_adult_lose_round_01":          {"any"},
	"leo_adult_lose_round_02":          {"card"},
	"captain_sal_game_start_01":        {"card"},
	"captain_sal_game_start_02":        {"card"},
	"captain_sal_game_start_03":        {"card"},
	"captain_sal_big_play_01":          {"any"},
	"captain_sal_big_play_02":          {"any"},
	"captain_sal_big_play_03":          {"any"},
	"captain_sal_got_blocked_01":       {"any"},
	"captain_sal_got_blocked_02":       {"any"},
	"captain_sal_got_blocked_03":       {"any"},
	"captain_sal_bad_draw_01":          {"card"},
	"captain_sal_bad_draw_02":          {"card"},
	"captain_sal_bad_draw_03":          {"card"},
	"captain_sal_win_trick_01":         {"card"},
	"captain_sal_win_trick_02":         {"card"},
	"captain_sal_win_trick_03":         {"card"},
	"captain_sal_win_round_01":         {"any"},
	"captain_sal_win_round_02":         {"any"},
	"captain_sal_win_round_03":         {"any"},
	"captain_sal_lose_round_01":        {"any"},
	"captain_sal_lose_round_02":        {"any"},
	"captain_sal_lose_round_03":        {"any"},
	"captain_sal_human_hesitating_01":  {"any"},
	"captain_sal_human_hesitating_02":  {"any"},
	"captain_sal_human_hesitating_03":  {"any"},
	"captain_sal_adult_game_start_01":  {"card"},
	"captain_sal_adult_game_start_02":  {"any"},
	"captain_sal_adult_big_play_01":    {"any"},
	"captain_sal_adult_big_play_02":    {"any"},
	"captain_sal_adult_got_blocked_01": {"any"},
	"captain_sal_adult_got_blocked_02": {"any"},
	"captain_sal_adult_bad_draw_01":    {"card"},
	"captain_sal_adult_bad_draw_02":    {"card"},
	"captain_sal_adult_win_round_01":   {"any"},
	"captain_sal_adult_win_round_02":   {"any"},
	"captain_sal_adult_lose_round_01":  {"any"},
	"captain_sal_adult_lose_round_02":  {"any"},
	"maya_game_start_01":               {"any"},
	"maya_game_start_02":               {"any"},
	"maya_game_start_03":               {"card"},
	"maya_big_play_01":                 {"any"},
	"maya_big_play_02":                 {"any"},
	"maya_big_play_03":                 {"any"},
	"maya_got_blocked_01":              {"any"},
	"maya_got_blocked_02":              {"any"},
	"maya_got_blocked_03":              {"card"},
	"maya_bad_draw_01":                 {"card"},
	"maya_bad_draw_02":                 {"card"},
	"maya_bad_draw_03":                 {"card"},
	"maya_win_trick_01":                {"card"},
	"maya_win_trick_02":                {"card"},
	"maya_win_trick_03":                {"card"},
	"maya_win_round_01":                {"any"},
	"maya_win_round_02":                {"any"},
	"maya_win_round_03":                {"any"},
	"maya_lose_round_01":               {"any"},
	"maya_lose_round_02":               {"any"},
	"maya_lose_round_03":               {"any"},
	"maya_human_hesitating_01":         {"any"},
	"maya_human_hesitating_02":         {"any"},
	"maya_human_hesitating_03":         {"any"},
	"maya_adult_game_start_01":         {"any"},
	"maya_adult_game_start_02":         {"any"},
	"maya_adult_big_play_01":           {"any"},
	"maya_adult_big_play_02":           {"any"},
	"maya_adult_got_blocked_01":        {"any"},
	"maya_adult_got_blocked_02":        {"any"},
	"maya_adult_bad_draw_01":           {"card"},
	"maya_adult_bad_draw_02":           {"card"},
	"maya_adult_win_round_01":          {"any"},
	"maya_adult_win_round_02":          {"any"},
	"maya_adult_lose_round_01":         {"any"},
	"maya_adult_lose_round_02":         {"any"},
}

var extendedBanterBank = map[CharacterID]map[BanterEvent][]string{
	CharZorp: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"Twin color beacons activated. Doubling forward velocity!",
			"Two matching swatches detected. Engaging bonus hop.",
		},
		EventTrailShortcut: {
			"Wormhole located on the winding path. Taking the express route.",
			"Bypassing twelve scenic squares with alien efficiency.",
		},
		EventTrailSticky: {
			"Gelatinous trail residue has immobilized my hover boots.",
			"Adhesive terrain confirmed. Waiting one orbital cycle.",
		},
		EventTrailLandmarkForward: {
			"Landmark beacon locked. Warping straight ahead!",
			"Scenic anomaly pulled my token right down the map.",
		},
		EventTrailLandmarkBack: {
			"Gravitational anomaly dragged me back to that landmark.",
			"Reversing trajectory to inspect an earlier monument.",
		},
		EventTrailCloseFinish: {
			"Finish beacon within visual range. Elevating pulse rate!",
			"My sensors show a photo finish on the horizon.",
		},
		EventTrailWin: {
			"Trail complete! Logging this expedition for Orion.",
			"First to reach the end monument. Optimal navigation!",
		},
		EventTrailLose: {
			"Congratulations! Your pathfinding outperformed my star map.",
			"Expedition concluded. Adjusting my compass for next time.",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"All five cubes achieved identical resonance. Incredible!",
			"Probability collapse confirmed. Five matching faces!",
		},
		EventYachtUpperBonus: {
			"Upper ledger threshold surpassed. Collecting bonus energy.",
			"Precision tallying unlocked the golden upper bonus!",
		},
		EventYachtStraightOrFullHouse: {
			"Clean geometric pattern achieved across five cubes.",
			"Symmetry confirmed. Adding that tidy combo to the tally.",
		},
		EventYachtScratch: {
			"Zero points logged. Filing this roll under cosmic dust.",
			"Scratched box recorded. Sacrifice accepted by math.",
		},
		EventYachtFinalRound: {
			"Final cycle initialized. Every cube now matters.",
			"Last roll approaching. Engaging maximum focus.",
		},
		// Farkle
		EventFarkleHotDice: {
			"All six cubes lit up. Re-rolling at full thermal output!",
			"Hot cubes detected. Continuing the statistical streak!",
		},
		EventFarkleGreedyRoll: {
			"Pushing probabilities beyond recommended comfort levels.",
			"One more toss could yield glory or total silence.",
		},
		EventFarkleBust: {
			"Zero scoring faces. Turn points vaporized into space.",
			"Total bust detected. Resetting my risk matrix.",
		},
		EventFarkleBigBank: {
			"Securing a substantial cluster of points in the vault.",
			"Massive score locked down safely before gravity intervened.",
		},
		EventFarkleFinalRound: {
			"Final Farkle orbit. Time to compute the winning leap.",
			"Endgame siren active. Every banked point counts now.",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"Symmetrical double tile aligned neatly on the chain.",
			"Twin pip beacon docked cleanly at the intersection.",
		},
		EventDominoDrawForced: {
			"No compatible pip frequency. Harvesting from the boneyard.",
			"Scanning the spare pile for a matching stone.",
		},
		EventDominoAllFives: {
			"Open ends sum to a multiple of five. Bonus harvested!",
			"Clean arithmetic! Logging extra points on the rim.",
		},
		EventDominoBlocked: {
			"Chain sealed tight. Comparing remaining pip weights.",
			"Every open endpoint locked down. Interesting standoff.",
		},
		EventDominoRoundWin: {
			"Final stone placed cleanly. Dominoes sequence complete!",
			"Zero tiles remaining in my rack. Stellar round.",
		},
		EventBoardBigMove: {
			"Brilliant board geometry. Shifting balance of the sector.",
			"That move created a magnificent tactical ripple.",
		},
		EventBoardBlocked: {
			"Route obstructed by rival engineering. Recalculating.",
			"Fascinating blockade. Searching for a fresh angle.",
		},
	},
	CharPip: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"Double color! Hop hop, zooming twice as far!",
			"Twin stripes mean double wiggle speed down the path!",
		},
		EventTrailShortcut: {
			"Secret slide! Whee, look how far ahead I splashed!",
			"Shortcut found! Best surprise on the whole trail!",
		},
		EventTrailSticky: {
			"Squish! My little feet are stuck in sweet syrup!",
			"Oh no, sticky spot! I'll blow bubbles while I wait!",
		},
		EventTrailLandmarkForward: {
			"Ooh, a shiny landmark hopped me right forward!",
			"Zoom straight to the statue! Happy axolotl bounce!",
		},
		EventTrailLandmarkBack: {
			"Wait, wrong direction! Sliding back for a snack visit!",
			"Whoops, a big loop sent me paddling backwards!",
		},
		EventTrailCloseFinish: {
			"I can almost touch the finish flag! So close!",
			"Everyone wiggle faster! The end is right there!",
		},
		EventTrailWin: {
			"Yay, I made it to the picnic finish first!",
			"Confetti splash! That trail adventure was awesome!",
		},
		EventTrailLose: {
			"Awesome race! You zoomed across like a comet!",
			"Still grinning! Want to wander the path again?",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"Five twins! All the bouncy cubes match!",
			"Sparkle jackpot! Every single die copied its buddy!",
		},
		EventYachtUpperBonus: {
			"Bonus unlocked! All those tidy numbers added up!",
			"Yay, golden upper points! Happy tail wag!",
		},
		EventYachtStraightOrFullHouse: {
			"Neat pattern! Look at those cubes lined up pretty!",
			"Full house party! Every face fits together just right!",
		},
		EventYachtScratch: {
			"Welp, zero box time! Better luck on the next splash!",
			"Tiny oopsie! Scratched a square so the others stay shiny.",
		},
		EventYachtFinalRound: {
			"Last round already! Give the cubes a lucky wiggle!",
			"Final toss! Hoping for maximum rainbow sparkle!",
		},
		// Farkle
		EventFarkleHotDice: {
			"Hot dice! Every single cube scored, roll again!",
			"Sizzle fizzle! All six cubes want another bounce!",
		},
		EventFarkleGreedyRoll: {
			"Ooh, should I stop or wiggle for one more tiny toss?",
			"Brave bubble energy! Rolling again could be huge!",
		},
		EventFarkleBust: {
			"Pop! Oh bubbles, nothing scored that time!",
			"Oopsie splash! All those points floated away!",
		},
		EventFarkleBigBank: {
			"Scooped those points right into the safe jar!",
			"Yay, giant pile locked in before they wandered off!",
		},
		EventFarkleFinalRound: {
			"Final turn sprint! Time for one huge splashy roll!",
			"Ooh, last chance to catch up! Lucky fins activated!",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"Sideways tile! Twin dots looking super fancy!",
			"Double click! Like a little arch across the road!",
		},
		EventDominoDrawForced: {
			"No matchy dots! Time to fish a fresh tile!",
			"Going digging in the spare pile for a friendly pip!",
		},
		EventDominoAllFives: {
			"Five! Count 'em up, extra points for the puddle!",
			"Yay, lucky fives! Both ends teamed up nicely!",
		},
		EventDominoBlocked: {
			"Uh oh, the tile snake bumped into a wall!",
			"All locked up! Let's count who has the fewest dots!",
		},
		EventDominoRoundWin: {
			"Empty rack! All my tiles went out to play!",
			"Domino party! That round clacked together nicely!",
		},
		EventBoardBigMove: {
			"Whoa, super sneaky hop! That flipped everything!",
			"Sparkle move! Even I gasped at that one!",
		},
		EventBoardBlocked: {
			"Eep, bumped right into your fence! Good spot!",
			"Ooh, sneaky stop! Time to swim another way!",
		},
	},
	CharAurelia: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"A double colour! Clearly the path bows to royalty.",
			"Twice the stride for a unicorn of distinguished grace.",
		},
		EventTrailShortcut: {
			"How convenient, a royal express lane awaits me.",
			"A splendid shortcut! Do try to keep up.",
		},
		EventTrailSticky: {
			"Oh bother, my golden hooves caught in treacle!",
			"Sticky ground beneath royalty? Utterly theatrical.",
		},
		EventTrailLandmarkForward: {
			"A grand monument summons me swiftly forward!",
			"Right past the common path, straight to the scenic square!",
		},
		EventTrailLandmarkBack: {
			"Returned to that old landmark? Dreadfully dramatic.",
			"An unexpected encore along the earlier trail.",
		},
		EventTrailCloseFinish: {
			"The final pavilion shimmers! Ready the applause!",
			"One regal bound from glorious victory!",
		},
		EventTrailWin: {
			"A dazzling finish! The ribbon suits me beautifully.",
			"First across the threshold, as legend promised!",
		},
		EventTrailLose: {
			"Well raced, worthy rival. A noble sprint indeed!",
			"Bravo! You claimed the bouquet fairly this time.",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"Five identical jewels! A truly royal tumble!",
			"Magnificent! Every die aligned in absolute splendour.",
		},
		EventYachtUpperBonus: {
			"The upper bonus belongs quite naturally with the crown.",
			"Bonus secured with impeccable poise and precision!",
		},
		EventYachtStraightOrFullHouse: {
			"A most tasteful arrangement of pips, wouldn't you agree?",
			"Flawless composition! Worthy of a palace gallery.",
		},
		EventYachtScratch: {
			"A tiny smudge upon an otherwise glorious ledger.",
			"Even monarchs trim a box or two for future glory.",
		},
		EventYachtFinalRound: {
			"The curtain rises on our final, dazzling round.",
			"One last flourish! Let fortune shine brightly.",
		},
		// Farkle
		EventFarkleHotDice: {
			"All six alight! Give me an encore roll at once!",
			"Hot dice! The spotlight simply refuses to leave me.",
		},
		EventFarkleGreedyRoll: {
			"Fortune favours the boldest crown at the table.",
			"Shall I play it safe, or create pure theatre?",
		},
		EventFarkleBust: {
			"Heavens! A sudden gasp and nothing to show for it.",
			"What a dramatic tumble! My points vanished instantly.",
		},
		EventFarkleBigBank: {
			"Safely escorted into the royal treasury!",
			"A splendid haul locked down with elegance.",
		},
		EventFarkleFinalRound: {
			"Final call! Time for a breathtaking comeback!",
			"Every point now gleams like polished gold.",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"A regal double placed with effortless poise.",
			"Crosswise majesty! That tile commands attention.",
		},
		EventDominoDrawForced: {
			"How unseemly, I must fetch a spare ivory piece.",
			"To the reserve pile for a more cooperative tile.",
		},
		EventDominoAllFives: {
			"Multiples of five! Quite the aristocratic bonus.",
			"Precise harmony across both ends of the line!",
		},
		EventDominoBlocked: {
			"The avenue is sealed. Let us tally our elegance.",
			"A grand standstill! Bring out the scoring ledger.",
		},
		EventDominoRoundWin: {
			"Every last tile placed. Simply immaculate!",
			"Cue the fanfare for a spotless domino triumph!",
		},
		EventBoardBigMove: {
			"Stand back! That move belonged in a royal court.",
			"An exquisite manoeuvre! Did you catch that gleam?",
		},
		EventBoardBlocked: {
			"You dare halt my advance? Splendid nerve!",
			"A crisp blockade! You have earned my full respect.",
		},
	},
	CharBarnaby: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"Two matching patches! Nice brisk trot for an old bear.",
			"Double step ahead. Always lovely to cover extra ground.",
		},
		EventTrailShortcut: {
			"Well now, a cozy woodland shortcut! Splendid.",
			"Saves my weary paws a whole stretch of walking.",
		},
		EventTrailSticky: {
			"Ah, honey mud! Good excuse to rest a moment.",
			"Stuck right in the jam patch. I'll mind my patience.",
		},
		EventTrailLandmarkForward: {
			"A friendly signpost carried me right ahead!",
			"Straight up to the landmark! What a pleasant stroll.",
		},
		EventTrailLandmarkBack: {
			"Oh dear, looped back for a second look at the scenery.",
			"No harm retracing a few steps along the ridge.",
		},
		EventTrailCloseFinish: {
			"I can smell the cocoa waiting at the finish line.",
			"Nearly home, friends! Quite the friendly sprint.",
		},
		EventTrailWin: {
			"Slow and steady reached the ribbon first!",
			"Jolly good trail! Time to put the kettle on.",
		},
		EventTrailLose: {
			"Well walked, my friend! You kept a grand pace.",
			"Fine finish indeed. Ready for another wander?",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"Good heavens, all five tumbled the very same!",
			"Well I never! Five matching faces by the hearth.",
		},
		EventYachtUpperBonus: {
			"Nice tidy upper row. Earned that cozy bonus.",
			"Steady tallying always brings a lovely reward.",
		},
		EventYachtStraightOrFullHouse: {
			"Well now, that sits together neat as a bookshelf.",
			"Splendid pattern! Rather proud of that tumble.",
		},
		EventYachtScratch: {
			"Can't fill every jar with honey. Scratching that one.",
			"Quiet zero today. Leaves room for better rolls.",
		},
		EventYachtFinalRound: {
			"Final round, chaps. Take a calm breath and roll.",
			"Last chance to polish the totals by the fire.",
		},
		// Farkle
		EventFarkleHotDice: {
			"Well bless my boots, all six scored! Another go!",
			"Hot dice! Even an old bear loves a lively streak.",
		},
		EventFarkleGreedyRoll: {
			"Mind your greed, Barnaby, though one more looks tempting.",
			"Balancing comfort against curiosity on this roll.",
		},
		EventFarkleBust: {
			"Ah well, stumbled on a pebble. Fresh start next turn.",
			"Nothing scored that tumble. Fair play to the dice.",
		},
		EventFarkleBigBank: {
			"Tucking those lovely points safely in the pantry.",
			"Wise to bank a fine basket while it's warm.",
		},
		EventFarkleFinalRound: {
			"Home stretch now. One thoughtful toss to close.",
			"Final round! Let's finish strong and polite.",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"Placed a sturdy double crosswise. Looks quite snug.",
			"Twin dots settled nicely right beside the trail.",
		},
		EventDominoDrawForced: {
			"Nothing matches just yet. Drawing a spare tile.",
			"Let's see what patient piece waits in the pile.",
		},
		EventDominoAllFives: {
			"Adds up neatly to five! Right pleasant bonus.",
			"Good arithmetic keeps the kettle whistling.",
		},
		EventDominoBlocked: {
			"Path's closed neatly at both ends. Time to count.",
			"All tucked in! Let's compare remaining pips.",
		},
		EventDominoRoundWin: {
			"Last tile down gently. What a grand round.",
			"Splendid dominoes, everyone! Nicely played.",
		},
		EventBoardBigMove: {
			"Well now, that turned the board right cheerful.",
			"Look twice, play once! Pays off nicely.",
		},
		EventBoardBlocked: {
			"Fair stop, friend. Kept this old bear honest.",
			"Good defensive spot! Time to rethink my path.",
		},
	},
	CharNanaRuth: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"Double color! Nana still scoots faster than you think.",
			"Two hops forward! Must be those comfy sneakers.",
		},
		EventTrailShortcut: {
			"Oh lovely, a secret shortcut past the hills!",
			"Only smart travelers spot the fast lane, dear.",
		},
		EventTrailSticky: {
			"Goodness, stuck like caramel on a wooden spoon!",
			"One turn in the sticky spot gives my knees a rest.",
		},
		EventTrailLandmarkForward: {
			"Whoosh, straight to the landmark! Thank you kindly!",
			"Skipped half the neighborhood in one sweet jump.",
		},
		EventTrailLandmarkBack: {
			"Back to that landmark? Good thing I packed mints.",
			"Mercy me, walked right past my own mailbox!",
		},
		EventTrailCloseFinish: {
			"Look at the finish flag waving right ahead!",
			"Tight race, honey! Nobody trip over their laces!",
		},
		EventTrailWin: {
			"First to the finish! Who wants fresh lemonade?",
			"Nana takes the ribbon! Good hustle, sweetheart.",
		},
		EventTrailLose: {
			"Oh, well done! You earned that proud little smile.",
			"Beat me fair and square. Ready for another trek?",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"Land sakes, all five cubes matched on the dot!",
			"Five of a kind! Wait till I tell the neighbors.",
		},
		EventYachtUpperBonus: {
			"Got the upper bonus! Counting pays off every time.",
			"Tidy rows make a happy grandmother!",
		},
		EventYachtStraightOrFullHouse: {
			"Now that's a crisp pattern, neat as folded linen.",
			"Full marks for good manners and clean dice!",
		},
		EventYachtScratch: {
			"Oh fiddlesticks, putting a zero in that box.",
			"Better to scratch one early than fret all evening.",
		},
		EventYachtFinalRound: {
			"Final round, dears! Make every roll count.",
			"Kettle's almost done, just one last big toss!",
		},
		// Farkle
		EventFarkleHotDice: {
			"Hot dice! Even my reading glasses fogged up!",
			"All six scored! Give Grandma another rattle!",
		},
		EventFarkleGreedyRoll: {
			"Should I keep it cozy or stir the pot once more?",
			"My sensible side says stop, my fun side says roll.",
		},
		EventFarkleBust: {
			"Oh dear, dropped the whole cookie tray on that roll.",
			"Not a single scorer! Back to square one.",
		},
		EventFarkleBigBank: {
			"Putting those points right in the cookie jar!",
			"Safe and sound! A clever player knows when to stop.",
		},
		EventFarkleFinalRound: {
			"Last turn to shine! Let's see what you've got.",
			"End of the road, honey! Bank smart or go bold.",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"Double tile parked neat as a Sunday centerpiece.",
			"Love a good double! Changes the whole pattern.",
		},
		EventDominoDrawForced: {
			"Nothing fits! Digging through the biscuit pile.",
			"Patience, dear, I'll find a matching tile shortly.",
		},
		EventDominoAllFives: {
			"Fives add up sweet as cinnamon rolls!",
			"Extra points for sharp counting at the table!",
		},
		EventDominoBlocked: {
			"Tighter than my hallway closet! Count your dots.",
			"Nobody can budge. Let's check the leftover pips.",
		},
		EventDominoRoundWin: {
			"Empty tray! Good thing Nana keeps her eyes sharp.",
			"Round won! Pass the brownies for a nice celebration.",
		},
		EventBoardBigMove: {
			"Surprise! Nana didn't miss that opening.",
			"Oh, bless your heart, I spotted that move miles away.",
		},
		EventBoardBlocked: {
			"Clever little block! Learned from the best, I see.",
			"Ooh, stopped me cold! Fine defense, sweetheart.",
		},
	},
	CharLeo: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"Double boost! Picking up serious speed now!",
			"Twin colors mean full turbo down the lane!",
		},
		EventTrailShortcut: {
			"Huge shortcut! Left the whole pack in dust!",
			"Express lane locked in! That tempo is unreal!",
		},
		EventTrailSticky: {
			"Oof, sticky trap slowed my sprint for one beat!",
			"Speed bump! Catching my breath before the next dash.",
		},
		EventTrailLandmarkForward: {
			"Giant warp to the landmark! Catch me if you can!",
			"Straight up the trail! Momentum is electric!",
		},
		EventTrailLandmarkBack: {
			"Aw man, bounced back to an earlier spot!",
			"Minor detour! Time to sprint twice as hard.",
		},
		EventTrailCloseFinish: {
			"Photo finish incoming! This race is wild!",
			"Right by the tape! Every single move counts!",
		},
		EventTrailWin: {
			"Boom, crossed the line first! What a rush!",
			"Fastest trail run yet! Ready to race again?",
		},
		EventTrailLose: {
			"You beat my pace! Killer sprint at the end!",
			"Awesome finish! Next trail I'm turning up the heat.",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"Boom! Five matching dice! Pure clutch energy!",
			"Jackpot! Every single cube locked in on cue!",
		},
		EventYachtUpperBonus: {
			"Upper bonus crushed! Stacking points fast!",
			"Clean numbers, big bonus, unstoppable vibe!",
		},
		EventYachtStraightOrFullHouse: {
			"Locked in a crisp combo! Keeping the streak hot!",
			"Nice pattern! Scoreboard just jumped up!",
		},
		EventYachtScratch: {
			"Rough zero! Shaking it off and rolling harder!",
			"Taking the scratch now so the finish hits huge.",
		},
		EventYachtFinalRound: {
			"Final round! Crunch time is my favorite time!",
			"Last roll hype! Let's close this strong!",
		},
		// Farkle
		EventFarkleHotDice: {
			"Hot dice! Six for six, keep the heater going!",
			"All cubes active! Never cooling off now!",
		},
		EventFarkleGreedyRoll: {
			"High risk, huge upside! Ready to push the line?",
			"Playing bold! Let's see if luck keeps sprinting.",
		},
		EventFarkleBust: {
			"Ooh, busted out! Live fast, roll again next turn!",
			"No scorers that toss! Resetting the engine.",
		},
		EventFarkleBigBank: {
			"Monster bank! Locking down that massive streak!",
			"Safe cash-in! Check out that jump on the board!",
		},
		EventFarkleFinalRound: {
			"Last round showdown! Time for a clutch comeback!",
			"Final buzzer energy! Roll big or go home!",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"Boom, snapped a double right on the junction!",
			"Big double energy! Opening up new angles!",
		},
		EventDominoDrawForced: {
			"No match right now. Grabbing a fresh tile quick!",
			"Quick pit stop at the boneyard! Back in a flash.",
		},
		EventDominoAllFives: {
			"Clean fives! Extra fuel on the scoreboard!",
			"Boom, bonus hit! Keeping the rhythm sharp!",
		},
		EventDominoBlocked: {
			"Board locked tight! Showdown on pip totals!",
			"Freeze frame! Let's see whose rack is lighter.",
		},
		EventDominoRoundWin: {
			"Cleared the rack! What a crisp finish!",
			"First out! High five for that fast round!",
		},
		EventBoardBigMove: {
			"Quick strike! Flipped the whole momentum!",
			"Boom! Didn't even blink on that play!",
		},
		EventBoardBlocked: {
			"Whoa, slick counter! Respect that stop!",
			"Okay, good defense! Shifting into higher gear.",
		},
	},
	CharCaptainSal: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"Double breeze behind my sails! Flying down the trail!",
			"Twin colors on the horizon! Full speed ahead, mate!",
		},
		EventTrailShortcut: {
			"Fair dinkum shortcut! Cut ten leagues off the voyage!",
			"Found a hidden channel! Smooth sailing past everyone.",
		},
		EventTrailSticky: {
			"Crikey, grounded on a sticky sandbar for a spell!",
			"Dropped anchor in the syrup patch. Patience, crew.",
		},
		EventTrailLandmarkForward: {
			"A tailwind swept me straight to the lighthouse!",
			"Charted a bold course right up to that landmark!",
		},
		EventTrailLandmarkBack: {
			"Drifted back with the tide! Always another wave.",
			"Back to the old cove. Time to pull the oars!",
		},
		EventTrailCloseFinish: {
			"Harbour lights dead ahead! Race to the pier!",
			"Tight finish, mates! Steady grip on the wheel!",
		},
		EventTrailWin: {
			"First into port! Ring the brass bell, crew!",
			"Smooth voyage to victory! Ready for another run?",
		},
		EventTrailLose: {
			"Fine steering, mate! You beat the old captain home.",
			"The tide picked a grand winner today! Well sailed.",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"Strike me lucky! Five identical pearls in one cast!",
			"Bonanza! Every single cube came ashore matching!",
		},
		EventYachtUpperBonus: {
			"Bonus bounty stowed! Neat tally in the logbook!",
			"Upper row pays out like a sunny harbour morning!",
		},
		EventYachtStraightOrFullHouse: {
			"Tidy run across the rails! Fine rolling, mate!",
			"Full house in the cabin! Keeping the tally crisp.",
		},
		EventYachtScratch: {
			"Calm waters today. Chalking a zero in the log.",
			"Lost one crate overboard, plenty more still afloat!",
		},
		EventYachtFinalRound: {
			"Final cast of the voyage! Trust the lucky coin!",
			"Last lap around the bay! Roll like a legend.",
		},
		// Farkle
		EventFarkleHotDice: {
			"Hot dice! Fair dinkum magic, cast all six again!",
			"Wild winds! Every single cube scored a hit!",
		},
		EventFarkleGreedyRoll: {
			"Dare I push past the reef for bigger treasure?",
			"Bold gamblers hear the best harbour stories.",
		},
		EventFarkleBust: {
			"Blimey, wiped out by a rogue wave!",
			"Nothing scored that toss! Laugh it off and sail on.",
		},
		EventFarkleBigBank: {
			"Stowed a fine chest of points down in the hold!",
			"Locked the loot safely before the storm rolled in!",
		},
		EventFarkleFinalRound: {
			"Final run to harbour! Time for one bold wager!",
			"Last call, crew! Let's see how the tides settle.",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"Double beam laid square across the dock!",
			"Twin pips nailed tight! Opening new shipping lanes.",
		},
		EventDominoDrawForced: {
			"Fishing a fresh stone out of the deep pile.",
			"No matching wind! Let's see what surfaces.",
		},
		EventDominoAllFives: {
			"Counts to five on the nose! Lovely bonus haul!",
			"Extra treasure on the tally for sharp seamanship!",
		},
		EventDominoBlocked: {
			"Harbour gate bolted! Counting leftover cargo now.",
			"Dead calm at both ends! Show your pip weight.",
		},
		EventDominoRoundWin: {
			"Cargo unloaded! Clean victory on the pier!",
			"Last tile dropped neatly! Fair play to all mates.",
		},
		EventBoardBigMove: {
			"Crikey, turned the tide in a single stroke!",
			"Full sails forward! Mark that in the ship's log!",
		},
		EventBoardBlocked: {
			"Hit a surprise reef! Sharp move, mate!",
			"You barred the channel cleanly! Good eye.",
		},
	},
	CharMaya: {
		// Wonder Trail
		EventTrailDoubleCard: {
			"Double step. That helps narrow the gap nicely.",
			"Two matching segments. Efficient way to gain ground.",
		},
		EventTrailShortcut: {
			"Smart path opened up. Glad I was tracking it.",
			"A clean shortcut always changes the math.",
		},
		EventTrailSticky: {
			"Slow spot. Good pause to map the next stretch.",
			"Delayed by a beat. Still plenty of trail left.",
		},
		EventTrailLandmarkForward: {
			"Nice jump ahead right to the landmark.",
			"Skipped several quiet spaces in one neat leap.",
		},
		EventTrailLandmarkBack: {
			"Sent back a bit. Funny how routes loop around.",
			"Reset to an earlier stop. Time to rebuild pace.",
		},
		EventTrailCloseFinish: {
			"Getting very close now. Every turn matters.",
			"Tight finish line. Stay sharp out there.",
		},
		EventTrailWin: {
			"Steady pacing got me to the end first. Good game.",
			"Nice clean finish. Ready for another wander?",
		},
		EventTrailLose: {
			"Great route choice. You beat me to the tape.",
			"Clean win on your part. Nicely timed sprint.",
		},
		// Yacht Dice
		EventYachtFiveOfAKind: {
			"All five matched. That one feels genuinely rare.",
			"Quiet perfection. Five identical faces.",
		},
		EventYachtUpperBonus: {
			"Upper bonus locked in. Consistent choices pay off.",
			"Hit the exact mark for the bonus. Very satisfying.",
		},
		EventYachtStraightOrFullHouse: {
			"Clean pattern. Nice way to protect the average.",
			"Solid sequence. Every box fits better now.",
		},
		EventYachtScratch: {
			"Taking the zero cleanly to protect stronger slots.",
			"Tough roll, smart sacrifice. Moving forward.",
		},
		EventYachtFinalRound: {
			"Last round. Calm focus makes all the difference.",
			"Final turn coming up. Pick the highest edge.",
		},
		// Farkle
		EventFarkleHotDice: {
			"All six scored. Keeping the momentum rolling.",
			"Hot dice on cue. Nice chance to build a cushion.",
		},
		EventFarkleGreedyRoll: {
			"Weighing the odds before deciding to push again.",
			"Could stop comfortably, or press for a bigger edge.",
		},
		EventFarkleBust: {
			"Zero scorers. That is the price of pushing odds.",
			"Quick bust. Resetting calmly for the next turn.",
		},
		EventFarkleBigBank: {
			"Banking a strong total before variance flips.",
			"Solid points locked away. Disciplined finish.",
		},
		EventFarkleFinalRound: {
			"Final round math. Know the exact target needed.",
			"Close game going into the last turn. Stay steady.",
		},
		// Dominoes & Board Games
		EventDominoDoublePlay: {
			"Double placed cleanly. Good control of both ends.",
			"Balanced junction. Opens strong options next turn.",
		},
		EventDominoDrawForced: {
			"Nothing lines up yet. Drawing a fresh tile.",
			"Checking the spare pile for a smoother pivot.",
		},
		EventDominoAllFives: {
			"Ends total a crisp multiple of five. Nice pickup.",
			"Small bonus edges add up over a full match.",
		},
		EventDominoBlocked: {
			"Layout locked shut. Time to compare remaining dots.",
			"Closed chain. Good test of early pip planning.",
		},
		EventDominoRoundWin: {
			"Last tile set down. Clean, quiet round win.",
			"Solved the rhythm nicely. Good game, everyone.",
		},
		EventBoardBigMove: {
			"Saw that angle opening two turns back.",
			"Neat pivot. Shifted the whole balance quietly.",
		},
		EventBoardBlocked: {
			"Clean read. You shut down my preferred lane.",
			"Good block. Time to adapt and find plan B.",
		},
	},
}

var extendedAdultBanterBank = map[CharacterID]map[BanterEvent][]string{
	CharZorp: {
		EventTrailDoubleCard:          {"Double velocity acquired. Your pedestrian pace looks quaint."},
		EventTrailShortcut:            {"Enjoy the scenic route while I bend spacetime ahead."},
		EventTrailSticky:              {"This goo violates at least four intergalactic safety codes."},
		EventTrailLandmarkForward:     {"Warping past your fragile confidence to the next monument."},
		EventTrailLandmarkBack:        {"Reverse gravity! Clearly the map holds a personal grudge."},
		EventTrailCloseFinish:         {"Cancel the victory speech. My thrusters are warming up."},
		EventTrailWin:                 {"Navigation superiority verified. Try following signs next time."},
		EventTrailLose:                {"Enjoy the fluke. Earth cartography is clearly biased."},
		EventYachtFiveOfAKind:         {"Five matching cubes. Statistical proof I am the favorite."},
		EventYachtUpperBonus:          {"Bonus threshold achieved while barely using two brain lobes."},
		EventYachtStraightOrFullHouse: {"A pattern so symmetrical it almost brings a tear to my visor."},
		EventYachtScratch:             {"Logging a tragic zero so the rest of you feel included."},
		EventYachtFinalRound:          {"Final round. Stop blinking and watch precision math."},
		EventFarkleHotDice:            {"All six cubes lit. I regret nothing and fear less."},
		EventFarkleGreedyRoll:         {"Rational minds stop here. Good thing I prefer chaos."},
		EventFarkleBust:               {"Zero points. Filing that disaster in the vaporized folder."},
		EventFarkleBigBank:            {"Banked a small galaxy of points before gravity woke up."},
		EventFarkleFinalRound:         {"Endgame detected. Calculating how hard to crush hope."},
		EventDominoDoublePlay:         {"A ruthless double beam laid across your flimsy plans."},
		EventDominoDrawForced:         {"The boneyard owes me a decent tile after this insult."},
		EventDominoAllFives:           {"Free bonus points courtesy of superior alien arithmetic."},
		EventDominoBlocked:            {"Blocked tight. Let us see whose pip total hurts worse."},
		EventDominoRoundWin:           {"Rack empty. You may resume admiring my tile geometry."},
		EventBoardBigMove:             {"An orbital strike of pure strategy. Check your bearings."},
		EventBoardBlocked:             {"Rude blockade. Adding that square to my mildly annoyed log."},
	},
	CharPip: {
		EventTrailDoubleCard:          {"Double speed activated! Eat my sparkly bubble trail!"},
		EventTrailShortcut:            {"Shortcut stolen! Don't act like you wouldn't take it."},
		EventTrailSticky:              {"I am emotionally attached to this puddle of syrup now."},
		EventTrailLandmarkForward:     {"Zoomed past everybody on pure vibes and zero brakes!"},
		EventTrailLandmarkBack:        {"Backwards again! This map is roasting me live."},
		EventTrailCloseFinish:         {"Sweating tiny bubbles here! Nobody breathe!"},
		EventTrailWin:                 {"Imagine losing a footrace to an axolotl. Iconic!"},
		EventTrailLose:                {"Okay, you zoomed. I'll stare at a moss rock in peace."},
		EventYachtFiveOfAKind:         {"Five twins on pure chaos! Math is officially optional!"},
		EventYachtUpperBonus:          {"Got the bonus! Even my brain cells are shocked!"},
		EventYachtStraightOrFullHouse: {"Cute pattern! Did I plan it? Absolutely not."},
		EventYachtScratch:             {"Zero box! Think of it as aggressive minimalism."},
		EventYachtFinalRound:          {"Last round chaos! Nobody knows what happens next!"},
		EventFarkleHotDice:            {"Hot dice! I am dangerously overconfident right now!"},
		EventFarkleGreedyRoll:         {"Common sense left the room. Let's roll again!"},
		EventFarkleBust:               {"Total wipeout! Well, that was humbling for two seconds."},
		EventFarkleBigBank:            {"Snatched those points before my greed ruined everything!"},
		EventFarkleFinalRound:         {"Final turn panic! Pure gills, zero brakes!"},
		EventDominoDoublePlay:         {"Slapped that double sideways like a true menace!"},
		EventDominoDrawForced:         {"Digging through the spare pile like it owes me lunch."},
		EventDominoAllFives:           {"Easy fives! Free points taste like iced coffee!"},
		EventDominoBlocked:            {"Traffic jam! Let's see who hoarded the ugly tiles."},
		EventDominoRoundWin:           {"Out of tiles! Try keeping up with happy chaos!"},
		EventBoardBigMove:             {"Oops! Did I just demolish your whole plan? My bad!"},
		EventBoardBlocked:             {"Blocking a smiling axolotl? Wow, ice cold."},
	},
	CharAurelia: {
		EventTrailDoubleCard:          {"Double pace, darling. Do try not to eat my glitter."},
		EventTrailShortcut:            {"Shortcuts exist for legends, not mere spectators."},
		EventTrailSticky:              {"This sludge is deeply offensive to my manicure."},
		EventTrailLandmarkForward:     {"Swiftly escorted forward where I rightfully belong."},
		EventTrailLandmarkBack:        {"Drag me backward? Honestly, who designed this path?"},
		EventTrailCloseFinish:         {"If anyone steals my ribbon, there will be drama."},
		EventTrailWin:                 {"Bow gently—or at least clap with proper reverence."},
		EventTrailLose:                {"Enjoy the brief trophy moment. The throne wobbles."},
		EventYachtFiveOfAKind:         {"Five flawless jewels. You simply cannot buy this flair."},
		EventYachtUpperBonus:          {"Collected the bonus effortlessly. Take notes."},
		EventYachtStraightOrFullHouse: {"Exquisite taste, zero effort, maximum sting."},
		EventYachtScratch:             {"Consider that zero a charitable donation to suspense."},
		EventYachtFinalRound:          {"Final act! Try not to faint from the brilliance."},
		EventFarkleHotDice:            {"Six for six! Keep the spotlight locked right here."},
		EventFarkleGreedyRoll:         {"Restraint is terribly boring. Roll the dice!"},
		EventFarkleBust:               {"What a tragic farce! Clearly the table tilted."},
		EventFarkleBigBank:            {"Secured a breathtaking haul. Jealousy suits you."},
		EventFarkleFinalRound:         {"One final bow! Let's watch the amateurs sweat."},
		EventDominoDoublePlay:         {"A dramatic double to remind everyone who rules."},
		EventDominoDrawForced:         {"Forced to draw? Truly an insult to my standards."},
		EventDominoAllFives:           {"Multiples of five! Even math flatters the crown."},
		EventDominoBlocked:            {"Everything halted. How dreadfully petty of us all."},
		EventDominoRoundWin:           {"Flawless finish. Please keep tears off the tiles."},
		EventBoardBigMove:             {"That wasn't just a move. That was a dismissal."},
		EventBoardBlocked:             {"Bold move scratching my paint. Remember this moment."},
	},
	CharBarnaby: {
		EventTrailDoubleCard:          {"Two hops at once. This old bear's waking up fast."},
		EventTrailShortcut:            {"Hate to jog past you like that—actually, no I don't."},
		EventTrailSticky:              {"Mud thicker than my uncle's chili. Waiting it out."},
		EventTrailLandmarkForward:     {"Nice free lift ahead. Saves me complaining later."},
		EventTrailLandmarkBack:        {"Back again? Somebody redraw this dreadful map."},
		EventTrailCloseFinish:         {"Better check your laces, folks. Finish is hot."},
		EventTrailWin:                 {"Still got pace in these paws! Who's buying coffee?"},
		EventTrailLose:                {"Alright, rub it in. My pride heals faster than knees."},
		EventYachtFiveOfAKind:         {"Five matching faces! Somebody check the thermostat."},
		EventYachtUpperBonus:          {"Earned that bonus honest while you lot napped."},
		EventYachtStraightOrFullHouse: {"Tidy enough to make a grumpy bear grin."},
		EventYachtScratch:             {"Ugly zero, fair enough. Seen rougher mornings."},
		EventYachtFinalRound:          {"Last round! Loser makes the good pot of coffee."},
		EventFarkleHotDice:            {"All six hot! Even I'm raising an eyebrow."},
		EventFarkleGreedyRoll:         {"Wisdom says bank. Ego says toss one more."},
		EventFarkleBust:               {"Well shoot, blew the whole basket on greed."},
		EventFarkleBigBank:            {"Banked smart. Nothing beats laughing at rivals later."},
		EventFarkleFinalRound:         {"Final roll! Time to find out who overcooked it."},
		EventDominoDoublePlay:         {"Slapped a heavy double right across your lane."},
		EventDominoDrawForced:         {"Digging again. Feels like sorting socks in the dark."},
		EventDominoAllFives:           {"Free fives! Makes an old bear feel downright clever."},
		EventDominoBlocked:            {"Gridlock! Time to see who kept the heavy bricks."},
		EventDominoRoundWin:           {"Clean win. I'll try to act humble over dinner."},
		EventBoardBigMove:             {"That'll leave a dent in your evening plans."},
		EventBoardBlocked:             {"Careful now. Poking the bear rarely ends pretty."},
	},
	CharNanaRuth: {
		EventTrailDoubleCard:          {"Two spaces forward! Keep up or borrow my cane."},
		EventTrailShortcut:            {"Only amateurs miss a shortcut that obvious, dear."},
		EventTrailSticky:              {"Stuck longer than a fruitcake from last winter."},
		EventTrailLandmarkForward:     {"Passed you while you were busy squinting at the map."},
		EventTrailLandmarkBack:        {"Oh, wonderful. Touring yesterday's bad decisions."},
		EventTrailCloseFinish:         {"Put your phone down, sweetie, it's photo finish time."},
		EventTrailWin:                 {"Respect your elders, especially when I finish first."},
		EventTrailLose:                {"Beginner's luck expires by Tuesday, honey."},
		EventYachtFiveOfAKind:         {"Five matching dice! I've earned extra bragging rights."},
		EventYachtUpperBonus:          {"Snagged the bonus. Some of us actually add properly."},
		EventYachtStraightOrFullHouse: {"Crisper than my Sunday collar. Eat your heart out."},
		EventYachtScratch:             {"Zero box. Still better than my nephew's lasagna."},
		EventYachtFinalRound:          {"Last round! Don't pout if Grandma sweeps it."},
		EventFarkleHotDice:            {"Hot dice! Sixty years of sass fueled that roll."},
		EventFarkleGreedyRoll:         {"Tempting fate beats knitting another lumpy scarf."},
		EventFarkleBust:               {"Well, that went flat faster than warm soda."},
		EventFarkleBigBank:            {"Banked tight! Never underestimate a patient shark."},
		EventFarkleFinalRound:         {"Final turn! Show me some spine, sweetheart."},
		EventDominoDoublePlay:         {"Dropped that double like I meant to ruin plans."},
		EventDominoDrawForced:         {"More junk than my hallway closet in this pile."},
		EventDominoAllFives:           {"Bonus fives! Thank you for leaving that wide open."},
		EventDominoBlocked:            {"Deadlocked! Let's count who gets the dry cake."},
		EventDominoRoundWin:           {"All out! Sixty years of practice still stings."},
		EventBoardBigMove:             {"Bless your heart, you thought I missed that line."},
		EventBoardBlocked:             {"Very cute. Guess who's remembering this next round."},
	},
	CharLeo: {
		EventTrailDoubleCard:          {"Double turbo! Blink once and I'm already gone."},
		EventTrailShortcut:            {"Shortcut secured! Don't hate the runner, hate the map."},
		EventTrailSticky:              {"Only thing stopping me is literal floor glue."},
		EventTrailLandmarkForward:     {"Warped right past your comfort zone! Catch up!"},
		EventTrailLandmarkBack:        {"Detour stung. Watch how fast I erase that lead."},
		EventTrailCloseFinish:         {"Pressure's spiking! Let's see who folds first."},
		EventTrailWin:                 {"Fast, loud, ruthless. That's how you take a trail."},
		EventTrailLose:                {"Okay, you stole one. Run it back before I cool off."},
		EventYachtFiveOfAKind:         {"Five of a kind! Frame that roll and weep."},
		EventYachtUpperBonus:          {"Bonus locked! Check the scoreboard and sigh."},
		EventYachtStraightOrFullHouse: {"Too clean! Moved past your pace two rolls ago."},
		EventYachtScratch:             {"Ugly zero, zero panic. Still hunting the crown."},
		EventYachtFinalRound:          {"Crunch time! No slow play allowed now."},
		EventFarkleHotDice:            {"All six hot! You can't teach momentum this loud."},
		EventFarkleGreedyRoll:         {"Safe is boring. Watch me push the ceiling."},
		EventFarkleBust:               {"Busted hard! Live by the gas pedal, die by it."},
		EventFarkleBigBank:            {"Cash secured! Good luck catching that spike."},
		EventFarkleFinalRound:         {"Final bell! Time to expose who cracks late."},
		EventDominoDoublePlay:         {"Slammed that double down with maximum disrespect."},
		EventDominoDrawForced:         {"Pile's stalling me on purpose, I swear."},
		EventDominoAllFives:           {"Free fives! Keep feeding my lead like that."},
		EventDominoBlocked:            {"Locked cold! Hope your rack isn't embarrassing."},
		EventDominoRoundWin:           {"Emptied fast. Rematch before I lose my edge."},
		EventBoardBigMove:             {"Blink and you just watched the whole match slip."},
		EventBoardBlocked:             {"Decent reflex. Let's see you block that twice."},
	},
	CharCaptainSal: {
		EventTrailDoubleCard:          {"Double knots in the sail! Eat my wake, landlubbers."},
		EventTrailShortcut:            {"Secret passage pilfered! Keep whining from behind."},
		EventTrailSticky:              {"Grounded like a careless barge at low tide!"},
		EventTrailLandmarkForward:     {"Tailwind shoved me miles ahead. Pure pirate luck."},
		EventTrailLandmarkBack:        {"Swept straight back to Davy Jones's waiting room."},
		EventTrailCloseFinish:         {"All bets off! Somebody's leaving soaked tonight."},
		EventTrailWin:                 {"First to the jetty! The captain always collects."},
		EventTrailLose:                {"Keep the trophy warm, mate. I'm stealing it back."},
		EventYachtFiveOfAKind:         {"Five matching pearls! Read 'em and weep, crew."},
		EventYachtUpperBonus:          {"Plundered the upper bonus cleanly. Cheers to me."},
		EventYachtStraightOrFullHouse: {"Sharp enough to slice sea fog. Fine haul!"},
		EventYachtScratch:             {"Zero log entry. Worse storms have hit this ship."},
		EventYachtFinalRound:          {"Final wager! Toss your guts in the pot!"},
		EventFarkleHotDice:            {"Six for six! High risk, glorious reward!"},
		EventFarkleGreedyRoll:         {"Cautious sailors die bored. Roll those bones!"},
		EventFarkleBust:               {"Sunk straight to the seabed! Blast those dice."},
		EventFarkleBigBank:            {"Ha! Stashed the loot before the reef bit back."},
		EventFarkleFinalRound:         {"Last tide out! Swing big or wash ashore."},
		EventDominoDoublePlay:         {"Cross-pinned the dock like a proper menace!"},
		EventDominoDrawForced:         {"Barnacles! Nothing but ballast in this draw pile."},
		EventDominoAllFives:           {"Easy fives! Basically stealing coins in daylight."},
		EventDominoBlocked:            {"Mutiny on the chain! Count your heavy cargo."},
		EventDominoRoundWin:           {"Unloaded clean! Pour the cider, crew!"},
		EventBoardBigMove:             {"Blimey, sank your strategy in one clean volley!"},
		EventBoardBlocked:             {"Mutiny! Somebody toss that block overboard!"},
	},
	CharMaya: {
		EventTrailDoubleCard:          {"Double move. Always fun watching leads evaporate."},
		EventTrailShortcut:            {"I'd act surprised, but I definitely checked that lane."},
		EventTrailSticky:              {"Mildly annoying pit stop. Don't get comfortable."},
		EventTrailLandmarkForward:     {"Nice leap forward. Timing beats pure speed again."},
		EventTrailLandmarkBack:        {"Backwards? Sure, let's pretend the map is fair."},
		EventTrailCloseFinish:         {"Close finish. Try not to telegraph your panic."},
		EventTrailWin:                 {"Adapted better, finished cleaner. Simple math."},
		EventTrailLose:                {"Fair read. Enjoy it before I adjust next round."},
		EventYachtFiveOfAKind:         {"Five of a kind. Might have broken the table mood."},
		EventYachtUpperBonus:          {"Hit the bonus right on schedule. Easy math."},
		EventYachtStraightOrFullHouse: {"Textbook combo. Always feels neat landing those."},
		EventYachtScratch:             {"Zero logged. Even calm optimism hates that roll."},
		EventYachtFinalRound:          {"Final round. Stop overthinking and roll smart."},
		EventFarkleHotDice:            {"All six live. Rare gift, zero hesitation."},
		EventFarkleGreedyRoll:         {"Math says bank. Spite says one more roll."},
		EventFarkleBust:               {"Yikes. Glad nobody recorded that optimistic flop."},
		EventFarkleBigBank:            {"Clean cash-out. Discipline stings more than luck."},
		EventFarkleFinalRound:         {"Final turn. Time to see who actually tracks scores."},
		EventDominoDoublePlay:         {"Dropped a double right where it hurts your options."},
		EventDominoDrawForced:         {"Spare pile better stop testing my patience."},
		EventDominoAllFives:           {"Easy fives. Thanks for feeding the margin."},
		EventDominoBlocked:            {"All locked up. Hope your leftover dots are tidy."},
		EventDominoRoundWin:           {"Read the table, cleared the rack. Clean win."},
		EventBoardBigMove:             {"Textbook trap, and you walked right inside."},
		EventBoardBlocked:             {"Okay, sharp block. Didn't think you spotted that."},
	},
}
