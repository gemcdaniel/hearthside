// Package dominoes implements the pure-Go Double-6 Dominoes rules engine
// supporting 2–4 players, Draw, Block, and All Fives modes, 3 CPU tiers,
// and strict hidden-hand + boneyard isolation for multiplayer.
package dominoes

import (
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// EngineVersion identifies the Hearthside Dominoes rules engine build.
const EngineVersion = "3.3.0-dominoes"

// Version returns the semantic version string of the Dominoes engine.
func Version() string {
	return EngineVersion
}

// Mode identifies the Dominoes rules variant.
const (
	ModeDraw     = "draw"
	ModeBlock    = "block"
	ModeAllFives = "all_fives"
)

// Phase identifies the current game lifecycle phase.
const (
	PhasePlaying   = "playing"
	PhaseRoundOver = "round_over"
	PhaseFinished  = "finished"
)

// Action types accepted by ApplyAction.
const (
	ActionPlay      = "play"
	ActionDraw      = "draw"
	ActionPass      = "pass"
	ActionNextRound = "next_round"
)

// Chain end identifiers.
const (
	EndLeft  = "left"
	EndRight = "right"
)

// Tile represents a single Double-6 domino tile (Low <= High, 0..6).
type Tile struct {
	ID   string `json:"id"`
	Low  int    `json:"low"`
	High int    `json:"high"`
}

// IsDouble reports whether both halves of the tile show the same pip value.
func (t Tile) IsDouble() bool {
	return t.Low == t.High
}

// PipTotal returns the sum of both halves of the tile.
func (t Tile) PipTotal() int {
	return t.Low + t.High
}

// Matches reports whether either half of the tile equals pip.
func (t Tile) Matches(pip int) bool {
	return t.Low == pip || t.High == pip
}

// PlacedTile represents a domino oriented inside the ordered table chain.
type PlacedTile struct {
	Tile         Tile `json:"tile"`
	LeftPip      int  `json:"leftPip"`
	RightPip     int  `json:"rightPip"`
	IsDouble     bool `json:"isDouble"`
	ExposedValue int  `json:"exposedValue"`
	PlayedBy     int  `json:"playedBy"`
}

// Options configures a Dominoes match.
type Options struct {
	Mode        string `json:"mode"`
	TargetScore int    `json:"targetScore"`
}

// DefaultOptions returns standard Draw mode to 100 points.
func DefaultOptions() Options {
	return Options{
		Mode:        ModeDraw,
		TargetScore: 100,
	}
}

// NormalizeOptions validates and clamps Dominoes options.
func NormalizeOptions(opts Options) Options {
	switch opts.Mode {
	case ModeDraw, ModeBlock, ModeAllFives:
	default:
		opts.Mode = ModeDraw
	}
	switch opts.TargetScore {
	case 0, 100, 150:
	default:
		opts.TargetScore = 100
	}
	return opts
}

// Action describes a player or bot move.
type Action struct {
	Type   string `json:"type"`
	TileID string `json:"tileId,omitempty"`
	End    string `json:"end,omitempty"`
}

// LegalPlay describes one playable tile in the active player's hand and valid ends.
type LegalPlay struct {
	TileID string   `json:"tileId"`
	Ends   []string `json:"ends"`
}

// LastMove records the most recent table action for UI feedback and banter.
type LastMove struct {
	SeatIndex  int    `json:"seatIndex"`
	Type       string `json:"type"`
	TileID     string `json:"tileId,omitempty"`
	End        string `json:"end,omitempty"`
	Points     int    `json:"points,omitempty"`
	IsDouble   bool   `json:"isDouble,omitempty"`
	OpenEndSum int    `json:"openEndSum,omitempty"`
}

// GameState holds the complete authoritative state of a Dominoes match.
// Hands and Boneyard are strictly redacted inside SnapshotForSeat.
type GameState struct {
	Seed              uint64           `json:"seed"`
	Options           Options          `json:"options"`
	Seats             []cards.Seat     `json:"seats"`
	Phase             string           `json:"phase"`
	RoundNumber       int              `json:"roundNumber"`
	Turn              int              `json:"turn"`
	OpeningSeat       int              `json:"openingSeat"`
	Hands             [][]Tile         `json:"hands"`
	Boneyard          []Tile           `json:"boneyard"`
	Chain             []PlacedTile     `json:"chain"`
	LeftEnd           int              `json:"leftEnd"`
	RightEnd          int              `json:"rightEnd"`
	ConsecutivePasses int              `json:"consecutivePasses"`
	Scores            []int            `json:"scores"`
	RoundPoints       int              `json:"roundPoints"`
	RoundWinner       int              `json:"roundWinner"`
	RoundTied         bool             `json:"roundTied"`
	RoundReason       string           `json:"roundReason,omitempty"`
	WinnerSeat        int              `json:"winnerSeat"`
	IsTie             bool             `json:"isTie"`
	MoveCount         int              `json:"moveCount"`
	LastMove          *LastMove        `json:"lastMove,omitempty"`
	LastBanner        string           `json:"lastBanner,omitempty"`
	Highlights        []map[string]int `json:"highlights"`
	BlockedSuits      [][]bool         `json:"blockedSuits"`
	BanterEvent       string           `json:"banterEvent,omitempty"`
}

// SeatSnapshot is the strict per-seat view safe to broadcast over WebSocket.
// Opponent tiles and Boneyard contents are NEVER exposed while Phase == "playing".
type SeatSnapshot struct {
	ViewerSeat    int              `json:"viewerSeat"`
	Seed          uint64           `json:"seed"`
	Options       Options          `json:"options"`
	Seats         []cards.Seat     `json:"seats"`
	Phase         string           `json:"phase"`
	RoundNumber   int              `json:"roundNumber"`
	Turn          int              `json:"turn"`
	OpeningSeat   int              `json:"openingSeat"`
	MyHand        []Tile           `json:"myHand"`
	HandCounts    []int            `json:"handCounts"`
	BoneyardCount int              `json:"boneyardCount"`
	Chain         []PlacedTile     `json:"chain"`
	LeftEnd       int              `json:"leftEnd"`
	RightEnd      int              `json:"rightEnd"`
	OpenEndSum    int              `json:"openEndSum"`
	LegalPlays    []LegalPlay      `json:"legalPlays"`
	CanDraw       bool             `json:"canDraw"`
	CanPass       bool             `json:"canPass"`
	Scores        []int            `json:"scores"`
	RoundPoints   int              `json:"roundPoints"`
	RoundWinner   int              `json:"roundWinner"`
	RoundTied     bool             `json:"roundTied"`
	RoundReason   string           `json:"roundReason,omitempty"`
	WinnerSeat    int              `json:"winnerSeat"`
	IsTie         bool             `json:"isTie"`
	MoveCount     int              `json:"moveCount"`
	LastMove      *LastMove        `json:"lastMove,omitempty"`
	LastBanner    string           `json:"lastBanner,omitempty"`
	RevealedHands [][]Tile         `json:"revealedHands"`
	Highlights    []map[string]int `json:"highlights"`
	BanterEvent   string           `json:"banterEvent,omitempty"`
}

// ActiveSeat returns the seat index allowed to act, or -1 if no single seat is active.
func (s *GameState) ActiveSeat() int {
	if s == nil || s.Phase != PhasePlaying {
		return -1
	}
	return s.Turn
}

// CanSeatAct reports whether seatIndex may submit an action right now.
// In round_over, any human seat may advance via next_round.
func (s *GameState) CanSeatAct(seatIndex int) bool {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return false
	}
	if s.Phase == PhaseRoundOver {
		return s.Seats[seatIndex].Kind == cards.SeatHuman
	}
	return s.Phase == PhasePlaying && s.Turn == seatIndex
}

