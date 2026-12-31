package trail

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// PhasePlaying indicates players are actively drawing and moving along the trail.
	PhasePlaying = "playing"
	// PhaseFinished indicates a player has reached the Finish tile.
	PhaseFinished = "finished"

	// ActionDrawCard draws the top card from the Wonder Trail deck.
	ActionDrawCard = "draw_card"

	// CardKindSingle advances to the next matching color tile.
	CardKindSingle = "single"
	// CardKindDouble advances to the second matching color tile.
	CardKindDouble = "double"
	// CardKindLandmark jumps directly to a themed landmark tile.
	CardKindLandmark = "landmark"

	// StartPosition represents the off-board starting pad before tile 0.
	StartPosition = -1

	// EventTrailDoubleCard fires when a player moves forward on a double color card.
	EventTrailDoubleCard cards.BanterEvent = "trail_double_card"
	// EventTrailShortcut fires when a player hops forward across a shortcut bridge.
	EventTrailShortcut cards.BanterEvent = "trail_shortcut"
	// EventTrailSticky fires when a player is trapped on or skips a sticky space.
	EventTrailSticky cards.BanterEvent = "trail_sticky"
	// EventTrailLandmarkForward fires when a landmark card jumps a player forward.
	EventTrailLandmarkForward cards.BanterEvent = "trail_landmark_forward"
	// EventTrailLandmarkBack fires when a classic landmark card sends a player backward.
	EventTrailLandmarkBack cards.BanterEvent = "trail_landmark_back"
	// EventTrailCloseFinish fires when a player lands near the Finish tile.
	EventTrailCloseFinish cards.BanterEvent = "trail_close_finish"
)

// Options configures Wonder Trail house rules and board theme.
type Options struct {
	Theme                BoardTheme `json:"theme"`
	ForwardOnlyLandmarks bool       `json:"forwardOnlyLandmarks"`
	StickySpaces         bool       `json:"stickySpaces"`
	StickyMode           string     `json:"stickyMode,omitempty"` // "skip_turn" (default) | "classic"
	ExactFinish          bool       `json:"exactFinish"`
	SeatPawns            []string   `json:"seatPawns,omitempty"`
}

// DefaultOptions returns kid-friendly default Wonder Trail options.
func DefaultOptions() Options {
	return Options{
		Theme:                ThemeCandyKingdom,
		ForwardOnlyLandmarks: true,
		StickySpaces:         true,
		StickyMode:           "skip_turn",
		ExactFinish:          false,
	}
}

// UnmarshalJSON defaults ForwardOnlyLandmarks and StickySpaces to true when omitted.
func (o *Options) UnmarshalJSON(data []byte) error {
	type rawOpts struct {
		Theme                *BoardTheme `json:"theme"`
		ForwardOnlyLandmarks *bool       `json:"forwardOnlyLandmarks"`
		StickySpaces         *bool       `json:"stickySpaces"`
		StickyMode           *string     `json:"stickyMode"`
		ExactFinish          *bool       `json:"exactFinish"`
		SeatPawns            []string    `json:"seatPawns"`
	}
	var raw rawOpts
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	def := DefaultOptions()
	if raw.Theme != nil {
		def.Theme = *raw.Theme
	}
	if raw.ForwardOnlyLandmarks != nil {
		def.ForwardOnlyLandmarks = *raw.ForwardOnlyLandmarks
	}
	if raw.StickySpaces != nil {
		def.StickySpaces = *raw.StickySpaces
	}
	if raw.StickyMode != nil && *raw.StickyMode == "classic" {
		def.StickyMode = "classic"
	}
	if raw.ExactFinish != nil {
		def.ExactFinish = *raw.ExactFinish
	}
	if len(raw.SeatPawns) > 0 {
		def.SeatPawns = append([]string(nil), raw.SeatPawns...)
	}
	*o = def
	return nil
}

// Normalize coerces the board theme and sticky mode to valid values.
func (o Options) Normalize() Options {
	o.Theme = NormalizeTheme(o.Theme)
	if o.StickyMode != "classic" {
		o.StickyMode = "skip_turn"
	}
	return o
}

