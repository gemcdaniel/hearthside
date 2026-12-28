package solitaire

import (
	"errors"
	"fmt"
	"hash/fnv"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// PhasePlaying indicates an active deal still in progress.
	PhasePlaying = "playing"
	// PhaseWon indicates all 52 cards are placed on the four foundations.
	PhaseWon = "won"

	// ScoringStandard uses classic Klondike points.
	ScoringStandard = "standard"
	// ScoringVegas uses -$52 ante and +$5 per foundation card.
	ScoringVegas = "vegas"
)

// FoundationSuits defines the canonical display/storage order of the four foundation piles.
var FoundationSuits = [4]cards.Suit{cards.Spades, cards.Hearts, cards.Clubs, cards.Diamonds}

// FoundationIndexForSuit returns the canonical foundation index (0..3) for s.
func FoundationIndexForSuit(s cards.Suit) int {
	for i, fs := range FoundationSuits {
		if fs == s {
			return i
		}
	}
	return -1
}

// klondikeRank maps engine/cards Rank (Ace=14, 2..K=2..13) to Klondike order (Ace=1, 2..K=2..13).
func klondikeRank(r cards.Rank) int {
	if r == cards.Ace {
		return 1
	}
	return int(r)
}

func isRed(s cards.Suit) bool {
	return s == cards.Hearts || s == cards.Diamonds
}

// Options configures a Klondike Solitaire deal.
type Options struct {
	DrawCount   int    `json:"drawCount"`
	ScoringMode string `json:"scoringMode"`
	Winnable    bool   `json:"winnable"`
	VegasPasses int    `json:"vegasPasses,omitempty"`
}

func normalizeOptions(opts Options) Options {
	if opts.DrawCount != 3 {
		opts.DrawCount = 1
	}
	if opts.ScoringMode != ScoringVegas {
		opts.ScoringMode = ScoringStandard
	}
	if opts.VegasPasses <= 0 {
		if opts.DrawCount == 3 {
			opts.VegasPasses = 3
		} else {
			opts.VegasPasses = 1
		}
	}
	return opts
}

// TableauCard represents a single card on a tableau column.
type TableauCard struct {
	Card   cards.Card `json:"card"`
	FaceUp bool       `json:"faceUp"`
}

// MoveRef describes the source and destination of a move (used for hint loop avoidance and UI highlights).
type MoveRef struct {
	FromZone  string `json:"fromZone"`
	FromIndex int    `json:"fromIndex"`
	CardIndex int    `json:"cardIndex"`
	ToZone    string `json:"toZone"`
	ToIndex   int    `json:"toIndex"`
}

// UndoFrame captures a complete snapshot of mutable game state for exact unlimited Undo.
type UndoFrame struct {
	Tableau      [7][]TableauCard `json:"tableau"`
	Foundations  [4][]cards.Card  `json:"foundations"`
	Stock        []cards.Card     `json:"stock"`
	Waste        []cards.Card     `json:"waste"`
	WasteVisible int              `json:"wasteVisible"`
	Score        int              `json:"score"`
	Moves        int              `json:"moves"`
	Recycles     int              `json:"recycles"`
	Phase        string           `json:"phase"`
	LastMove     *MoveRef         `json:"lastMove,omitempty"`
}

// GameState represents the full immutable-style state of a Klondike Solitaire game.
type GameState struct {
	Seed            uint64           `json:"seed"`
	DailyDate       string           `json:"dailyDate,omitempty"`
	Options         Options          `json:"options"`
	Tableau         [7][]TableauCard `json:"tableau"`
	Foundations     [4][]cards.Card  `json:"foundations"`
	Stock           []cards.Card     `json:"stock"`
	Waste           []cards.Card     `json:"waste"`
	WasteVisible    int              `json:"wasteVisible"`
	Score           int              `json:"score"`
	Moves           int              `json:"moves"`
	Recycles        int              `json:"recycles"`
	MaxRecycles     int              `json:"maxRecycles"`
	Phase           string           `json:"phase"`
	CanAutoComplete bool             `json:"canAutoComplete"`
	CanRecycle      bool             `json:"canRecycle"`
	LastMove        *MoveRef         `json:"lastMove,omitempty"`
	History         []UndoFrame      `json:"history"`
	LastBanner      string           `json:"lastBanner"`
}

// Action represents a single user action against a Klondike Solitaire state.
type Action struct {
	Type      string `json:"type"`
	FromZone  string `json:"fromZone,omitempty"`
	FromIndex int    `json:"fromIndex,omitempty"`
	CardIndex int    `json:"cardIndex,omitempty"`
	ToZone    string `json:"toZone,omitempty"`
	ToIndex   int    `json:"toIndex,omitempty"`
}

// Hint describes the highest-priority constructive move recommended by the engine.
type Hint struct {
	Action      Action `json:"action"`
	Description string `json:"description"`
	FromZone    string `json:"fromZone"`
	FromIndex   int    `json:"fromIndex"`
	CardIndex   int    `json:"cardIndex"`
	ToZone      string `json:"toZone"`
	ToIndex     int    `json:"toIndex"`
	Card        string `json:"card,omitempty"`
}

