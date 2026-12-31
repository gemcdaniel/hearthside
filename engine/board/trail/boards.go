package trail

// BoardTheme identifies one of Wonder Trail's three illustrated boards.
type BoardTheme string

const (
	// ThemeCandyKingdom is the default Candy Kingdom board.
	ThemeCandyKingdom BoardTheme = "candy_kingdom"
	// ThemeEnchantedWoodland is the Enchanted Woodland board.
	ThemeEnchantedWoodland BoardTheme = "enchanted_woodland"
	// ThemeStarlightSpaceway is the Starlight Spaceway board.
	ThemeStarlightSpaceway BoardTheme = "starlight_spaceway"
)

// TileColor identifies one of the 6 stepping-stone colors.
type TileColor string

// Tile colors paired with geometric accessibility icons.
const (
	ColorRed    TileColor = "red"
	ColorOrange TileColor = "orange"
	ColorYellow TileColor = "yellow"
	ColorGreen  TileColor = "green"
	ColorBlue   TileColor = "blue"
	ColorPurple TileColor = "purple"
)

// TileShape pairs each tile color with an accessible geometric icon.
type TileShape string

// Geometric accessibility shapes paired with the 6 tile colors.
const (
	ShapeCircle   TileShape = "circle"
	ShapeStar     TileShape = "star"
	ShapeDiamond  TileShape = "diamond"
	ShapeTriangle TileShape = "triangle"
	ShapeHeart    TileShape = "heart"
	ShapeClover   TileShape = "clover"
)

// ColorSpec pairs a stepping-stone color with its accessibility shape.
type ColorSpec struct {
	Color TileColor `json:"color"`
	Shape TileShape `json:"shape"`
}

// AllColors returns the 6 ordered Wonder Trail color+shape pairs.
var AllColors = [6]ColorSpec{
	{Color: ColorRed, Shape: ShapeCircle},
	{Color: ColorOrange, Shape: ShapeStar},
	{Color: ColorYellow, Shape: ShapeDiamond},
	{Color: ColorGreen, Shape: ShapeTriangle},
	{Color: ColorBlue, Shape: ShapeHeart},
	{Color: ColorPurple, Shape: ShapeClover},
}

// ShapeForColor returns the accessibility shape paired with color.
func ShapeForColor(color TileColor) TileShape {
	for _, spec := range AllColors {
		if spec.Color == color {
			return spec.Shape
		}
	}
	return ShapeCircle
}

// TileDef defines a single stepping stone along a Wonder Trail board.
type TileDef struct {
	Index      int       `json:"index"`
	Kind       string    `json:"kind"` // "color" | "landmark" | "finish"
	Color      TileColor `json:"color,omitempty"`
	Shape      TileShape `json:"shape,omitempty"`
	LandmarkID string    `json:"landmarkId,omitempty"`
	Label      string    `json:"label,omitempty"`
	StickyName string    `json:"stickyName,omitempty"`
	ShortcutTo int       `json:"shortcutTo,omitempty"` // > 0 when this tile is a shortcut entrance
	Shortcut   string    `json:"shortcutName,omitempty"`
}

// ShortcutDef defines a forward bridge/portal shortcut on a board.
type ShortcutDef struct {
	From int    `json:"from"`
	To   int    `json:"to"`
	Name string `json:"name"`
}

// LandmarkDef defines a named landmark tile jumpable by a Landmark Card.
type LandmarkDef struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Index int    `json:"index"`
}

// PawnDef defines a themed playing pawn for a board.
type PawnDef struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// BoardDef describes one complete Wonder Trail board definition.
type BoardDef struct {
	Theme            BoardTheme    `json:"theme"`
	Name             string        `json:"name"`
	FinishIndex      int           `json:"finishIndex"`
	FinishName       string        `json:"finishName"`
	ExactFinishColor TileColor     `json:"exactFinishColor"`
	ExactFinishShape TileShape     `json:"exactFinishShape"`
	Tiles            []TileDef     `json:"tiles"`
	Shortcuts        []ShortcutDef `json:"shortcuts"`
	Landmarks        []LandmarkDef `json:"landmarks"`
	StickySpaces     []int         `json:"stickySpaces"`
	Pawns            []PawnDef     `json:"pawns"`
}

const (
	// BoardTileCount is the default number of tiles on Candy Kingdom & Enchanted Woodland (0..54).
	BoardTileCount = 55
	// FinishTileIndex is the default index of the grand Finish tile on 55-tile boards.
	FinishTileIndex = BoardTileCount - 1
)

// NormalizeTheme returns a valid BoardTheme, defaulting to candy_kingdom.
func NormalizeTheme(raw BoardTheme) BoardTheme {
	switch raw {
	case ThemeCandyKingdom, ThemeEnchantedWoodland, ThemeStarlightSpaceway:
		return raw
	default:
		return ThemeCandyKingdom
	}
}