// Card represents one card in the Wonder Trail deck.
type Card struct {
	ID           string    `json:"id"`
	Kind         string    `json:"kind"` // "single" | "double" | "landmark"
	Color        TileColor `json:"color,omitempty"`
	Shape        TileShape `json:"shape,omitempty"`
	LandmarkID   string    `json:"landmarkId,omitempty"`
	LandmarkName string    `json:"landmarkName,omitempty"`
}

// Action describes a Wonder Trail player action.
type Action struct {
	Type string `json:"type"`
}

// ShortcutTaken reports a shortcut bridge/portal hop taken on a move.
type ShortcutTaken struct {
	From int    `json:"from"`
	To   int    `json:"to"`
	Name string `json:"name"`
}

// MoveResult contains the complete animation and rules payload for one turn.
type MoveResult struct {
	SeatIndex          int            `json:"seatIndex"`
	DrawnCard          Card           `json:"drawnCard"`
	StartIndex         int            `json:"startIndex"`
	EndIndex           int            `json:"endIndex"`
	HopPath            []int          `json:"hopPath"`
	ShortcutTaken      *ShortcutTaken `json:"shortcutTaken"`
	LandmarkJumped     bool           `json:"landmarkJumped"`
	LandmarkDirection  string         `json:"landmarkDirection,omitempty"` // "" | "forward" | "backward"
	LandmarkStayedPut  bool           `json:"landmarkStayedPut,omitempty"`
	StickyTriggered    bool           `json:"stickyTriggered"`
	StickyName         string         `json:"stickyName,omitempty"`
	SkippedStickyTurn  bool           `json:"skippedStickyTurn"`
	SkippedStickySeats []int          `json:"skippedStickySeats,omitempty"`
	ExactFinishBlocked bool           `json:"exactFinishBlocked,omitempty"`
	ReachedFinish      bool           `json:"reachedFinish"`
	WinnerSeat         int            `json:"winnerSeat"`
	Reshuffled         bool           `json:"reshuffled,omitempty"`
}

// GameState stores the complete authoritative Wonder Trail match state.
type GameState struct {
	Seed           uint64       `json:"seed"`
	Theme          BoardTheme   `json:"theme"`
	Options        Options      `json:"options"`
	Phase          string       `json:"phase"`
	Seats          []cards.Seat `json:"seats"`
	SeatPawns      []string     `json:"seatPawns"`
	Positions      []int        `json:"positions"`
	StickyTrapped  []bool       `json:"stickyTrapped"`
	Turn           int          `json:"turn"`
	WinnerSeat     int          `json:"winnerSeat"`
	MoveCount      int          `json:"moveCount"`
	ReshuffleCount int          `json:"reshuffleCount"`
	Deck           []Card       `json:"deck"`
	Discard        []Card       `json:"discard"`
	LastMove       *MoveResult  `json:"lastMove"`
	ShortcutsTaken []int        `json:"shortcutsTaken"`
	LandmarksHit   []int        `json:"landmarksHit"`
	StickyEscapes  []int        `json:"stickyEscapes"`
}

// SeatSnapshot is the public, deck-redacted view delivered to clients and WebSockets.
// Deck and Discard slices are intentionally omitted so remaining card order never leaks.
type SeatSnapshot struct {
	Board          BoardDef     `json:"board"`
	Options        Options      `json:"options"`
	Phase          string       `json:"phase"`
	Seats          []cards.Seat `json:"seats"`
	SeatPawns      []string     `json:"seatPawns"`
	Positions      []int        `json:"positions"`
	StickyTrapped  []bool       `json:"stickyTrapped"`
	Turn           int          `json:"turn"`
	ViewerSeat     int          `json:"viewerSeat"`
	WinnerSeat     int          `json:"winnerSeat"`
	MoveCount      int          `json:"moveCount"`
	DeckCount      int          `json:"deckCount"`
	DiscardCount   int          `json:"discardCount"`
	LastMove       *MoveResult  `json:"lastMove"`
	ShortcutsTaken []int        `json:"shortcutsTaken"`
	LandmarksHit   []int        `json:"landmarksHit"`
	StickyEscapes  []int        `json:"stickyEscapes"`
}