// DailySeed computes the deterministic non-zero PRNG seed for a YYYY-MM-DD Daily Solitaire Deal.
func DailySeed(dateYYYYMMDD string) (uint64, error) {
	if len(dateYYYYMMDD) != 10 {
		return 0, fmt.Errorf("invalid daily date %q: expected YYYY-MM-DD", dateYYYYMMDD)
	}
	if _, err := time.Parse("2006-01-02", dateYYYYMMDD); err != nil {
		return 0, fmt.Errorf("invalid daily date %q: %w", dateYYYYMMDD, err)
	}
	h := fnv.New64a()
	_, _ = h.Write([]byte("solitaire-" + dateYYYYMMDD))
	seed := h.Sum64()
	if seed == 0 {
		seed = 1
	}
	return seed, nil
}

func dealFromSeed(seed uint64, opts Options) GameState {
	if seed == 0 {
		seed = 1
	}
	norm := normalizeOptions(opts)
	deck := cards.Shuffle(cards.StandardDeck(), seed)

	var st GameState
	st.Seed = seed
	st.Options = norm
	st.Phase = PhasePlaying
	st.History = make([]UndoFrame, 0)
	st.Waste = make([]cards.Card, 0, 24)
	for i := range st.Foundations {
		st.Foundations[i] = make([]cards.Card, 0, 13)
	}

	idx := 0
	for col := 0; col < 7; col++ {
		st.Tableau[col] = make([]TableauCard, 0, col+1)
		for row := 0; row <= col; row++ {
			st.Tableau[col] = append(st.Tableau[col], TableauCard{
				Card:   deck[idx],
				FaceUp: row == col,
			})
			idx++
		}
	}

	remaining := deck[idx:]
	st.Stock = make([]cards.Card, len(remaining))
	copy(st.Stock, remaining)

	if norm.ScoringMode == ScoringVegas {
		st.Score = -52
		if norm.VegasPasses <= 1 {
			st.MaxRecycles = 0
		} else {
			st.MaxRecycles = norm.VegasPasses - 1
		}
	} else {
		st.Score = 0
		st.MaxRecycles = 0
	}

	st.LastBanner = "Tap a card to play or draw from the stock."
	refreshDerived(&st)
	return st
}

// verifiedSolvableFallbackSeed is a seed confirmed solvable by the greedy solver in TestWinnableFallback.
const verifiedSolvableFallbackSeed uint64 = 1

// NewGame deals a new Klondike Solitaire game. When opts.Winnable is true, it searches
// candidate seeds using a fast greedy lookahead solver so casual games remain genuinely solvable.
func NewGame(seed uint64, opts Options) GameState {
	norm := normalizeOptions(opts)
	if seed == 0 {
		seed = 1
	}
	if !norm.Winnable {
		return dealFromSeed(seed, norm)
	}

	// Search candidate seeds for a deal solved cleanly by the fast greedy solver.
	for offset := uint64(0); offset < 200; offset++ {
		cand := seed + offset
		if cand == 0 {
			cand = 1
		}
		if isLikelyWinnable(cand, norm) {
			return dealFromSeed(cand, norm)
		}
	}

	// Fall back to the first verified solvable seed derived from a known pool.
	for cand := verifiedSolvableFallbackSeed; cand < verifiedSolvableFallbackSeed+500; cand++ {
		if isLikelyWinnable(cand, norm) {
			return dealFromSeed(cand, norm)
		}
	}
	return dealFromSeed(seed, norm)
}

// NewDailyGame creates the deterministic Daily Solitaire Deal shared by all players for dateYYYYMMDD.
func NewDailyGame(dateYYYYMMDD string, opts Options) (GameState, error) {
	seed, err := DailySeed(dateYYYYMMDD)
	if err != nil {
		return GameState{}, err
	}
	norm := normalizeOptions(opts)
	norm.Winnable = false
	st := dealFromSeed(seed, norm)
	st.DailyDate = dateYYYYMMDD
	st.LastBanner = fmt.Sprintf("Daily Deal · %s", dateYYYYMMDD)
	return st, nil
}

func cloneState(st *GameState) GameState {
	out := *st
	for c := 0; c < 7; c++ {
		col := make([]TableauCard, len(st.Tableau[c]))
		copy(col, st.Tableau[c])
		out.Tableau[c] = col
	}
	for f := 0; f < 4; f++ {
		pile := make([]cards.Card, len(st.Foundations[f]))
		copy(pile, st.Foundations[f])
		out.Foundations[f] = pile
	}
	out.Stock = make([]cards.Card, len(st.Stock))
	copy(out.Stock, st.Stock)
	out.Waste = make([]cards.Card, len(st.Waste))
	copy(out.Waste, st.Waste)
	if st.LastMove != nil {
		lm := *st.LastMove
		out.LastMove = &lm
	}
	out.History = make([]UndoFrame, len(st.History))
	copy(out.History, st.History)
	return out
}