// BotSeat returns the active CPU seat index during playing phase, or -1 otherwise.
func (s *GameState) BotSeat() int {
	if s == nil || s.Phase != PhasePlaying {
		return -1
	}
	return s.Turn
}

// SyncSeat updates metadata (display name, kind, difficulty) for seatIndex.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	seat.Index = seatIndex
	s.Seats[seatIndex] = seat
}

// MatchSummary is the public summary reported when a match finishes.
type MatchSummary struct {
	Phase       string           `json:"phase"`
	RoundNumber int              `json:"roundNumber"`
	WinnerSeat  int              `json:"winnerSeat"`
	IsTie       bool             `json:"isTie"`
	Scores      []int            `json:"scores"`
	MoveCount   int              `json:"moveCount"`
	Highlights  []map[string]int `json:"highlights"`
}

// DoubleSixSet returns the canonical 28-tile Double-6 domino set.
func DoubleSixSet() []Tile {
	tiles := make([]Tile, 0, 28)
	for high := 0; high <= 6; high++ {
		for low := 0; low <= high; low++ {
			tiles = append(tiles, Tile{
				ID:   fmt.Sprintf("%d-%d", low, high),
				Low:  low,
				High: high,
			})
		}
	}
	return tiles
}

func handSizeForDeal(playerCount int, mode string) int {
	if mode == ModeBlock {
		return 7
	}
	switch playerCount {
	case 2:
		return 7
	case 3:
		return 6
	default:
		return 5
	}
}