// MatchSummary is stored/broadcast when a Wonder Trail match finishes.
type MatchSummary struct {
	WinnerSeat     int        `json:"winnerSeat"`
	WinnerSeats    []int      `json:"winnerSeats"`
	IsTie          bool       `json:"isTie"`
	MoveCount      int        `json:"moveCount"`
	Theme          BoardTheme `json:"theme"`
	Positions      []int      `json:"positions"`
	ShortcutsTaken []int      `json:"shortcutsTaken"`
	LandmarksHit   []int      `json:"landmarksHit"`
	StickyEscapes  []int      `json:"stickyEscapes"`
}

// ActiveSeat implements cardrooms.GameState.
func (s *GameState) ActiveSeat() int {
	if s == nil {
		return -1
	}
	return s.Turn
}

// SyncSeat updates seat metadata safely without touching positions or deck order.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	seat.Index = seatIndex
	s.Seats[seatIndex] = seat
}

// BuildDeck constructs the standard 58-card Wonder Trail deck for board.
// 36 single color cards (6/color) + 18 double color cards (3/color) + 4 landmark cards.
func BuildDeck(board BoardDef) []Card {
	deck := make([]Card, 0, 54+len(board.Landmarks))
	for _, spec := range AllColors {
		for i := range 6 {
			deck = append(deck, Card{
				ID:    fmt.Sprintf("s-%s-%d", spec.Color, i+1),
				Kind:  CardKindSingle,
				Color: spec.Color,
				Shape: spec.Shape,
			})
		}
		for i := range 3 {
			deck = append(deck, Card{
				ID:    fmt.Sprintf("d-%s-%d", spec.Color, i+1),
				Kind:  CardKindDouble,
				Color: spec.Color,
				Shape: spec.Shape,
			})
		}
	}
	for _, lm := range board.Landmarks {
		deck = append(deck, Card{
			ID:           "lm-" + lm.ID,
			Kind:         CardKindLandmark,
			LandmarkID:   lm.ID,
			LandmarkName: lm.Name,
		})
	}
	return deck
}

func shuffleCards(deck []Card, seed uint64) {
	rng := cards.NewRNG(seed)
	for i := len(deck) - 1; i > 0; i-- {
		j := rng.Intn(i + 1)
		deck[i], deck[j] = deck[j], deck[i]
	}
}

// IsValidPawn reports whether pawnID belongs to the given board theme.
func IsValidPawn(theme BoardTheme, pawnID string) bool {
	return isValidPawnForBoard(GetBoardDef(theme), pawnID)
}

// ResolveSeatPawns returns seatCount unique, theme-valid pawn IDs honoring requested
// entries first and filling any missing, invalid, or duplicate entries in board order.
func ResolveSeatPawns(theme BoardTheme, seatCount int, requested []string) []string {
	if seatCount <= 0 {
		return []string{}
	}
	return assignSeatPawns(GetBoardDef(theme), seatCount, requested)
}

func assignSeatPawns(board BoardDef, seatCount int, requested []string) []string {
	out := make([]string, seatCount)
	used := make(map[string]bool, seatCount)
	for i := range seatCount {
		if i < len(requested) && isValidPawnForBoard(board, requested[i]) && !used[requested[i]] {
			out[i] = requested[i]
			used[requested[i]] = true
		}
	}
	for i := range seatCount {
		if out[i] != "" {
			continue
		}
		for _, p := range board.Pawns {
			if !used[p.ID] {
				out[i] = p.ID
				used[p.ID] = true
				break
			}
		}
		if out[i] == "" && len(board.Pawns) > 0 {
			out[i] = board.Pawns[i%len(board.Pawns)].ID
		}
	}
	return out
}