func makeUndoFrame(st *GameState) UndoFrame {
	var f UndoFrame
	for c := 0; c < 7; c++ {
		col := make([]TableauCard, len(st.Tableau[c]))
		copy(col, st.Tableau[c])
		f.Tableau[c] = col
	}
	for i := 0; i < 4; i++ {
		pile := make([]cards.Card, len(st.Foundations[i]))
		copy(pile, st.Foundations[i])
		f.Foundations[i] = pile
	}
	f.Stock = make([]cards.Card, len(st.Stock))
	copy(f.Stock, st.Stock)
	f.Waste = make([]cards.Card, len(st.Waste))
	copy(f.Waste, st.Waste)
	f.WasteVisible = st.WasteVisible
	f.Score = st.Score
	f.Moves = st.Moves
	f.Recycles = st.Recycles
	f.Phase = st.Phase
	if st.LastMove != nil {
		lm := *st.LastMove
		f.LastMove = &lm
	}
	return f
}

func normalizeSlices(st *GameState) {
	for c := 0; c < 7; c++ {
		if st.Tableau[c] == nil {
			st.Tableau[c] = make([]TableauCard, 0)
		}
	}
	for f := 0; f < 4; f++ {
		if st.Foundations[f] == nil {
			st.Foundations[f] = make([]cards.Card, 0)
		}
	}
	if st.Stock == nil {
		st.Stock = make([]cards.Card, 0)
	}
	if st.Waste == nil {
		st.Waste = make([]cards.Card, 0)
	}
	if st.History == nil {
		st.History = make([]UndoFrame, 0)
	}
}

func refreshDerived(st *GameState) {
	normalizeSlices(st)
	st.CanAutoComplete = CanAutoComplete(*st)
	if len(st.Stock) == 0 && len(st.Waste) > 0 {
		if st.Options.ScoringMode == ScoringStandard {
			st.CanRecycle = true
		} else {
			st.CanRecycle = st.Recycles < st.MaxRecycles
		}
	} else {
		st.CanRecycle = false
	}
	totalFound := 0
	for f := 0; f < 4; f++ {
		totalFound += len(st.Foundations[f])
	}
	if totalFound == 52 {
		st.Phase = PhaseWon
		st.CanAutoComplete = false
		st.CanRecycle = false
	}
}

// CanAutoComplete reports whether remaining cards can be safely cascaded to foundations.
func CanAutoComplete(st GameState) bool {
	if st.Phase != PhasePlaying {
		return false
	}
	for c := 0; c < 7; c++ {
		for _, tc := range st.Tableau[c] {
			if !tc.FaceUp {
				return false
			}
		}
	}
	if len(st.Stock) == 0 && len(st.Waste) == 0 {
		return true
	}
	return st.Options.DrawCount == 1 && st.Options.ScoringMode == ScoringStandard
}

func canPlaceOnFoundation(st *GameState, fIdx int, card cards.Card) bool {
	if fIdx < 0 || fIdx > 3 {
		return false
	}
	if FoundationSuits[fIdx] != card.Suit {
		return false
	}
	pile := st.Foundations[fIdx]
	kr := klondikeRank(card.Rank)
	if len(pile) == 0 {
		return kr == 1
	}
	top := pile[len(pile)-1]
	return kr == klondikeRank(top.Rank)+1
}

func canPlaceOnTableau(st *GameState, colIdx int, card cards.Card) bool {
	if colIdx < 0 || colIdx > 6 {
		return false
	}
	col := st.Tableau[colIdx]
	kr := klondikeRank(card.Rank)
	if len(col) == 0 {
		return kr == 13
	}
	top := col[len(col)-1]
	if !top.FaceUp {
		return false
	}
	return isRed(card.Suit) != isRed(top.Card.Suit) && kr == klondikeRank(top.Card.Rank)-1
}

func addScore(st *GameState, delta int) {
	st.Score += delta
	if st.Options.ScoringMode == ScoringStandard && st.Score < 0 {
		st.Score = 0
	}
}

func validateState(st *GameState) error {
	if st == nil {
		return errors.New("nil solitaire state")
	}
	if st.Phase != PhasePlaying && st.Phase != PhaseWon {
		return fmt.Errorf("invalid phase %q", st.Phase)
	}
	if st.Moves < 0 || st.Recycles < 0 || st.WasteVisible < 0 {
		return errors.New("negative solitaire counter")
	}
	for c := 0; c < 7; c++ {
		for _, tc := range st.Tableau[c] {
			if !tc.Card.Valid() || tc.Card.IsJoker() {
				return fmt.Errorf("invalid tableau card %+v", tc.Card)
			}
		}
	}
	for f := 0; f < 4; f++ {
		for _, card := range st.Foundations[f] {
			if !card.Valid() || card.IsJoker() {
				return fmt.Errorf("invalid foundation card %+v", card)
			}
		}
	}
	for _, card := range st.Stock {
		if !card.Valid() || card.IsJoker() {
			return fmt.Errorf("invalid stock card %+v", card)
		}
	}
	for _, card := range st.Waste {
		if !card.Valid() || card.IsJoker() {
			return fmt.Errorf("invalid waste card %+v", card)
		}
	}
	return nil
}