func shuffleTiles(tiles []Tile, seed uint64) []Tile {
	out := make([]Tile, len(tiles))
	copy(out, tiles)
	rng := cards.NewRNG(seed)
	for i := len(out) - 1; i > 0; i-- {
		j := rng.Intn(i + 1)
		out[i], out[j] = out[j], out[i]
	}
	return out
}

func findOpeningSeat(hands [][]Tile) int {
	bestSeat := 0
	bestDouble := -1
	bestPipSum := -1
	bestHigh := -1
	for seat, hand := range hands {
		for _, t := range hand {
			if t.IsDouble() && t.High > bestDouble {
				bestDouble = t.High
				bestSeat = seat
			}
		}
	}
	if bestDouble >= 0 {
		return bestSeat
	}
	for seat, hand := range hands {
		for _, t := range hand {
			sum := t.PipTotal()
			if sum > bestPipSum || (sum == bestPipSum && t.High > bestHigh) {
				bestPipSum = sum
				bestHigh = t.High
				bestSeat = seat
			}
		}
	}
	return bestSeat
}

func cloneState(st *GameState) *GameState {
	n := *st
	n.Seats = append([]cards.Seat{}, st.Seats...)
	n.Scores = append([]int{}, st.Scores...)
	n.Chain = append([]PlacedTile{}, st.Chain...)
	n.Boneyard = append([]Tile{}, st.Boneyard...)
	n.Hands = make([][]Tile, len(st.Hands))
	for i, h := range st.Hands {
		n.Hands[i] = append([]Tile{}, h...)
	}
	n.Highlights = make([]map[string]int, len(st.Highlights))
	for i, m := range st.Highlights {
		cp := make(map[string]int, len(m))
		for k, v := range m {
			cp[k] = v
		}
		n.Highlights[i] = cp
	}
	n.BlockedSuits = make([][]bool, len(st.BlockedSuits))
	for i, b := range st.BlockedSuits {
		n.BlockedSuits[i] = append([]bool{}, b...)
	}
	if st.LastMove != nil {
		lm := *st.LastMove
		n.LastMove = &lm
	}
	return &n
}