// NewGame creates a deterministic Wonder Trail match for 2–4 seats.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, errors.New("wonder trail requires 2 to 4 players")
	}
	opts = opts.Normalize()
	board := GetBoardDef(opts.Theme)
	deck := BuildDeck(board)
	shuffleCards(deck, seed)

	copiedSeats := make([]cards.Seat, len(seats))
	for i, seat := range seats {
		seat.Index = i
		copiedSeats[i] = seat
	}
	positions := make([]int, len(seats))
	for i := range positions {
		positions[i] = StartPosition
	}
	pawns := assignSeatPawns(board, len(seats), opts.SeatPawns)

	return &GameState{
		Seed:           seed,
		Theme:          opts.Theme,
		Options:        opts,
		Phase:          PhasePlaying,
		Seats:          copiedSeats,
		SeatPawns:      pawns,
		Positions:      positions,
		StickyTrapped:  make([]bool, len(seats)),
		Turn:           0,
		WinnerSeat:     -1,
		MoveCount:      0,
		ReshuffleCount: 0,
		Deck:           deck,
		Discard:        make([]Card, 0, len(deck)),
		LastMove:       nil,
		ShortcutsTaken: make([]int, len(seats)),
		LandmarksHit:   make([]int, len(seats)),
		StickyEscapes:  make([]int, len(seats)),
	}, nil
}

func cloneState(s *GameState) *GameState {
	cp := *s
	board := GetBoardDef(s.Theme)
	cp.Seats = append([]cards.Seat{}, s.Seats...)
	cp.SeatPawns = assignSeatPawns(board, len(s.Seats), s.SeatPawns)
	cp.Positions = append([]int{}, s.Positions...)
	cp.StickyTrapped = append([]bool{}, s.StickyTrapped...)
	cp.Deck = append([]Card{}, s.Deck...)
	cp.Discard = append([]Card{}, s.Discard...)
	cp.ShortcutsTaken = append([]int{}, s.ShortcutsTaken...)
	cp.LandmarksHit = append([]int{}, s.LandmarksHit...)
	cp.StickyEscapes = append([]int{}, s.StickyEscapes...)
	if len(s.Options.SeatPawns) > 0 {
		cp.Options.SeatPawns = append([]string{}, s.Options.SeatPawns...)
	}
	if s.LastMove != nil {
		lm := *s.LastMove
		lm.HopPath = append([]int{}, s.LastMove.HopPath...)
		lm.SkippedStickySeats = append([]int{}, s.LastMove.SkippedStickySeats...)
		if s.LastMove.ShortcutTaken != nil {
			sc := *s.LastMove.ShortcutTaken
			lm.ShortcutTaken = &sc
		}
		cp.LastMove = &lm
	}
	return &cp
}

func validateState(s *GameState) error {
	if s == nil {
		return errors.New("state is nil")
	}
	n := len(s.Seats)
	if n < 2 || n > 4 {
		return errors.New("invalid seat count")
	}
	if len(s.Positions) != n || len(s.StickyTrapped) != n || len(s.SeatPawns) != n {
		return errors.New("seat state length mismatch")
	}
	if len(s.ShortcutsTaken) != n || len(s.LandmarksHit) != n || len(s.StickyEscapes) != n {
		return errors.New("stats slice length mismatch")
	}
	if s.Turn < 0 || s.Turn >= n {
		return errors.New("turn out of range")
	}
	board := GetBoardDef(s.Theme)
	for _, pos := range s.Positions {
		if pos < StartPosition || pos > board.FinishIndex {
			return errors.New("pawn position out of bounds")
		}
	}
	if s.Phase != PhasePlaying && s.Phase != PhaseFinished {
		return errors.New("invalid phase")
	}
	if s.WinnerSeat < -1 || s.WinnerSeat >= n {
		return errors.New("winner seat out of range")
	}
	return nil
}

func findNextColorTile(board BoardDef, from int, color TileColor, count int) (found int, partial int) {
	partial = -1
	matches := 0
	for i := from + 1; i < board.FinishIndex; i++ {
		kind := board.Tiles[i].Kind
		if (kind == "color" || kind == "landmark") && board.Tiles[i].Color == color {
			matches++
			if matches == 1 {
				partial = i
			}
			if matches == count {
				return i, partial
			}
		}
	}
	return -1, partial
}