// ApplyAction validates and executes act against st, returning the new state and event codes.
func ApplyAction(st GameState, act Action) (GameState, []string, error) {
	if err := validateState(&st); err != nil {
		return GameState{}, nil, err
	}
	if act.Type == "undo" {
		return applyUndo(st)
	}
	if st.Phase != PhasePlaying {
		return GameState{}, nil, errors.New("game is already complete")
	}

	switch act.Type {
	case "draw":
		return applyDraw(st)
	case "move":
		return applyMove(st, act)
	case "smart_move":
		return applySmartMove(st, act)
	case "auto_step":
		return applyAutoStep(st)
	default:
		return GameState{}, nil, fmt.Errorf("unknown action type %q", act.Type)
	}
}

func applyUndo(st GameState) (GameState, []string, error) {
	if len(st.History) == 0 {
		return GameState{}, nil, errors.New("nothing to undo")
	}
	next := cloneState(&st)
	frame := next.History[len(next.History)-1]
	next.History = next.History[:len(next.History)-1]
	next.Tableau = frame.Tableau
	next.Foundations = frame.Foundations
	next.Stock = frame.Stock
	next.Waste = frame.Waste
	next.WasteVisible = frame.WasteVisible
	next.Score = frame.Score
	next.Moves = frame.Moves
	next.Recycles = frame.Recycles
	next.Phase = frame.Phase
	next.LastMove = frame.LastMove
	next.LastBanner = "Undid last move."
	refreshDerived(&next)
	return next, []string{"solitaire_undo"}, nil
}

func applyDraw(st GameState) (GameState, []string, error) {
	next := cloneState(&st)
	next.History = append(next.History, makeUndoFrame(&st))

	if len(next.Stock) > 0 {
		n := next.Options.DrawCount
		if n > len(next.Stock) {
			n = len(next.Stock)
		}
		for i := 0; i < n; i++ {
			card := next.Stock[len(next.Stock)-1]
			next.Stock = next.Stock[:len(next.Stock)-1]
			next.Waste = append(next.Waste, card)
		}
		next.WasteVisible = n
		next.Moves++
		next.LastMove = &MoveRef{FromZone: "stock", ToZone: "waste"}
		next.LastBanner = fmt.Sprintf("Drew %d card(s).", n)
		refreshDerived(&next)
		return next, []string{"solitaire_draw"}, nil
	}

	if len(next.Waste) == 0 {
		return GameState{}, nil, errors.New("stock and waste are empty")
	}
	if next.Options.ScoringMode == ScoringVegas && next.Recycles >= next.MaxRecycles {
		return GameState{}, nil, errors.New("no more Vegas passes remaining")
	}

	// Reverse waste back into stock so draw order repeats faithfully.
	next.Stock = make([]cards.Card, len(next.Waste))
	for i := range next.Waste {
		next.Stock[i] = next.Waste[len(next.Waste)-1-i]
	}
	next.Waste = make([]cards.Card, 0, 24)
	next.WasteVisible = 0
	next.Recycles++
	next.Moves++
	next.LastMove = &MoveRef{FromZone: "waste", ToZone: "stock"}

	if next.Options.ScoringMode == ScoringStandard {
		if next.Options.DrawCount == 1 {
			addScore(&next, -20)
		} else if next.Recycles > 3 {
			addScore(&next, -20)
		}
	}

	next.LastBanner = "Recycled waste back to stock."
	refreshDerived(&next)
	return next, []string{"solitaire_recycle"}, nil
}

func extractMovingCards(st *GameState, act Action) ([]cards.Card, int, error) {
	switch act.FromZone {
	case "waste":
		if len(st.Waste) == 0 {
			return nil, 0, errors.New("waste pile is empty")
		}
		return []cards.Card{st.Waste[len(st.Waste)-1]}, len(st.Waste) - 1, nil
	case "foundation":
		if act.FromIndex < 0 || act.FromIndex > 3 {
			return nil, 0, fmt.Errorf("invalid foundation index %d", act.FromIndex)
		}
		pile := st.Foundations[act.FromIndex]
		if len(pile) == 0 {
			return nil, 0, errors.New("foundation pile is empty")
		}
		return []cards.Card{pile[len(pile)-1]}, len(pile) - 1, nil
	case "tableau":
		if act.FromIndex < 0 || act.FromIndex > 6 {
			return nil, 0, fmt.Errorf("invalid tableau column %d", act.FromIndex)
		}
		col := st.Tableau[act.FromIndex]
		if act.CardIndex < 0 || act.CardIndex >= len(col) {
			return nil, 0, fmt.Errorf("invalid card index %d in column %d", act.CardIndex, act.FromIndex)
		}
		if !col[act.CardIndex].FaceUp {
			return nil, 0, errors.New("cannot move a face-down card")
		}
		moving := make([]cards.Card, len(col)-act.CardIndex)
		for i := act.CardIndex; i < len(col); i++ {
			if !col[i].FaceUp {
				return nil, 0, errors.New("stack contains a face-down card")
			}
			moving[i-act.CardIndex] = col[i].Card
		}
		return moving, act.CardIndex, nil
	default:
		return nil, 0, fmt.Errorf("invalid source zone %q", act.FromZone)
	}
}