func dealRound(st *GameState, seed uint64) {
	deck := shuffleTiles(DoubleSixSet(), seed)
	perPlayer := handSizeForDeal(len(st.Seats), st.Options.Mode)
	hands := make([][]Tile, len(st.Seats))
	idx := 0
	for s := range st.Seats {
		hands[s] = make([]Tile, 0, perPlayer)
		for k := 0; k < perPlayer && idx < len(deck); k++ {
			hands[s] = append(hands[s], deck[idx])
			idx++
		}
	}
	boneyard := make([]Tile, 0, len(deck)-idx)
	if idx < len(deck) {
		boneyard = append(boneyard, deck[idx:]...)
	}
	opener := findOpeningSeat(hands)

	blocked := make([][]bool, len(st.Seats))
	for i := range blocked {
		blocked[i] = make([]bool, 7)
	}

	st.Hands = hands
	st.Boneyard = boneyard
	st.Chain = make([]PlacedTile, 0, 28)
	st.LeftEnd = -1
	st.RightEnd = -1
	st.OpeningSeat = opener
	st.Turn = opener
	st.ConsecutivePasses = 0
	st.Phase = PhasePlaying
	st.RoundPoints = 0
	st.RoundWinner = -1
	st.RoundTied = false
	st.RoundReason = ""
	st.BlockedSuits = blocked
	st.LastMove = nil
	st.BanterEvent = ""
	st.LastBanner = fmt.Sprintf("Round %d — %s opens", st.RoundNumber, seatName(st.Seats, opener))
}

func seatName(seats []cards.Seat, idx int) string {
	if idx >= 0 && idx < len(seats) && seats[idx].DisplayName != "" {
		return seats[idx].DisplayName
	}
	return fmt.Sprintf("Player %d", idx+1)
}

// NewGame creates a deterministic 2–4 player Double-6 Dominoes match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, errors.New("dominoes requires 2 to 4 seats")
	}
	normOpts := NormalizeOptions(opts)
	seatCopy := make([]cards.Seat, len(seats))
	for i, s := range seats {
		s.Index = i
		seatCopy[i] = s
	}
	highlights := make([]map[string]int, len(seatCopy))
	for i := range highlights {
		highlights[i] = make(map[string]int)
	}
	st := &GameState{
		Seed:        seed,
		Options:     normOpts,
		Seats:       seatCopy,
		RoundNumber: 1,
		Scores:      make([]int, len(seatCopy)),
		RoundWinner: -1,
		WinnerSeat:  -1,
		Highlights:  highlights,
	}
	dealRound(st, seed)
	return st, nil
}

// OpenEndSum returns the All Fives counting total of the open ends of the chain.
// Perpendicular doubles on an open end count both of their halves.
func OpenEndSum(chain []PlacedTile, leftEnd, rightEnd int) int {
	if len(chain) == 0 {
		return 0
	}
	if len(chain) == 1 {
		return chain[0].Tile.PipTotal()
	}
	leftScore := leftEnd
	if chain[0].IsDouble {
		leftScore = chain[0].Tile.PipTotal()
	}
	rightScore := rightEnd
	if chain[len(chain)-1].IsDouble {
		rightScore = chain[len(chain)-1].Tile.PipTotal()
	}
	return leftScore + rightScore
}

// LegalPlaysForSeat returns all legal tile placements for seatIndex.
func LegalPlaysForSeat(st *GameState, seatIndex int) []LegalPlay {
	out := make([]LegalPlay, 0)
	if st == nil || st.Phase != PhasePlaying || seatIndex < 0 || seatIndex >= len(st.Hands) {
		return out
	}
	for _, t := range st.Hands[seatIndex] {
		if len(st.Chain) == 0 {
			out = append(out, LegalPlay{TileID: t.ID, Ends: []string{EndLeft}})
			continue
		}
		ends := make([]string, 0, 2)
		if t.Matches(st.LeftEnd) {
			ends = append(ends, EndLeft)
		}
		if t.Matches(st.RightEnd) && st.RightEnd != st.LeftEnd {
			ends = append(ends, EndRight)
		} else if t.Matches(st.RightEnd) && len(ends) == 1 {
			ends = append(ends, EndRight)
		}
		if len(ends) > 0 {
			out = append(out, LegalPlay{TileID: t.ID, Ends: ends})
		}
	}
	return out
}

func canSeatDraw(st *GameState, seatIndex int) bool {
	if st.Phase != PhasePlaying || st.Turn != seatIndex {
		return false
	}
	if st.Options.Mode == ModeBlock {
		return false
	}
	if len(st.Boneyard) == 0 {
		return false
	}
	return len(LegalPlaysForSeat(st, seatIndex)) == 0
}