func buildHopRange(from, to int) []int {
	if to <= from {
		return []int{}
	}
	path := make([]int, 0, to-from)
	for i := from + 1; i <= to; i++ {
		path = append(path, i)
	}
	return path
}

func drawCard(s *GameState, board BoardDef) (Card, bool) {
	reshuffled := false
	if len(s.Deck) == 0 {
		if len(s.Discard) > 0 {
			s.Deck = append([]Card(nil), s.Discard...)
			s.Discard = s.Discard[:0]
		} else {
			s.Deck = BuildDeck(board)
		}
		s.ReshuffleCount++
		shuffleCards(s.Deck, s.Seed^(uint64(s.ReshuffleCount)*0x9e3779b97f4a7c15))
		reshuffled = true
	}
	card := s.Deck[0]
	s.Deck = s.Deck[1:]
	s.Discard = append(s.Discard, card)
	return card, reshuffled
}

func findLandmarkIndex(board BoardDef, landmarkID string) int {
	for _, lm := range board.Landmarks {
		if lm.ID == landmarkID {
			return lm.Index
		}
	}
	return -1
}

func advanceTurnSkippingSticky(s *GameState) (skippedAny bool, skippedSeats []int) {
	n := len(s.Seats)
	next := (s.Turn + 1) % n
	for range n {
		if !s.StickyTrapped[next] {
			s.Turn = next
			return skippedAny, skippedSeats
		}
		s.StickyTrapped[next] = false
		s.StickyEscapes[next]++
		skippedAny = true
		skippedSeats = append(skippedSeats, next)
		next = (next + 1) % n
	}
	s.Turn = next
	return skippedAny, skippedSeats
}