func applyMove(st GameState, act Action) (GameState, []string, error) {
	moving, srcIdx, err := extractMovingCards(&st, act)
	if err != nil {
		return GameState{}, nil, err
	}

	toIdx := act.ToIndex
	switch act.ToZone {
	case "foundation":
		if len(moving) != 1 {
			return GameState{}, nil, errors.New("only one card can move to a foundation at a time")
		}
		if toIdx < 0 {
			toIdx = FoundationIndexForSuit(moving[0].Suit)
		}
		if act.FromZone == "foundation" && act.FromIndex == toIdx {
			return GameState{}, nil, errors.New("card is already on that foundation")
		}
		if !canPlaceOnFoundation(&st, toIdx, moving[0]) {
			return GameState{}, nil, errors.New("card cannot be placed on that foundation")
		}
	case "tableau":
		if act.FromZone == "tableau" && act.FromIndex == toIdx {
			return GameState{}, nil, errors.New("cannot move cards onto the same column")
		}
		if !canPlaceOnTableau(&st, toIdx, moving[0]) {
			return GameState{}, nil, errors.New("card cannot be placed on that tableau column")
		}
	default:
		return GameState{}, nil, fmt.Errorf("invalid destination zone %q", act.ToZone)
	}

	next := cloneState(&st)
	next.History = append(next.History, makeUndoFrame(&st))
	flipped := false

	// Remove from source.
	switch act.FromZone {
	case "waste":
		next.Waste = next.Waste[:len(next.Waste)-1]
		if next.WasteVisible > 0 {
			next.WasteVisible--
		}
		if next.WasteVisible == 0 && len(next.Waste) > 0 {
			next.WasteVisible = 1
		}
	case "foundation":
		pile := next.Foundations[act.FromIndex]
		next.Foundations[act.FromIndex] = pile[:len(pile)-1]
	case "tableau":
		col := next.Tableau[act.FromIndex]
		next.Tableau[act.FromIndex] = col[:srcIdx]
		if len(next.Tableau[act.FromIndex]) > 0 {
			topIdx := len(next.Tableau[act.FromIndex]) - 1
			if !next.Tableau[act.FromIndex][topIdx].FaceUp {
				next.Tableau[act.FromIndex][topIdx].FaceUp = true
				flipped = true
			}
		}
	}

	// Place onto destination.
	events := make([]string, 0, 2)
	if act.ToZone == "foundation" {
		next.Foundations[toIdx] = append(next.Foundations[toIdx], moving[0])
		if act.FromZone != "foundation" {
			if next.Options.ScoringMode == ScoringVegas {
				addScore(&next, 5)
			} else {
				addScore(&next, 10)
			}
		}
		events = append(events, "solitaire_foundation")
		next.LastBanner = fmt.Sprintf("Moved %s to foundation.", moving[0].String())
	} else {
		for _, c := range moving {
			next.Tableau[toIdx] = append(next.Tableau[toIdx], TableauCard{Card: c, FaceUp: true})
		}
		if act.FromZone == "waste" && next.Options.ScoringMode == ScoringStandard {
			addScore(&next, 5)
		} else if act.FromZone == "foundation" {
			if next.Options.ScoringMode == ScoringVegas {
				addScore(&next, -5)
			} else {
				addScore(&next, -15)
			}
		}
		events = append(events, "solitaire_move")
		next.LastBanner = fmt.Sprintf("Moved %s to column %d.", moving[0].String(), toIdx+1)
	}

	if flipped && next.Options.ScoringMode == ScoringStandard {
		addScore(&next, 5)
		events = append(events, "solitaire_flip")
	}

	next.Moves++
	next.LastMove = &MoveRef{
		FromZone:  act.FromZone,
		FromIndex: act.FromIndex,
		CardIndex: srcIdx,
		ToZone:    act.ToZone,
		ToIndex:   toIdx,
	}
	refreshDerived(&next)
	if next.Phase == PhaseWon {
		events = append(events, "solitaire_win")
		next.LastBanner = "Victory! All 52 cards cleared."
	}
	return next, events, nil
}

