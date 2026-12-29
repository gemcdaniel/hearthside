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
	// BoardTileCount is the number of tiles on every built-in Wonder Trail board (0..67).
	BoardTileCount = 68
	// FinishTileIndex is the index of the grand Finish tile.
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
	theme       BoardTheme
	name        string
	finishName  string
	colorOffset int
	shortcuts   []ShortcutDef
	landmarks   []LandmarkDef
	sticky      []struct {
		index int
		name  string
	}
	pawns []PawnDef
}

var boardBlueprints = map[BoardTheme]boardBlueprint{
	ThemeCandyKingdom: {
		theme:       ThemeCandyKingdom,
		name:        "Candy Kingdom",
		finishName:  "Candy Castle",
		colorOffset: 0,
		shortcuts: []ShortcutDef{
			{From: 5, To: 21, Name: "Rainbow Bridge"},
			{From: 33, To: 47, Name: "Gumdrop Pass"},
		},
		landmarks: []LandmarkDef{
			{ID: "peppermint_woods", Name: "Peppermint Woods", Index: 11},
			{ID: "gumdrop_hill", Name: "Gumdrop Hill", Index: 25},
			{ID: "ice_cream_float", Name: "Ice Cream Float", Index: 41},
			{ID: "lollipop_plaza", Name: "Lollipop Plaza", Index: 55},
		},
		sticky: []struct {
			index int
			name  string
		}{
			{index: 29, name: "Chocolate Swamp"},
			{index: 51, name: "Licorice Patch"},
		},
		pawns: []PawnDef{
			{ID: "gingerbread", Label: "Gingerbread"},
			{ID: "cupcake", Label: "Cupcake"},
			{ID: "gummy_bear", Label: "Gummy Bear"},
			{ID: "peppermint", Label: "Peppermint"},
		},
	},
	ThemeEnchantedWoodland: {
		theme:       ThemeEnchantedWoodland,
		name:        "Enchanted Woodland",
		finishName:  "Treehouse Keep",
		colorOffset: 2,
		shortcuts: []ShortcutDef{
			{From: 7, To: 23, Name: "Fallen Log"},
			{From: 35, To: 49, Name: "Firefly Stream"},
		},
		landmarks: []LandmarkDef{
			{ID: "acorn_hollow", Name: "Acorn Hollow", Index: 13},
			{ID: "mushroom_grove", Name: "Mushroom Grove", Index: 28},
			{ID: "honey_log", Name: "Honey Log", Index: 43},
			{ID: "berry_clearing", Name: "Berry Clearing", Index: 57},
		},
		sticky: []struct {
			index int
			name  string
		}{
			{index: 31, name: "Muddy Puddle"},
			{index: 53, name: "Bramble Patch"},
		},
		pawns: []PawnDef{
			{ID: "fox", Label: "Fox"},
			{ID: "owl", Label: "Owl"},
			{ID: "bear", Label: "Bear"},
			{ID: "hedgehog", Label: "Hedgehog"},
		},
	},
	ThemeStarlightSpaceway: {
		theme:       ThemeStarlightSpaceway,
		name:        "Starlight Spaceway",
		finishName:  "Starlight Station",
		colorOffset: 4,
		shortcuts: []ShortcutDef{
			{From: 6, To: 22, Name: "Wormhole Jump"},
			{From: 34, To: 48, Name: "Solar Slingshot"},
		},
		landmarks: []LandmarkDef{
			{ID: "moon_crater", Name: "Moon Crater", Index: 10},
			{ID: "comet_ridge", Name: "Comet Ridge", Index: 26},
			{ID: "saturn_rings", Name: "Saturn Rings", Index: 42},
			{ID: "nebula_cove", Name: "Nebula Cove", Index: 56},
		},
		sticky: []struct {
			index int
			name  string
		}{
			{index: 30, name: "Asteroid Field"},
			{index: 52, name: "Gravity Well"},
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
	tiles := make([]TileDef, BoardTileCount)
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

	colorIdx := bp.colorOffset
	for i := range BoardTileCount {
		if i == FinishTileIndex {
			tiles[i] = TileDef{
				Index: i,
				Kind:  "finish",
				Label: bp.finishName,
			}
			continue
		}
		if lm, ok := landmarkByIdx[i]; ok {
			tiles[i] = TileDef{
				Index:      i,
				Kind:       "landmark",
				LandmarkID: lm.ID,
				Label:      lm.Name,
			}
			continue
		}
		spec := AllColors[colorIdx%len(AllColors)]
		colorIdx++
		t := TileDef{
			Index: i,
			Kind:  "color",
			Color: spec.Color,
			Shape: spec.Shape,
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

	exactTile := tiles[FinishTileIndex-1]
	shortcuts := make([]ShortcutDef, len(bp.shortcuts))
	copy(shortcuts, bp.shortcuts)
	landmarks := make([]LandmarkDef, len(bp.landmarks))
	copy(landmarks, bp.landmarks)
	pawns := make([]PawnDef, len(bp.pawns))
	copy(pawns, bp.pawns)

	return BoardDef{
		Theme:            bp.theme,
		Name:             bp.name,
		FinishIndex:      FinishTileIndex,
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