// ApplyAction validates and applies a draw_card action for seatIndex.
func ApplyAction(state *GameState, seatIndex int, action Action) (*GameState, []cards.BanterEvent, error) {
	if err := validateState(state); err != nil {
		return nil, nil, err
	}
	if state.Phase != PhasePlaying {
		return nil, nil, errors.New("game is already finished")
	}
	if seatIndex != state.Turn {
		return nil, nil, errors.New("not your turn")
	}
	if action.Type != ActionDrawCard {
		return nil, nil, fmt.Errorf("unsupported wonder trail action %q", action.Type)
	}

	next := cloneState(state)
	board := GetBoardDef(next.Theme)
	events := make([]cards.BanterEvent, 0, 3)

	isClassicSticky := next.Options.StickyMode == "classic"
	// Handle trapped player according to stickyMode.
	if next.StickyTrapped[seatIndex] && !isClassicSticky {
		next.StickyTrapped[seatIndex] = false
		next.StickyEscapes[seatIndex]++
		res := &MoveResult{
			SeatIndex:          seatIndex,
			StartIndex:         next.Positions[seatIndex],
			EndIndex:           next.Positions[seatIndex],
			HopPath:            []int{},
			SkippedStickyTurn:  true,
			SkippedStickySeats: []int{seatIndex},
			WinnerSeat:         -1,
		}
		advanceTurnSkippingSticky(next)
		next.LastMove = res
		events = append(events, EventTrailSticky)
		return next, events, nil
	}

	card, reshuffled := drawCard(next, board)
	startPos := next.Positions[seatIndex]
	if isClassicSticky && next.StickyTrapped[seatIndex] {
		tileColor := ""
		if startPos >= 0 && startPos < board.FinishIndex {
			tileColor = string(board.Tiles[startPos].Color)
		}
		canEscape := card.Kind == CardKindLandmark || (tileColor != "" && string(card.Color) == tileColor)
		if !canEscape {
			stickyTileName := ""
			if startPos >= 0 && startPos < board.FinishIndex {
				stickyTileName = board.Tiles[startPos].StickyName
			}
			next.MoveCount++
			res := &MoveResult{
				SeatIndex:          seatIndex,
				DrawnCard:          card,
				StartIndex:         startPos,
				EndIndex:           startPos,
				HopPath:            []int{},
				SkippedStickyTurn:  true,
				SkippedStickySeats: []int{seatIndex},
				StickyName:         stickyTileName,
				WinnerSeat:         -1,
				Reshuffled:         reshuffled,
			}
			next.Turn = (seatIndex + 1) % len(next.Seats)
			next.LastMove = res
			events = append(events, EventTrailSticky)
			return next, events, nil
		}
		next.StickyTrapped[seatIndex] = false
		next.StickyEscapes[seatIndex]++
	}
	endPos := startPos
	hopPath := []int{}
	var scTaken *ShortcutTaken
	landmarkJumped := false
	landmarkDir := ""
	landmarkStayed := false
	stickyTriggered := false
	stickyName := ""
	exactBlocked := false
	reachedFinish := false

	switch card.Kind {
	case CardKindSingle, CardKindDouble:
		needed := 1
		if card.Kind == CardKindDouble {
			needed = 2
		}
		target, partial := findNextColorTile(board, startPos, card.Color, needed)
		if target >= 0 {
			endPos = target
			hopPath = buildHopRange(startPos, endPos)
			if card.Kind == CardKindDouble {
				events = append(events, EventTrailDoubleCard)
			}
		} else if !next.Options.ExactFinish {
			endPos = board.FinishIndex
			hopPath = buildHopRange(startPos, endPos)
			reachedFinish = true
		} else {
			// ExactFinish enabled: final stretch matches the last colored tile before Finish.
			if card.Color == board.ExactFinishColor {
				endPos = board.FinishIndex
				hopPath = buildHopRange(startPos, endPos)
				reachedFinish = true
			} else if needed == 2 && partial >= 0 {
				endPos = partial
				hopPath = buildHopRange(startPos, endPos)
				events = append(events, EventTrailDoubleCard)
			} else {
				exactBlocked = true
			}
		}
	case CardKindLandmark:
		lmIdx := findLandmarkIndex(board, card.LandmarkID)
		if lmIdx >= 0 {
			if startPos < lmIdx {
				endPos = lmIdx
				hopPath = []int{lmIdx}
				landmarkJumped = true
				landmarkDir = "forward"
				next.LandmarksHit[seatIndex]++
				events = append(events, EventTrailLandmarkForward)
			} else if next.Options.ForwardOnlyLandmarks {
				landmarkStayed = true
			} else if startPos > lmIdx {
				endPos = lmIdx
				hopPath = []int{lmIdx}
				landmarkJumped = true
				landmarkDir = "backward"
				next.LandmarksHit[seatIndex]++
				events = append(events, EventTrailLandmarkBack)
			} else {
				landmarkStayed = true
			}
		}
	}

	// Post-landing effects (only when moving onto a non-finish tile).
	if !reachedFinish && endPos != startPos && endPos >= 0 && endPos < board.FinishIndex {
		landTile := board.Tiles[endPos]
		if landTile.ShortcutTo > endPos && landTile.ShortcutTo < board.FinishIndex {
			scTaken = &ShortcutTaken{
				From: endPos,
				To:   landTile.ShortcutTo,
				Name: landTile.Shortcut,
			}
			endPos = landTile.ShortcutTo
			next.ShortcutsTaken[seatIndex]++
			events = append(events, EventTrailShortcut)
		}
		if next.Options.StickySpaces && endPos < board.FinishIndex && board.Tiles[endPos].StickyName != "" {
			next.StickyTrapped[seatIndex] = true
			stickyTriggered = true
			stickyName = board.Tiles[endPos].StickyName
			events = append(events, EventTrailSticky)
		}
	}

	next.Positions[seatIndex] = endPos
	next.MoveCount++

	res := &MoveResult{
		SeatIndex:          seatIndex,
		DrawnCard:          card,
		StartIndex:         startPos,
		EndIndex:           endPos,
		HopPath:            hopPath,
		ShortcutTaken:      scTaken,
		LandmarkJumped:     landmarkJumped,
		LandmarkDirection:  landmarkDir,
		LandmarkStayedPut:  landmarkStayed,
		StickyTriggered:    stickyTriggered,
		StickyName:         stickyName,
		ExactFinishBlocked: exactBlocked,
		ReachedFinish:      reachedFinish,
		WinnerSeat:         -1,
		Reshuffled:         reshuffled,
	}

	if reachedFinish {
		next.Phase = PhaseFinished
		next.WinnerSeat = seatIndex
		res.WinnerSeat = seatIndex
		events = append(events, cards.EventWinRound)
	} else {
		if endPos >= board.FinishIndex-6 && endPos > startPos {
			events = append(events, EventTrailCloseFinish)
		}
		if isClassicSticky {
			next.Turn = (seatIndex + 1) % len(next.Seats)
		} else {
			skippedAny, skippedSeats := advanceTurnSkippingSticky(next)
			if skippedAny {
				res.SkippedStickyTurn = true
				res.SkippedStickySeats = skippedSeats
			}
		}
	}

	next.LastMove = res
	return next, events, nil
}