func applySmartMove(st GameState, act Action) (GameState, []string, error) {
	moving, srcIdx, err := extractMovingCards(&st, act)
	if err != nil {
		return GameState{}, nil, err
	}

	// 1. Prefer Foundation if single card.
	if len(moving) == 1 && act.FromZone != "foundation" {
		fIdx := FoundationIndexForSuit(moving[0].Suit)
		if canPlaceOnFoundation(&st, fIdx, moving[0]) {
			return applyMove(st, Action{
				Type:      "move",
				FromZone:  act.FromZone,
				FromIndex: act.FromIndex,
				CardIndex: srcIdx,
				ToZone:    "foundation",
				ToIndex:   fIdx,
			})
		}
	}

	// 2. Non-empty tableau column.
	for col := 0; col < 7; col++ {
		if act.FromZone == "tableau" && act.FromIndex == col {
			continue
		}
		if len(st.Tableau[col]) > 0 && canPlaceOnTableau(&st, col, moving[0]) {
			return applyMove(st, Action{
				Type:      "move",
				FromZone:  act.FromZone,
				FromIndex: act.FromIndex,
				CardIndex: srcIdx,
				ToZone:    "tableau",
				ToIndex:   col,
			})
		}
	}

	// 3. Empty tableau column for King (skip pointless base-King to empty column shuffle).
	if klondikeRank(moving[0].Rank) == 13 && (act.FromZone != "tableau" || srcIdx > 0) {
		for col := 0; col < 7; col++ {
			if act.FromZone == "tableau" && act.FromIndex == col {
				continue
			}
			if len(st.Tableau[col]) == 0 {
				return applyMove(st, Action{
					Type:      "move",
					FromZone:  act.FromZone,
					FromIndex: act.FromIndex,
					CardIndex: srcIdx,
					ToZone:    "tableau",
					ToIndex:   col,
				})
			}
		}
	}

	return GameState{}, nil, errors.New("no legal destination for this card")
}

func applyAutoStep(st GameState) (GameState, []string, error) {
	if !CanAutoComplete(st) {
		return GameState{}, nil, errors.New("auto-complete is not ready yet")
	}

	// Pick lowest-rank playable card from tableau tops or waste top.
	bestRank := 99
	var bestAct Action
	found := false

	for col := 0; col < 7; col++ {
		cSlice := st.Tableau[col]
		if len(cSlice) == 0 {
			continue
		}
		top := cSlice[len(cSlice)-1].Card
		fIdx := FoundationIndexForSuit(top.Suit)
		if canPlaceOnFoundation(&st, fIdx, top) {
			kr := klondikeRank(top.Rank)
			if kr < bestRank {
				bestRank = kr
				bestAct = Action{
					Type:      "move",
					FromZone:  "tableau",
					FromIndex: col,
					CardIndex: len(cSlice) - 1,
					ToZone:    "foundation",
					ToIndex:   fIdx,
				}
				found = true
			}
		}
	}

	if len(st.Waste) > 0 {
		top := st.Waste[len(st.Waste)-1]
		fIdx := FoundationIndexForSuit(top.Suit)
		if canPlaceOnFoundation(&st, fIdx, top) {
			kr := klondikeRank(top.Rank)
			if kr < bestRank {
				bestAct = Action{
					Type:      "move",
					FromZone:  "waste",
					FromIndex: 0,
					CardIndex: len(st.Waste) - 1,
					ToZone:    "foundation",
					ToIndex:   fIdx,
				}
				found = true
			}
		}
	}

	if found {
		return applyMove(st, bestAct)
	}

	// In Draw 1 Standard mode where all tableau cards are face-up, cycle to the next needed card.
	if len(st.Stock) > 0 || len(st.Waste) > 0 {
		next := cloneState(&st)
		next.History = append(next.History, makeUndoFrame(&st))

		for fIdx := 0; fIdx < 4; fIdx++ {
			suit := FoundationSuits[fIdx]
			needRank := len(next.Foundations[fIdx]) + 1
			if needRank > 13 {
				continue
			}
			// Check Waste then Stock for exact needed card.
			if pos := findCardIndex(next.Waste, suit, needRank); pos >= 0 {
				card := next.Waste[pos]
				next.Waste = append(next.Waste[:pos], next.Waste[pos+1:]...)
				if next.WasteVisible > len(next.Waste) {
					next.WasteVisible = len(next.Waste)
				}
				next.Foundations[fIdx] = append(next.Foundations[fIdx], card)
				addScore(&next, 10)
				next.Moves++
				next.LastMove = &MoveRef{FromZone: "waste", ToZone: "foundation", ToIndex: fIdx}
				next.LastBanner = fmt.Sprintf("Auto-played %s to foundation.", card.String())
				events := []string{"solitaire_foundation"}
				refreshDerived(&next)
				if next.Phase == PhaseWon {
					events = append(events, "solitaire_win")
					next.LastBanner = "Victory! All 52 cards cleared."
				}
				return next, events, nil
			}
			if pos := findCardIndex(next.Stock, suit, needRank); pos >= 0 {
				card := next.Stock[pos]
				next.Stock = append(next.Stock[:pos], next.Stock[pos+1:]...)
				next.Foundations[fIdx] = append(next.Foundations[fIdx], card)
				addScore(&next, 10)
				next.Moves++
				next.LastMove = &MoveRef{FromZone: "stock", ToZone: "foundation", ToIndex: fIdx}
				next.LastBanner = fmt.Sprintf("Auto-played %s to foundation.", card.String())
				events := []string{"solitaire_foundation"}
				refreshDerived(&next)
				if next.Phase == PhaseWon {
					events = append(events, "solitaire_win")
					next.LastBanner = "Victory! All 52 cards cleared."
				}
				return next, events, nil
			}
		}
	}

	return GameState{}, nil, errors.New("no auto-complete step available")
}