// ValidTheme reports whether raw is a known built-in BoardTheme.
func ValidTheme(raw BoardTheme) bool {
	return raw == ThemeCandyKingdom || raw == ThemeEnchantedWoodland || raw == ThemeStarlightSpaceway
}

type boardBlueprint struct {
	theme      BoardTheme
	name       string
	finishName string
	tileColors []TileColor
	shortcuts  []ShortcutDef
	landmarks  []LandmarkDef
	sticky     []struct {
		index int
		name  string
	}
	pawns []PawnDef
}

var candyWoodlandColors = []TileColor{
	ColorRed, ColorPurple, ColorYellow, ColorBlue, ColorOrange, ColorGreen,
	ColorRed, ColorPurple, ColorYellow, ColorGreen, ColorRed, ColorPurple,
	ColorYellow, ColorBlue, ColorOrange, ColorPurple, ColorOrange, ColorGreen,
	ColorBlue, ColorPurple, ColorYellow, ColorBlue, ColorOrange, ColorYellow,
	ColorGreen, ColorRed, ColorPurple, ColorBlue, ColorOrange, ColorYellow,
	ColorGreen, ColorRed, ColorPurple, ColorYellow, ColorBlue, ColorOrange,
	ColorGreen, ColorBlue, ColorPurple, ColorRed, ColorGreen, ColorYellow,
	ColorBlue, ColorRed, ColorGreen, ColorYellow, ColorBlue, ColorPurple,
	ColorOrange, ColorGreen, ColorOrange, ColorYellow, ColorPurple, ColorRed,
}

var starlightColors = []TileColor{
	ColorYellow, ColorRed, ColorPurple, ColorYellow, ColorBlue, ColorOrange, ColorPurple,
	ColorOrange, ColorGreen, ColorRed, ColorPurple, ColorYellow, ColorBlue, ColorOrange,
	ColorPurple, ColorBlue, ColorYellow, ColorGreen, ColorRed, ColorPurple, ColorOrange,
	ColorYellow, ColorOrange, ColorPurple, ColorYellow, ColorGreen, ColorBlue, ColorRed,
	ColorBlue, ColorYellow, ColorBlue, ColorPurple, ColorRed, ColorGreen, ColorOrange,
	ColorPurple, ColorBlue, ColorOrange, ColorPurple, ColorYellow, ColorBlue, ColorRed,
	ColorPurple, ColorGreen, ColorRed, ColorBlue, ColorYellow, ColorPurple, ColorOrange,
	ColorGreen, ColorYellow, ColorBlue, ColorRed, ColorPurple, ColorOrange, ColorYellow,
	ColorPurple, ColorRed, ColorBlue, ColorYellow, ColorGreen, ColorRed, ColorOrange,
	ColorGreen, ColorPurple, ColorGreen, ColorOrange, ColorYellow, ColorPurple, ColorBlue,
	ColorRed, ColorGreen, ColorYellow, ColorPurple, ColorRed, ColorOrange, ColorBlue,
	ColorYellow, ColorRed,
}

var boardBlueprints = map[BoardTheme]boardBlueprint{
	ThemeCandyKingdom: {
		theme:      ThemeCandyKingdom,
		name:       "Candy Kingdom",
		finishName: "Candy Castle",
		tileColors: candyWoodlandColors,
		shortcuts: []ShortcutDef{
			{From: 5, To: 21, Name: "Rainbow Bridge"},
			{From: 17, To: 20, Name: "Gumdrop Pass"},
		},
		landmarks: []LandmarkDef{
			{ID: "peppermint_woods", Name: "Peppermint Woods", Index: 2},
			{ID: "lollipop_woods", Name: "Lollipop Woods", Index: 15},
			{ID: "gumdrop_mountain", Name: "Gumdrop Mountain", Index: 32},
			{ID: "ice_cream_sea", Name: "Ice Cream Sea", Index: 38},
		},
		sticky: []struct {
			index int
			name  string
		}{
			{index: 23, name: "Peanut Brittle Stick"},
			{index: 48, name: "Molasses Swamp"},
		},
		pawns: []PawnDef{
			{ID: "gingerbread", Label: "Gingerbread"},
			{ID: "cupcake", Label: "Cupcake"},
			{ID: "gummy_bear", Label: "Gummy Bear"},
			{ID: "peppermint", Label: "Peppermint"},
		},
	},
	ThemeEnchantedWoodland: {
		theme:      ThemeEnchantedWoodland,
		name:       "Enchanted Woodland",
		finishName: "Treehouse Keep",
		tileColors: candyWoodlandColors,
		shortcuts: []ShortcutDef{
			{From: 5, To: 21, Name: "Fallen Log Shortcut"},
			{From: 17, To: 20, Name: "Firefly Bridge Shortcut"},
		},
		landmarks: []LandmarkDef{
			{ID: "acorn_hollow", Name: "Acorn Hollow", Index: 2},
			{ID: "mushroom_grove", Name: "Mushroom Grove", Index: 15},
			{ID: "bramble_woods", Name: "Bramble Woods", Index: 32},
			{ID: "mossy_marsh", Name: "Mossy Marsh", Index: 45},
		},
		sticky: []struct {
			index int
			name  string
		}{
			{index: 23, name: "Muddy Puddle"},
			{index: 48, name: "Mossy Marsh Bog"},
		},
		pawns: []PawnDef{
			{ID: "fox", Label: "Fox"},
			{ID: "owl", Label: "Owl"},
			{ID: "bear", Label: "Bear"},
			{ID: "hedgehog", Label: "Hedgehog"},
		},
	},
	ThemeStarlightSpaceway: {
		theme:      ThemeStarlightSpaceway,
		name:       "Starlight Spaceway",
		finishName: "Starlight Station",
		tileColors: starlightColors,
		shortcuts: []ShortcutDef{
			{From: 6, To: 35, Name: "Wormhole Shortcut"},
			{From: 12, To: 26, Name: "Solar Slingshot Shortcut"},
		},
		landmarks: []LandmarkDef{
			{ID: "moon_crater", Name: "Moon Crater", Index: 4},
			{ID: "comet_ridge", Name: "Comet Ridge", Index: 23},
			{ID: "cosmic_arc", Name: "Cosmic Arc", Index: 47},
			{ID: "saturn_rings", Name: "Saturn Rings", Index: 63},
		},
		sticky: []struct {
			index int
			name  string
		}{
			{index: 19, name: "Asteroid Field"},
			{index: 74, name: "Gravity Well"},
		},
		pawns: []PawnDef{
			{ID: "rocket", Label: "Rocket"},
			{ID: "astronaut", Label: "Astronaut"},
			{ID: "little_alien", Label: "Little Alien"},
			{ID: "ringed_planet", Label: "Ringed Planet"},
		},
	},
}