func canSeatPass(st *GameState, seatIndex int) bool {
	if st.Phase != PhasePlaying || st.Turn != seatIndex {
		return false
	}
	if len(LegalPlaysForSeat(st, seatIndex)) > 0 {
		return false
	}
	return st.Options.Mode == ModeBlock || len(st.Boneyard) == 0
}

func roundNearestFive(pips int) int {
	if pips <= 0 {
		return 0
	}
	return ((pips + 2) / 5) * 5
}

func handPipTotal(hand []Tile) int {
	total := 0
	for _, t := range hand {
		total += t.PipTotal()
	}
	return total
}

func finalizeMatchIfTargetMet(st *GameState) {
	if st.Options.TargetScore == 0 {
		finishMatch(st)
		return
	}
	for _, sc := range st.Scores {
		if sc >= st.Options.TargetScore {
			finishMatch(st)
			return
		}
	}
	st.Phase = PhaseRoundOver
}

func finishMatch(st *GameState) {
	st.Phase = PhaseFinished
	best := -1
	winner := -1
	tied := false
	for i, sc := range st.Scores {
		if sc > best {
			best = sc
			winner = i
			tied = false
		} else if sc == best {
			tied = true
		}
	}
	if tied {
		st.WinnerSeat = -1
		st.IsTie = true
		st.LastBanner = fmt.Sprintf("Match tied at %d pts!", best)
	} else {
		st.WinnerSeat = winner
		st.IsTie = false
		st.LastBanner = fmt.Sprintf("%s wins the match (%d pts)!", seatName(st.Seats, winner), best)
	}
}

func resolveBlockedRound(st *GameState) {
	pips := make([]int, len(st.Hands))
	bestPips := 1 << 30
	winner := -1
	tied := false
	totalPips := 0
	for i, h := range st.Hands {
		p := handPipTotal(h)
		pips[i] = p
		totalPips += p
		if p < bestPips {
			bestPips = p
			winner = i
			tied = false
		} else if p == bestPips {
			tied = true
		}
	}
	st.RoundReason = "blocked"
	st.BanterEvent = string(cards.EventDominoBlocked)
	if tied {
		st.RoundWinner = -1
		st.RoundTied = true
		st.RoundPoints = 0
		st.LastBanner = fmt.Sprintf("Blocked! Tie at %d pips — 0 pts", bestPips)
	} else {
		rawPts := totalPips - bestPips - bestPips
		if rawPts < 0 {
			rawPts = 0
		}
		pts := rawPts
		if st.Options.Mode == ModeAllFives {
			pts = roundNearestFive(rawPts)
		}
		st.RoundWinner = winner
		st.RoundTied = false
		st.RoundPoints = pts
		st.Scores[winner] += pts
		st.Highlights[winner]["blockedWins"]++
		st.LastBanner = fmt.Sprintf("Blocked! %s wins +%d pts (lowest %d pips)", seatName(st.Seats, winner), pts, bestPips)
	}
	finalizeMatchIfTargetMet(st)
}

func resolveDominoOut(st *GameState, winner int) {
	oppPips := 0
	for i, h := range st.Hands {
		if i != winner {
			oppPips += handPipTotal(h)
		}
	}
	pts := oppPips
	if st.Options.Mode == ModeAllFives {
		pts = roundNearestFive(oppPips)
	}
	st.RoundReason = "domino"
	st.RoundWinner = winner
	st.RoundTied = false
	st.RoundPoints = pts
	st.Scores[winner] += pts
	st.BanterEvent = string(cards.EventDominoRoundWin)
	st.LastBanner = fmt.Sprintf("%s dominoes! +%d pts", seatName(st.Seats, winner), pts)
	finalizeMatchIfTargetMet(st)
}