func findCardIndex(pile []cards.Card, suit cards.Suit, kRank int) int {
	for i := len(pile) - 1; i >= 0; i-- {
		if pile[i].Suit == suit && klondikeRank(pile[i].Rank) == kRank {
			return i
		}
	}
	return -1
}

func reversesLastMove(last *MoveRef, fromZone string, fromIdx int, toZone string, toIdx int) bool {
	if last == nil {
		return false
	}
	return last.FromZone == toZone && last.FromIndex == toIdx && last.ToZone == fromZone && last.ToIndex == fromIdx
}

func hasMovableKing(st *GameState) bool {
	if len(st.Waste) > 0 && klondikeRank(st.Waste[len(st.Waste)-1].Rank) == 13 {
		return true
	}
	for c := 0; c < 7; c++ {
		for idx, tc := range st.Tableau[c] {
			if tc.FaceUp && idx > 0 && klondikeRank(tc.Card.Rank) == 13 {
				return true
			}
		}
	}
	return false
}

// GetHint returns the highest-priority constructive move, avoiding back-and-forth loops.
func GetHint(st GameState) *Hint {
	if err := validateState(&st); err != nil || st.Phase != PhasePlaying {
		return nil
	}

	// 1. Aces or 2s to foundation (Waste, then Tableau).
	if h := findFoundationHint(&st, 2); h != nil {
		return h
	}

	// 2. Tableau stack move exposing a face-down card.
	for col := 0; col < 7; col++ {
		cSlice := st.Tableau[col]
		firstUp := -1
		for i, tc := range cSlice {
			if tc.FaceUp {
				firstUp = i
				break
			}
		}
		if firstUp <= 0 {
			continue
		}
		lead := cSlice[firstUp].Card
		for dst := 0; dst < 7; dst++ {
			if dst == col || reversesLastMove(st.LastMove, "tableau", col, "tableau", dst) {
				continue
			}
			if canPlaceOnTableau(&st, dst, lead) {
				if len(st.Tableau[dst]) == 0 && klondikeRank(lead.Rank) != 13 {
					continue
				}
				return &Hint{
					Action: Action{
						Type:      "move",
						FromZone:  "tableau",
						FromIndex: col,
						CardIndex: firstUp,
						ToZone:    "tableau",
						ToIndex:   dst,
					},
					Description: fmt.Sprintf("Move %s to column %d to flip a hidden card.", lead.String(), dst+1),
					FromZone:    "tableau",
					FromIndex:   col,
					CardIndex:   firstUp,
					ToZone:      "tableau",
					ToIndex:     dst,
					Card:        lead.String(),
				}
			}
		}
	}

	// 3. Any remaining legal foundation move.
	if h := findFoundationHint(&st, 13); h != nil {
		return h
	}

	// 4. King-led tableau stack with hidden card underneath -> empty column.
	for col := 0; col < 7; col++ {
		cSlice := st.Tableau[col]
		for idx, tc := range cSlice {
			if tc.FaceUp && idx > 0 && klondikeRank(tc.Card.Rank) == 13 {
				for dst := 0; dst < 7; dst++ {
					if dst != col && len(st.Tableau[dst]) == 0 {
						return &Hint{
							Action: Action{
								Type:      "move",
								FromZone:  "tableau",
								FromIndex: col,
								CardIndex: idx,
								ToZone:    "tableau",
								ToIndex:   dst,
							},
							Description: fmt.Sprintf("Move %s to empty column %d.", tc.Card.String(), dst+1),
							FromZone:    "tableau",
							FromIndex:   col,
							CardIndex:   idx,
							ToZone:      "tableau",
							ToIndex:     dst,
							Card:        tc.Card.String(),
						}
					}
				}
			}
		}
	}

	// 5. Waste top -> Tableau.
	if len(st.Waste) > 0 {
		wTop := st.Waste[len(st.Waste)-1]
		for dst := 0; dst < 7; dst++ {
			if canPlaceOnTableau(&st, dst, wTop) {
				return &Hint{
					Action: Action{
						Type:      "move",
						FromZone:  "waste",
						FromIndex: 0,
						CardIndex: len(st.Waste) - 1,
						ToZone:    "tableau",
						ToIndex:   dst,
					},
					Description: fmt.Sprintf("Play %s from waste to column %d.", wTop.String(), dst+1),
					FromZone:    "waste",
					FromIndex:   0,
					CardIndex:   len(st.Waste) - 1,
					ToZone:      "tableau",
					ToIndex:     dst,
					Card:        wTop.String(),
				}
			}
		}
	}

	// 6. Tableau face-up base (non-King) -> Tableau ONLY to free a column for a waiting King.
	if hasMovableKing(&st) {
		for col := 0; col < 7; col++ {
			cSlice := st.Tableau[col]
			if len(cSlice) == 0 || !cSlice[0].FaceUp {
				continue
			}
			lead := cSlice[0].Card
			if klondikeRank(lead.Rank) == 13 {
				continue
			}
			for dst := 0; dst < 7; dst++ {
				if dst == col || len(st.Tableau[dst]) == 0 || reversesLastMove(st.LastMove, "tableau", col, "tableau", dst) {
					continue
				}
				if canPlaceOnTableau(&st, dst, lead) {
					return &Hint{
						Action: Action{
							Type:      "move",
							FromZone:  "tableau",
							FromIndex: col,
							CardIndex: 0,
							ToZone:    "tableau",
							ToIndex:   dst,
						},
						Description: fmt.Sprintf("Move %s to column %d to open a space for a King.", lead.String(), dst+1),
						FromZone:    "tableau",
						FromIndex:   col,
						CardIndex:   0,
						ToZone:      "tableau",
						ToIndex:     dst,
						Card:        lead.String(),
					}
				}
			}
		}
	}

	// 7. Draw from stock or recycle waste.
	if len(st.Stock) > 0 {
		return &Hint{
			Action:      Action{Type: "draw"},
			Description: "Draw from the stock pile.",
			FromZone:    "stock",
			ToZone:      "waste",
		}
	}
	if st.CanRecycle {
		return &Hint{
			Action:      Action{Type: "draw"},
			Description: "Recycle the waste pile back into the stock.",
			FromZone:    "waste",
			ToZone:      "stock",
		}
	}
	return nil
}