// AllThemes returns all three built-in BoardTheme IDs in display order.
func AllThemes() []BoardTheme {
	return []BoardTheme{
		ThemeCandyKingdom,
		ThemeEnchantedWoodland,
		ThemeStarlightSpaceway,
	}
}

// GetBoardDef returns a fresh copy of the BoardDef for theme.
func GetBoardDef(theme BoardTheme) BoardDef {
	bp := boardBlueprints[NormalizeTheme(theme)]
	totalTiles := len(bp.tileColors) + 1
	finishIdx := totalTiles - 1
	tiles := make([]TileDef, totalTiles)
	landmarkByIdx := make(map[int]LandmarkDef, len(bp.landmarks))
	for _, lm := range bp.landmarks {
		landmarkByIdx[lm.Index] = lm
	}
	shortcutByFrom := make(map[int]ShortcutDef, len(bp.shortcuts))
	for _, sc := range bp.shortcuts {
		shortcutByFrom[sc.From] = sc
	}
	stickyByIdx := make(map[int]string, len(bp.sticky))
	stickyIndices := make([]int, 0, len(bp.sticky))
	for _, st := range bp.sticky {
		stickyByIdx[st.index] = st.name
		stickyIndices = append(stickyIndices, st.index)
	}

	for i := range totalTiles {
		if i == finishIdx {
			tiles[i] = TileDef{
				Index: i,
				Kind:  "finish",
				Label: bp.finishName,
			}
			continue
		}
		color := bp.tileColors[i]
		shape := ShapeForColor(color)
		if lm, ok := landmarkByIdx[i]; ok {
			tiles[i] = TileDef{
				Index:      i,
				Kind:       "landmark",
				Color:      color,
				Shape:      shape,
				LandmarkID: lm.ID,
				Label:      lm.Name,
			}
			continue
		}
		t := TileDef{
			Index: i,
			Kind:  "color",
			Color: color,
			Shape: shape,
		}
		if sc, ok := shortcutByFrom[i]; ok {
			t.ShortcutTo = sc.To
			t.Shortcut = sc.Name
		}
		if name, ok := stickyByIdx[i]; ok {
			t.StickyName = name
		}
		tiles[i] = t
	}

	exactTile := tiles[finishIdx-1]
	shortcuts := make([]ShortcutDef, len(bp.shortcuts))
	copy(shortcuts, bp.shortcuts)
	landmarks := make([]LandmarkDef, len(bp.landmarks))
	copy(landmarks, bp.landmarks)
	pawns := make([]PawnDef, len(bp.pawns))
	copy(pawns, bp.pawns)

	return BoardDef{
		Theme:            bp.theme,
		Name:             bp.name,
		FinishIndex:      finishIdx,
		FinishName:       bp.finishName,
		ExactFinishColor: exactTile.Color,
		ExactFinishShape: exactTile.Shape,
		Tiles:            tiles,
		Shortcuts:        shortcuts,
		Landmarks:        landmarks,
		StickySpaces:     stickyIndices,
		Pawns:            pawns,
	}
}

func isValidPawnForBoard(board BoardDef, pawnID string) bool {
	for _, p := range board.Pawns {
		if p.ID == pawnID {
			return true
		}
	}
	return false
}