// ApplyAction validates and applies a Dominoes move, returning the next state and banter events.
func ApplyAction(st *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if st == nil {
		return nil, nil, errors.New("nil game state")
	}
	if seatIndex < 0 || seatIndex >= len(st.Seats) {
		return nil, nil, errors.New("invalid seat index")
	}

	if act.Type == ActionNextRound {
		if st.Phase != PhaseRoundOver {
			return nil, nil, errors.New("cannot start next round outside round_over phase")
		}
		next := cloneState(st)
		next.RoundNumber++
		dealRound(next, next.Seed+uint64(next.RoundNumber)*0x9e3779b97f4a7c15)
		return next, []cards.BanterEvent{cards.EventGameStart}, nil
	}

	if st.Phase != PhasePlaying {
		return nil, nil, errors.New("game is not in playing phase")
	}
	if st.Turn != seatIndex {
		return nil, nil, errors.New("not your turn")
	}

	next := cloneState(st)
	events := make([]cards.BanterEvent, 0, 2)

	switch act.Type {
	case ActionPlay:
		hand := next.Hands[seatIndex]
		tileIdx := -1
		for i, t := range hand {
			if t.ID == act.TileID {
				tileIdx = i
				break
			}
		}
		if tileIdx < 0 {
			return nil, nil, errors.New("tile not in hand")
		}
		tile := hand[tileIdx]
		end := act.End
		if end == "" {
			end = EndLeft
		}
		if end != EndLeft && end != EndRight {
			return nil, nil, errors.New("end must be left or right")
		}

		var placed PlacedTile
		if len(next.Chain) == 0 {
			placed = PlacedTile{
				Tile:         tile,
				LeftPip:      tile.Low,
				RightPip:     tile.High,
				IsDouble:     tile.IsDouble(),
				ExposedValue: tile.PipTotal(),
				PlayedBy:     seatIndex,
			}
			next.Chain = append(next.Chain, placed)
			next.LeftEnd = placed.LeftPip
			next.RightEnd = placed.RightPip
			end = EndLeft
		} else if end == EndLeft {
			if !tile.Matches(next.LeftEnd) {
				return nil, nil, errors.New("tile does not match left end")
			}
			leftPip, rightPip := tile.Low, tile.High
			if tile.Low == next.LeftEnd {
				leftPip, rightPip = tile.High, tile.Low
			}
			exposed := leftPip
			if tile.IsDouble() {
				exposed = tile.PipTotal()
			}
			placed = PlacedTile{
				Tile:         tile,
				LeftPip:      leftPip,
				RightPip:     rightPip,
				IsDouble:     tile.IsDouble(),
				ExposedValue: exposed,
				PlayedBy:     seatIndex,
			}
			next.Chain = append([]PlacedTile{placed}, next.Chain...)
			next.LeftEnd = leftPip
		} else {
			if !tile.Matches(next.RightEnd) {
				return nil, nil, errors.New("tile does not match right end")
			}
			leftPip, rightPip := tile.Low, tile.High
			if tile.High == next.RightEnd {
				leftPip, rightPip = tile.High, tile.Low
			}
			exposed := rightPip
			if tile.IsDouble() {
				exposed = tile.PipTotal()
			}
			placed = PlacedTile{
				Tile:         tile,
				LeftPip:      leftPip,
				RightPip:     rightPip,
				IsDouble:     tile.IsDouble(),
				ExposedValue: exposed,
				PlayedBy:     seatIndex,
			}
			next.Chain = append(next.Chain, placed)
			next.RightEnd = rightPip
		}

		// Remove tile from hand.
		next.Hands[seatIndex] = append(hand[:tileIdx], hand[tileIdx+1:]...)
		next.ConsecutivePasses = 0
		next.MoveCount++

		if tile.IsDouble() {
			next.Highlights[seatIndex]["doublesPlayed"]++
			events = append(events, cards.EventDominoDoublePlay)
		}

		openSum := OpenEndSum(next.Chain, next.LeftEnd, next.RightEnd)
		points := 0
		if next.Options.Mode == ModeAllFives && openSum > 0 && openSum%5 == 0 {
			points = openSum
			next.Scores[seatIndex] += points
			next.Highlights[seatIndex]["allFivesScored"] += points
			events = append(events, cards.EventDominoAllFives)
		}

		next.LastMove = &LastMove{
			SeatIndex:  seatIndex,
			Type:       ActionPlay,
			TileID:     tile.ID,
			End:        end,
			Points:     points,
			IsDouble:   tile.IsDouble(),
			OpenEndSum: openSum,
		}
		if points > 0 {
			next.LastBanner = fmt.Sprintf("%s played %d|%d (+%d pts!)", seatName(next.Seats, seatIndex), tile.Low, tile.High, points)
		} else {
			next.LastBanner = fmt.Sprintf("%s played %d|%d", seatName(next.Seats, seatIndex), tile.Low, tile.High)
		}
		if len(events) > 0 {
			next.BanterEvent = string(events[len(events)-1])
		} else {
			next.BanterEvent = ""
		}

		if len(next.Hands[seatIndex]) == 0 {
			resolveDominoOut(next, seatIndex)
			return next, []cards.BanterEvent{cards.EventDominoRoundWin}, nil
		}
		if next.Options.Mode == ModeAllFives && next.Options.TargetScore > 0 && next.Scores[seatIndex] >= next.Options.TargetScore {
			finishMatch(next)
			return next, []cards.BanterEvent{cards.EventDominoRoundWin}, nil
		}

		next.Turn = (seatIndex + 1) % len(next.Seats)
		return next, events, nil

	case ActionDraw:
		if !canSeatDraw(next, seatIndex) {
			return nil, nil, errors.New("draw is not allowed right now")
		}
		// Record suits the seat lacked when forced to draw.
		if next.LeftEnd >= 0 {
			next.BlockedSuits[seatIndex][next.LeftEnd] = true
		}
		if next.RightEnd >= 0 {
			next.BlockedSuits[seatIndex][next.RightEnd] = true
		}
		drawn := next.Boneyard[0]
		next.Boneyard = next.Boneyard[1:]
		next.Hands[seatIndex] = append(next.Hands[seatIndex], drawn)
		next.ConsecutivePasses = 0
		next.MoveCount++
		next.LastMove = &LastMove{
			SeatIndex: seatIndex,
			Type:      ActionDraw,
		}
		next.LastBanner = fmt.Sprintf("%s drew from the boneyard (%d left)", seatName(next.Seats, seatIndex), len(next.Boneyard))
		next.BanterEvent = string(cards.EventDominoDrawForced)
		return next, []cards.BanterEvent{cards.EventDominoDrawForced}, nil

	case ActionPass:
		if !canSeatPass(next, seatIndex) {
			return nil, nil, errors.New("pass is not allowed right now")
		}
		if next.LeftEnd >= 0 {
			next.BlockedSuits[seatIndex][next.LeftEnd] = true
		}
		if next.RightEnd >= 0 {
			next.BlockedSuits[seatIndex][next.RightEnd] = true
		}
		next.ConsecutivePasses++
		next.MoveCount++
		next.LastMove = &LastMove{
			SeatIndex: seatIndex,
			Type:      ActionPass,
		}
		next.LastBanner = fmt.Sprintf("%s passed", seatName(next.Seats, seatIndex))
		next.BanterEvent = string(cards.EventDominoBlocked)
		if next.ConsecutivePasses >= len(next.Seats) {
			resolveBlockedRound(next)
			return next, []cards.BanterEvent{cards.EventDominoBlocked}, nil
		}
		next.Turn = (seatIndex + 1) % len(next.Seats)
		return next, []cards.BanterEvent{cards.EventDominoBlocked}, nil

	default:
		return nil, nil, fmt.Errorf("unknown action type %q", act.Type)
	}
}