func findFoundationHint(st *GameState, maxRank int) *Hint {
	if len(st.Waste) > 0 {
		wTop := st.Waste[len(st.Waste)-1]
		if klondikeRank(wTop.Rank) <= maxRank {
			fIdx := FoundationIndexForSuit(wTop.Suit)
			if canPlaceOnFoundation(st, fIdx, wTop) {
				return &Hint{
					Action: Action{
						Type:      "move",
						FromZone:  "waste",
						FromIndex: 0,
						CardIndex: len(st.Waste) - 1,
						ToZone:    "foundation",
						ToIndex:   fIdx,
					},
					Description: fmt.Sprintf("Move %s to its foundation.", wTop.String()),
					FromZone:    "waste",
					FromIndex:   0,
					CardIndex:   len(st.Waste) - 1,
					ToZone:      "foundation",
					ToIndex:     fIdx,
					Card:        wTop.String(),
				}
			}
		}
	}
	for col := 0; col < 7; col++ {
		cSlice := st.Tableau[col]
		if len(cSlice) == 0 {
			continue
		}
		top := cSlice[len(cSlice)-1].Card
		if klondikeRank(top.Rank) <= maxRank {
			fIdx := FoundationIndexForSuit(top.Suit)
			if canPlaceOnFoundation(st, fIdx, top) && !reversesLastMove(st.LastMove, "tableau", col, "foundation", fIdx) {
				return &Hint{
					Action: Action{
						Type:      "move",
						FromZone:  "tableau",
						FromIndex: col,
						CardIndex: len(cSlice) - 1,
						ToZone:    "foundation",
						ToIndex:   fIdx,
					},
					Description: fmt.Sprintf("Move %s to its foundation.", top.String()),
					FromZone:    "tableau",
					FromIndex:   col,
					CardIndex:   len(cSlice) - 1,
					ToZone:      "foundation",
					ToIndex:     fIdx,
					Card:        top.String(),
				}
			}
		}
	}
	return nil
}

// isLikelyWinnable runs a fast greedy solver with Draw 1/3 cycling to verify a seed is solvable.
func isLikelyWinnable(seed uint64, opts Options) bool {
	sim := dealFromSeed(seed, opts)
	sim.History = nil
	drawsSinceProgress := 0
	for step := 0; step < 240; step++ {
		if sim.Phase == PhaseWon {
			return true
		}
		if sim.CanAutoComplete && sim.Options.DrawCount == 1 && sim.Options.ScoringMode == ScoringStandard {
			return true
		}
		h := GetHint(sim)
		if h == nil {
			return false
		}
		if h.Action.Type == "draw" {
			drawsSinceProgress++
			if drawsSinceProgress > 32 {
				return false
			}
		} else {
			drawsSinceProgress = 0
		}
		next, _, err := ApplyAction(sim, h.Action)
		if err != nil {
			return false
		}
		next.History = nil
		sim = next
	}
	return sim.Phase == PhaseWon
}