// SnapshotForSeat produces a deck-redacted SeatSnapshot safe for client/WebSocket broadcast.
func SnapshotForSeat(state *GameState, viewerSeat int) SeatSnapshot {
	if state == nil {
		return SeatSnapshot{
			Board:          GetBoardDef(ThemeCandyKingdom),
			Seats:          []cards.Seat{},
			SeatPawns:      []string{},
			Positions:      []int{},
			StickyTrapped:  []bool{},
			ViewerSeat:     viewerSeat,
			WinnerSeat:     -1,
			ShortcutsTaken: []int{},
			LandmarksHit:   []int{},
			StickyEscapes:  []int{},
		}
	}
	board := GetBoardDef(state.Theme)
	seats := append([]cards.Seat{}, state.Seats...)
	pawns := assignSeatPawns(board, len(state.Seats), state.SeatPawns)
	positions := append([]int{}, state.Positions...)
	sticky := append([]bool{}, state.StickyTrapped...)
	scTaken := append([]int{}, state.ShortcutsTaken...)
	lmHit := append([]int{}, state.LandmarksHit...)
	stEsc := append([]int{}, state.StickyEscapes...)
	var lastMove *MoveResult
	if state.LastMove != nil {
		lm := *state.LastMove
		lm.HopPath = append([]int{}, state.LastMove.HopPath...)
		lm.SkippedStickySeats = append([]int{}, state.LastMove.SkippedStickySeats...)
		if state.LastMove.ShortcutTaken != nil {
			sc := *state.LastMove.ShortcutTaken
			lm.ShortcutTaken = &sc
		}
		lastMove = &lm
	}
	return SeatSnapshot{
		Board:          board,
		Options:        state.Options,
		Phase:          state.Phase,
		Seats:          seats,
		SeatPawns:      pawns,
		Positions:      positions,
		StickyTrapped:  sticky,
		Turn:           state.Turn,
		ViewerSeat:     viewerSeat,
		WinnerSeat:     state.WinnerSeat,
		MoveCount:      state.MoveCount,
		DeckCount:      len(state.Deck),
		DiscardCount:   len(state.Discard),
		LastMove:       lastMove,
		ShortcutsTaken: scTaken,
		LandmarksHit:   lmHit,
		StickyEscapes:  stEsc,
	}
}

// Summary returns the public match summary for stats recording and victory UI.
func Summary(state *GameState) MatchSummary {
	if state == nil {
		return MatchSummary{
			WinnerSeat:     -1,
			WinnerSeats:    []int{},
			Positions:      []int{},
			ShortcutsTaken: []int{},
			LandmarksHit:   []int{},
			StickyEscapes:  []int{},
		}
	}
	winners := []int{}
	if state.WinnerSeat >= 0 {
		winners = []int{state.WinnerSeat}
	}
	return MatchSummary{
		WinnerSeat:     state.WinnerSeat,
		WinnerSeats:    winners,
		IsTie:          false,
		MoveCount:      state.MoveCount,
		Theme:          state.Theme,
		Positions:      append([]int(nil), state.Positions...),
		ShortcutsTaken: append([]int(nil), state.ShortcutsTaken...),
		LandmarksHit:   append([]int(nil), state.LandmarksHit...),
		StickyEscapes:  append([]int(nil), state.StickyEscapes...),
	}
}
