// Package freecell implements the pure-Go FreeCell Solitaire rules engine,
// authoritative supermove validation, deterministic Daily Deal generator,
// unlimited undo stack, loop-avoiding hint solver, safe auto-foundation,
// and auto-complete cascade.
package freecell

import (
	"errors"
	"fmt"
	"hash/fnv"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// EngineVersion identifies the Hearthside FreeCell rules engine build.
const EngineVersion = "3.3.0-freecell"

// Version returns the semantic version string of the FreeCell engine.
func Version() string {
	return EngineVersion
}

// Pile identifiers used in Move requests.
const (
	PileCascade    = "cascade"
	PileFreeCell   = "freecell"
	PileFoundation = "foundation"
)

// FoundationSuits defines the fixed suit order for the 4 foundation piles.
var FoundationSuits = [4]cards.Suit{cards.Spades, cards.Hearts, cards.Clubs, cards.Diamonds}

// Move describes a single-card or supermove transfer.
type Move struct {
	FromPile  string `json:"fromPile"`
	FromIndex int    `json:"fromIndex"`
	CardIndex int    `json:"cardIndex"`
	ToPile    string `json:"toPile"`
	ToIndex   int    `json:"toIndex"`
}

// AutoMoveStep describes a card moved automatically to a foundation.
type AutoMoveStep struct {
	FromPile  string     `json:"fromPile"`
	FromIndex int        `json:"fromIndex"`
	ToIndex   int        `json:"toIndex"`
	Card      cards.Card `json:"card"`
}

// Hint describes a recommended constructive move.
type Hint struct {
	Move   Move   `json:"move"`
	Reason string `json:"reason"`
	Card   string `json:"card"`
}

type undoSnapshot struct {
	Cascades        [8][]cards.Card
	FreeCells       [4]*cards.Card
	Foundations     [4][]cards.Card
	Moves           int
	Won             bool
	AutoCompleted   bool
	CanAutoComplete bool
}

// GameState holds the complete FreeCell game state.
type GameState struct {
	Seed            uint64          `json:"seed"`
	DealNumber      int             `json:"dealNumber"`
	DailyDate       string          `json:"dailyDate,omitempty"`
	FoundationSuits [4]string       `json:"foundationSuits"`
	Cascades        [8][]cards.Card `json:"cascades"`
	FreeCells       [4]*cards.Card  `json:"freeCells"`
	Foundations     [4][]cards.Card `json:"foundations"`
	Moves           int             `json:"moves"`
	SafeAutoMove    bool            `json:"safeAutoMove"`
	Won             bool            `json:"won"`
	AutoCompleted   bool            `json:"autoCompleted"`
	CanAutoComplete bool            `json:"canAutoComplete"`
	UndoDepth       int             `json:"undoDepth"`
	MaxSupermove    int             `json:"maxSupermove"`
	LastAutoMoved   []AutoMoveStep  `json:"lastAutoMoved"`
	LastMessage     string          `json:"lastMessage,omitempty"`
	undoStack       []undoSnapshot
	recentHashes    []uint64
}

func aceLowRank(c cards.Card) int {
	if c.Rank == cards.Ace {
		return 1
	}
	return int(c.Rank)
}

func isRed(c cards.Card) bool {
	return c.Suit == cards.Hearts || c.Suit == cards.Diamonds
}

func suitFoundationIndex(s cards.Suit) int {
	for i, fs := range FoundationSuits {
		if fs == s {
			return i
		}
	}
	return -1
}

func cloneCardSlice(src []cards.Card) []cards.Card {
	out := make([]cards.Card, len(src))
	copy(out, src)
	return out
}

func makeSnapshot(st *GameState) undoSnapshot {
	snap := undoSnapshot{
		Moves:           st.Moves,
		Won:             st.Won,
		AutoCompleted:   st.AutoCompleted,
		CanAutoComplete: st.CanAutoComplete,
	}
	for i := 0; i < 8; i++ {
		snap.Cascades[i] = cloneCardSlice(st.Cascades[i])
	}
	for i := 0; i < 4; i++ {
		if st.FreeCells[i] != nil {
			cp := *st.FreeCells[i]
			snap.FreeCells[i] = &cp
		}
		snap.Foundations[i] = cloneCardSlice(st.Foundations[i])
	}
	return snap
}

func cloneState(st *GameState) *GameState {
	next := &GameState{
		Seed:            st.Seed,
		DealNumber:      st.DealNumber,
		DailyDate:       st.DailyDate,
		FoundationSuits: st.FoundationSuits,
		Moves:           st.Moves,
		SafeAutoMove:    st.SafeAutoMove,
		Won:             st.Won,
		AutoCompleted:   st.AutoCompleted,
		CanAutoComplete: st.CanAutoComplete,
		LastAutoMoved:   make([]AutoMoveStep, 0),
		LastMessage:     st.LastMessage,
		undoStack:       append([]undoSnapshot(nil), st.undoStack...),
		recentHashes:    append([]uint64(nil), st.recentHashes...),
	}
	for i := 0; i < 8; i++ {
		next.Cascades[i] = cloneCardSlice(st.Cascades[i])
	}
	for i := 0; i < 4; i++ {
		if st.FreeCells[i] != nil {
			cp := *st.FreeCells[i]
			next.FreeCells[i] = &cp
		}
		next.Foundations[i] = cloneCardSlice(st.Foundations[i])
	}
	next.refreshDerived()
	return next
}

func stateHash(st *GameState) uint64 {
	h := fnv.New64a()
	for i := 0; i < 8; i++ {
		_, _ = fmt.Fprintf(h, "C%d:", i)
		for _, c := range st.Cascades[i] {
			_, _ = fmt.Fprintf(h, "%s,", c.String())
		}
	}
	for i := 0; i < 4; i++ {
		if st.FreeCells[i] != nil {
			_, _ = fmt.Fprintf(h, "F%d:%s,", i, st.FreeCells[i].String())
		} else {
			_, _ = fmt.Fprintf(h, "F%d:-,", i)
		}
	}
	for i := 0; i < 4; i++ {
		_, _ = fmt.Fprintf(h, "D%d:%d,", i, len(st.Foundations[i]))
	}
	return h.Sum64()
}

func (st *GameState) recordHash() {
	h := stateHash(st)
	st.recentHashes = append(st.recentHashes, h)
	if len(st.recentHashes) > 64 {
		st.recentHashes = st.recentHashes[len(st.recentHashes)-64:]
	}
}

func (st *GameState) hasRecentHash(h uint64) bool {
	for _, x := range st.recentHashes {
		if x == h {
			return true
		}
	}
	return false
}

// MaxSupermoveSize returns the maximum movable ordered alternating-color stack size.
// When targetIsEmptyCascade is true, that destination cascade is excluded from empty cascades.
func (st *GameState) MaxSupermoveSize(targetIsEmptyCascade bool) int {
	emptyFree := 0
	for i := 0; i < 4; i++ {
		if st.FreeCells[i] == nil {
			emptyFree++
		}
	}
	emptyCasc := 0
	for i := 0; i < 8; i++ {
		if len(st.Cascades[i]) == 0 {
			emptyCasc++
		}
	}
	usable := emptyCasc
	if targetIsEmptyCascade && usable > 0 {
		usable--
	}
	if usable > 6 {
		usable = 6
	}
	return (1 + emptyFree) << usable
}

// CanAutoCompleteNow reports whether all remaining cascades are strictly non-increasing
// from bottom to top (no lower rank card buried under a higher rank card).
func (st *GameState) CanAutoCompleteNow() bool {
	if st.Won {
		return false
	}
	for i := 0; i < 8; i++ {
		col := st.Cascades[i]
		for j := 0; j < len(col)-1; j++ {
			if aceLowRank(col[j]) < aceLowRank(col[j+1]) {
				return false
			}
		}
	}
	return true
}

func (st *GameState) isWonNow() bool {
	for i := 0; i < 4; i++ {
		if len(st.Foundations[i]) != 13 {
			return false
		}
	}
	return true
}

func (st *GameState) refreshDerived() {
	st.FoundationSuits = [4]string{
		string(FoundationSuits[0]),
		string(FoundationSuits[1]),
		string(FoundationSuits[2]),
		string(FoundationSuits[3]),
	}
	st.Won = st.isWonNow()
	st.CanAutoComplete = st.CanAutoCompleteNow()
	st.UndoDepth = len(st.undoStack)
	st.MaxSupermove = st.MaxSupermoveSize(false)
	if st.LastAutoMoved == nil {
		st.LastAutoMoved = make([]AutoMoveStep, 0)
	}
}

// DailySeed deterministically derives a uint64 seed for a YYYY-MM-DD Daily FreeCell Deal.
func DailySeed(dateYYYYMMDD string) (uint64, error) {
	if len(dateYYYYMMDD) != 10 {
		return 0, fmt.Errorf("invalid daily date %q", dateYYYYMMDD)
	}
	if _, err := time.Parse("2006-01-02", dateYYYYMMDD); err != nil {
		return 0, fmt.Errorf("invalid daily date %q", dateYYYYMMDD)
	}
	h := fnv.New64a()
	_, _ = h.Write([]byte("freecell-" + dateYYYYMMDD))
	return h.Sum64(), nil
}

// NewGame creates a standard 52-card FreeCell deal (4 columns of 7, 4 columns of 6).
func NewGame(seed uint64, dealNumber int, safeAutoMove bool) *GameState {
	deck := cards.Shuffle(cards.StandardDeck(), seed)

	st := &GameState{
		Seed:          seed,
		DealNumber:    dealNumber,
		SafeAutoMove:  safeAutoMove,
		LastAutoMoved: make([]AutoMoveStep, 0),
		undoStack:     make([]undoSnapshot, 0),
		recentHashes:  make([]uint64, 0, 16),
	}
	for i := 0; i < 8; i++ {
		st.Cascades[i] = make([]cards.Card, 0, 8)
	}
	for i := 0; i < 4; i++ {
		st.Foundations[i] = make([]cards.Card, 0, 13)
	}
	for idx, c := range deck {
		col := idx % 8
		st.Cascades[col] = append(st.Cascades[col], c)
	}
	st.refreshDerived()
	st.recordHash()
	return st
}

// NewDailyGame creates the deterministic Daily FreeCell Deal for dateYYYYMMDD.
func NewDailyGame(dateYYYYMMDD string, safeAutoMove bool) (*GameState, error) {
	seed, err := DailySeed(dateYYYYMMDD)
	if err != nil {
		return nil, err
	}
	st := NewGame(seed, 0, safeAutoMove)
	st.DailyDate = dateYYYYMMDD
	return st, nil
}

func isValidAlternatingRun(slice []cards.Card) bool {
	if len(slice) == 0 {
		return false
	}
	for i := 0; i < len(slice)-1; i++ {
		if isRed(slice[i]) == isRed(slice[i+1]) {
			return false
		}
		if aceLowRank(slice[i]) != aceLowRank(slice[i+1])+1 {
			return false
		}
	}
	return true
}

func canPlaceOnFoundation(c cards.Card, found []cards.Card, suit cards.Suit) bool {
	if c.Suit != suit {
		return false
	}
	return aceLowRank(c) == len(found)+1
}

func canPlaceOnCascade(bottom cards.Card, target []cards.Card) bool {
	if len(target) == 0 {
		return true
	}
	top := target[len(target)-1]
	return isRed(bottom) != isRed(top) && aceLowRank(bottom) == aceLowRank(top)-1
}

func (st *GameState) isSafeForAutoFoundation(c cards.Card) bool {
	r := aceLowRank(c)
	if r <= 2 {
		return true
	}
	redCard := isRed(c)
	for i := 0; i < 4; i++ {
		suit := FoundationSuits[i]
		suitRed := suit == cards.Hearts || suit == cards.Diamonds
		if suitRed == redCard {
			continue
		}
		if len(st.Foundations[i]) < r-1 {
			return false
		}
	}
	return true
}

func (st *GameState) runSafeAutoFoundations() []AutoMoveStep {
	steps := make([]AutoMoveStep, 0)
	if !st.SafeAutoMove {
		return steps
	}
	for {
		moved := false
		for i := 0; i < 4; i++ {
			c := st.FreeCells[i]
			if c == nil {
				continue
			}
			fi := suitFoundationIndex(c.Suit)
			if fi >= 0 && canPlaceOnFoundation(*c, st.Foundations[fi], FoundationSuits[fi]) && st.isSafeForAutoFoundation(*c) {
				st.Foundations[fi] = append(st.Foundations[fi], *c)
				st.FreeCells[i] = nil
				steps = append(steps, AutoMoveStep{FromPile: PileFreeCell, FromIndex: i, ToIndex: fi, Card: *c})
				moved = true
			}
		}
		for i := 0; i < 8; i++ {
			col := st.Cascades[i]
			if len(col) == 0 {
				continue
			}
			c := col[len(col)-1]
			fi := suitFoundationIndex(c.Suit)
			if fi >= 0 && canPlaceOnFoundation(c, st.Foundations[fi], FoundationSuits[fi]) && st.isSafeForAutoFoundation(c) {
				st.Foundations[fi] = append(st.Foundations[fi], c)
				st.Cascades[i] = col[:len(col)-1]
				steps = append(steps, AutoMoveStep{FromPile: PileCascade, FromIndex: i, ToIndex: fi, Card: c})
				moved = true
			}
		}
		if !moved {
			break
		}
	}
	return steps
}

// ValidateMove checks whether m is legal on st and returns the moving cards slice.
func ValidateMove(st *GameState, m Move) ([]cards.Card, error) {
	if st == nil || st.Won {
		return nil, errors.New("game is already finished")
	}
	if m.FromPile == m.ToPile && m.FromIndex == m.ToIndex {
		return nil, errors.New("source and destination are identical")
	}
	var moving []cards.Card
	switch m.FromPile {
	case PileFreeCell:
		if m.FromIndex < 0 || m.FromIndex >= 4 || st.FreeCells[m.FromIndex] == nil {
			return nil, errors.New("free cell is empty")
		}
		moving = []cards.Card{*st.FreeCells[m.FromIndex]}
	case PileCascade:
		if m.FromIndex < 0 || m.FromIndex >= 8 {
			return nil, errors.New("invalid source cascade")
		}
		col := st.Cascades[m.FromIndex]
		if len(col) == 0 {
			return nil, errors.New("source cascade is empty")
		}
		start := m.CardIndex
		if start < 0 {
			start = len(col) - 1
		}
		if start >= len(col) {
			return nil, errors.New("card index out of range")
		}
		moving = cloneCardSlice(col[start:])
		if !isValidAlternatingRun(moving) {
			return nil, errors.New("selected stack must alternate colors in descending order")
		}
	case PileFoundation:
		if m.FromIndex < 0 || m.FromIndex >= 4 || len(st.Foundations[m.FromIndex]) == 0 {
			return nil, errors.New("foundation is empty")
		}
		f := st.Foundations[m.FromIndex]
		moving = []cards.Card{f[len(f)-1]}
	default:
		return nil, errors.New("invalid source pile")
	}

	switch m.ToPile {
	case PileFreeCell:
		if m.ToIndex < 0 || m.ToIndex >= 4 {
			return nil, errors.New("invalid free cell index")
		}
		if len(moving) != 1 {
			return nil, errors.New("only one card fits in a free cell")
		}
		if st.FreeCells[m.ToIndex] != nil {
			return nil, errors.New("free cell is occupied")
		}
	case PileFoundation:
		if m.ToIndex < 0 || m.ToIndex >= 4 {
			return nil, errors.New("invalid foundation index")
		}
		if len(moving) != 1 {
			return nil, errors.New("only one card can move to a foundation")
		}
		if !canPlaceOnFoundation(moving[0], st.Foundations[m.ToIndex], FoundationSuits[m.ToIndex]) {
			return nil, errors.New("card cannot move to that foundation")
		}
	case PileCascade:
		if m.ToIndex < 0 || m.ToIndex >= 8 {
			return nil, errors.New("invalid destination cascade")
		}
		target := st.Cascades[m.ToIndex]
		if !canPlaceOnCascade(moving[0], target) {
			return nil, errors.New("card must be one rank lower and opposite color")
		}
		if len(moving) > 1 {
			maxCap := st.MaxSupermoveSize(len(target) == 0)
			if len(moving) > maxCap {
				return nil, fmt.Errorf("supermove of %d cards exceeds limit of %d", len(moving), maxCap)
			}
		}
	default:
		return nil, errors.New("invalid destination pile")
	}
	return moving, nil
}

// ApplyMove validates and executes a single-card or supermove transfer, recording undo history.
func ApplyMove(st *GameState, m Move) (*GameState, error) {
	moving, err := ValidateMove(st, m)
	if err != nil {
		return nil, err
	}
	next := cloneState(st)
	snap := makeSnapshot(st)
	next.undoStack = append(next.undoStack, snap)

	switch m.FromPile {
	case PileFreeCell:
		next.FreeCells[m.FromIndex] = nil
	case PileCascade:
		col := next.Cascades[m.FromIndex]
		next.Cascades[m.FromIndex] = col[:len(col)-len(moving)]
	case PileFoundation:
		f := next.Foundations[m.FromIndex]
		next.Foundations[m.FromIndex] = f[:len(f)-1]
	}

	switch m.ToPile {
	case PileFreeCell:
		cp := moving[0]
		next.FreeCells[m.ToIndex] = &cp
	case PileFoundation:
		next.Foundations[m.ToIndex] = append(next.Foundations[m.ToIndex], moving[0])
	case PileCascade:
		next.Cascades[m.ToIndex] = append(next.Cascades[m.ToIndex], moving...)
	}

	next.Moves++
	autoSteps := next.runSafeAutoFoundations()
	next.LastAutoMoved = autoSteps
	if len(moving) > 1 {
		next.LastMessage = fmt.Sprintf("Moved %d cards to column %d", len(moving), m.ToIndex+1)
	} else if m.ToPile == PileFoundation {
		next.LastMessage = fmt.Sprintf("Moved %s to foundation", moving[0].String())
	} else if len(autoSteps) > 0 {
		next.LastMessage = fmt.Sprintf("Moved %s · auto-sent %d safe card(s)", moving[0].String(), len(autoSteps))
	} else {
		next.LastMessage = fmt.Sprintf("Moved %s", moving[0].String())
	}
	next.recordHash()
	next.refreshDerived()
	return next, nil
}

// Undo restores the previous board state including any safe auto-foundation moves from that turn.
func Undo(st *GameState) (*GameState, error) {
	if st == nil || len(st.undoStack) == 0 {
		return nil, errors.New("nothing to undo")
	}
	next := cloneState(st)
	snap := next.undoStack[len(next.undoStack)-1]
	next.undoStack = next.undoStack[:len(next.undoStack)-1]
	next.Cascades = snap.Cascades
	next.FreeCells = snap.FreeCells
	next.Foundations = snap.Foundations
	next.Moves = snap.Moves
	next.Won = snap.Won
	next.AutoCompleted = snap.AutoCompleted
	next.CanAutoComplete = snap.CanAutoComplete
	next.LastAutoMoved = make([]AutoMoveStep, 0)
	next.LastMessage = "Undid last move"
	next.refreshDerived()
	return next, nil
}

// SetSafeAutoMove toggles Safe Auto-Foundation and runs any newly eligible safe moves.
func SetSafeAutoMove(st *GameState, enabled bool) *GameState {
	next := cloneState(st)
	next.SafeAutoMove = enabled
	if enabled && !next.Won {
		steps := next.runSafeAutoFoundations()
		next.LastAutoMoved = steps
		if len(steps) > 0 {
			next.LastMessage = fmt.Sprintf("Auto-sent %d safe card(s)", len(steps))
		}
	}
	next.refreshDerived()
	return next
}

// AutoCompleteStep moves the lowest foundation-eligible card to its foundation.
func AutoCompleteStep(st *GameState) (*GameState, *AutoMoveStep, error) {
	if st == nil || st.Won {
		return nil, nil, errors.New("game is already finished")
	}
	if !st.CanAutoCompleteNow() {
		return nil, nil, errors.New("auto-complete not yet available")
	}
	bestRank := 99
	var bestStep *AutoMoveStep
	for i := 0; i < 4; i++ {
		c := st.FreeCells[i]
		if c == nil {
			continue
		}
		fi := suitFoundationIndex(c.Suit)
		if fi >= 0 && canPlaceOnFoundation(*c, st.Foundations[fi], FoundationSuits[fi]) {
			if r := aceLowRank(*c); r < bestRank {
				bestRank = r
				cp := *c
				bestStep = &AutoMoveStep{FromPile: PileFreeCell, FromIndex: i, ToIndex: fi, Card: cp}
			}
		}
	}
	for i := 0; i < 8; i++ {
		col := st.Cascades[i]
		if len(col) == 0 {
			continue
		}
		c := col[len(col)-1]
		fi := suitFoundationIndex(c.Suit)
		if fi >= 0 && canPlaceOnFoundation(c, st.Foundations[fi], FoundationSuits[fi]) {
			if r := aceLowRank(c); r < bestRank {
				bestRank = r
				bestStep = &AutoMoveStep{FromPile: PileCascade, FromIndex: i, ToIndex: fi, Card: c}
			}
		}
	}
	if bestStep == nil {
		return nil, nil, errors.New("no card ready for foundation")
	}
	next := cloneState(st)
	if bestStep.FromPile == PileFreeCell {
		next.FreeCells[bestStep.FromIndex] = nil
	} else {
		col := next.Cascades[bestStep.FromIndex]
		next.Cascades[bestStep.FromIndex] = col[:len(col)-1]
	}
	next.Foundations[bestStep.ToIndex] = append(next.Foundations[bestStep.ToIndex], bestStep.Card)
	next.Moves++
	next.AutoCompleted = true
	next.LastAutoMoved = []AutoMoveStep{*bestStep}
	next.LastMessage = fmt.Sprintf("Auto-completed %s", bestStep.Card.String())
	next.refreshDerived()
	return next, bestStep, nil
}