// SnapshotForSeat returns the strict hidden-hand + boneyard-redacted view for seatIndex.
func SnapshotForSeat(st *GameState, seatIndex int) SeatSnapshot {
	if st == nil {
		return SeatSnapshot{
			ViewerSeat:    seatIndex,
			Seats:         []cards.Seat{},
			MyHand:        []Tile{},
			HandCounts:    []int{},
			Chain:         []PlacedTile{},
			LeftEnd:       -1,
			RightEnd:      -1,
			LegalPlays:    []LegalPlay{},
			Scores:        []int{},
			RoundWinner:   -1,
			WinnerSeat:    -1,
			RevealedHands: [][]Tile{},
			Highlights:    []map[string]int{},
		}
	}
	myHand := make([]Tile, 0)
	if seatIndex >= 0 && seatIndex < len(st.Hands) {
		myHand = append(myHand, st.Hands[seatIndex]...)
	}
	handCounts := make([]int, len(st.Hands))
	for i, h := range st.Hands {
		handCounts[i] = len(h)
	}
	revealed := make([][]Tile, 0)
	if st.Phase == PhaseRoundOver || st.Phase == PhaseFinished {
		revealed = make([][]Tile, len(st.Hands))
		for i, h := range st.Hands {
			revealed[i] = append([]Tile{}, h...)
		}
	}
	legal := make([]LegalPlay, 0)
	if st.Phase == PhasePlaying && st.Turn == seatIndex {
		legal = LegalPlaysForSeat(st, seatIndex)
	}
	hlCopy := make([]map[string]int, len(st.Highlights))
	for i, m := range st.Highlights {
		cp := make(map[string]int, len(m))
		for k, v := range m {
			cp[k] = v
		}
		hlCopy[i] = cp
	}
	var lm *LastMove
	if st.LastMove != nil {
		cp := *st.LastMove
		lm = &cp
	}
	return SeatSnapshot{
		ViewerSeat:    seatIndex,
		Seed:          st.Seed,
		Options:       st.Options,
		Seats:         append([]cards.Seat{}, st.Seats...),
		Phase:         st.Phase,
		RoundNumber:   st.RoundNumber,
		Turn:          st.Turn,
		OpeningSeat:   st.OpeningSeat,
		MyHand:        myHand,
		HandCounts:    handCounts,
		BoneyardCount: len(st.Boneyard),
		Chain:         append([]PlacedTile{}, st.Chain...),
		LeftEnd:       st.LeftEnd,
		RightEnd:      st.RightEnd,
		OpenEndSum:    OpenEndSum(st.Chain, st.LeftEnd, st.RightEnd),
		LegalPlays:    legal,
		CanDraw:       canSeatDraw(st, seatIndex),
		CanPass:       canSeatPass(st, seatIndex),
		Scores:        append([]int{}, st.Scores...),
		RoundPoints:   st.RoundPoints,
		RoundWinner:   st.RoundWinner,
		RoundTied:     st.RoundTied,
		RoundReason:   st.RoundReason,
		WinnerSeat:    st.WinnerSeat,
		IsTie:         st.IsTie,
		MoveCount:     st.MoveCount,
		LastMove:      lm,
		LastBanner:    st.LastBanner,
		RevealedHands: revealed,
		Highlights:    hlCopy,
		BanterEvent:   st.BanterEvent,
	}
}

// Summary builds the public end-of-match summary.
func Summary(st *GameState) MatchSummary {
	if st == nil {
		return MatchSummary{
			WinnerSeat: -1,
			Scores:     []int{},
			Highlights: []map[string]int{},
		}
	}
	hlCopy := make([]map[string]int, len(st.Highlights))
	for i, m := range st.Highlights {
		cp := make(map[string]int, len(m))
		for k, v := range m {
			cp[k] = v
		}
		hlCopy[i] = cp
	}
	return MatchSummary{
		Phase:       st.Phase,
		RoundNumber: st.RoundNumber,
		WinnerSeat:  st.WinnerSeat,
		IsTie:       st.IsTie,
		Scores:      append([]int{}, st.Scores...),
		MoveCount:   st.MoveCount,
		Highlights:  hlCopy,
	}
}
