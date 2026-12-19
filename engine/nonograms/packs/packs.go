// Package packs stores curated, family-friendly cozy pixel-art Nonogram pictures
// across 5x5 (Easy), 10x10 (Medium), and 15x15 (Hard) sizes.
// Every picture in this catalog is validated by unit tests to be 100% uniquely line-solvable.
package packs

import "errors"

// Picture describes one curated Nonogram pixel-art puzzle.
type Picture struct {
	ID       string
	Title    string
	Category string
	Size     int
	Rows     []string
}

// ErrInvalidPicture indicates a malformed curated picture definition.
var ErrInvalidPicture = errors.New("invalid curated nonogram picture")

// ParseGrid converts a Picture's ASCII Rows ('#' = filled, '.' = empty) into a flat boolean slice.
func ParseGrid(pic Picture) ([]bool, error) {
	if pic.Size <= 0 || len(pic.Rows) != pic.Size {
		return nil, ErrInvalidPicture
	}
	grid := make([]bool, pic.Size*pic.Size)
	for r, row := range pic.Rows {
		if len(row) != pic.Size {
			return nil, ErrInvalidPicture
		}
		base := r * pic.Size
		for c := range pic.Size {
			switch row[c] {
			case '#':
				grid[base+c] = true
			case '.':
				grid[base+c] = false
			default:
				return nil, ErrInvalidPicture
			}
		}
	}
	return grid, nil
}

// EntriesForSize returns all curated pictures matching size (5, 10, or 15).
func EntriesForSize(size int) []Picture {
	switch size {
	case 5:
		return easy5x5
	case 10:
		return medium10x10
	case 15:
		return hard15x15
	default:
		return nil
	}
}

// All returns a combined slice of all curated pictures across every size.
func All() []Picture {
	total := len(easy5x5) + len(medium10x10) + len(hard15x15)
	out := make([]Picture, 0, total)
	out = append(out, easy5x5...)
	out = append(out, medium10x10...)
	out = append(out, hard15x15...)
	return out
}

var easy5x5 = []Picture{
	{
		ID: "curated-5-heart", Title: "Heart", Category: "cozy", Size: 5,
		Rows: []string{
			".#.#.",
			"#####",
			"#####",
			".###.",
			"..#..",
		},
	},
	{
		ID: "curated-5-house", Title: "Cottage", Category: "cozy", Size: 5,
		Rows: []string{
			"..#..",
			".###.",
			"#####",
			"##.##",
			"##.##",
		},
	},
	{
		ID: "curated-5-arrow", Title: "Up Arrow", Category: "cozy", Size: 5,
		Rows: []string{
			"..#..",
			".###.",
			"#####",
			"..#..",
			"..#..",
		},
	},
	{
		ID: "curated-5-cup", Title: "Tea Cup", Category: "food", Size: 5,
		Rows: []string{
			"####.",
			"#####",
			"####.",
			"###..",
			".###.",
		},
	},
	{
		ID: "curated-5-tree", Title: "Pine Tree", Category: "nature", Size: 5,
		Rows: []string{
			"..#..",
			".###.",
			"#####",
			".###.",
			"..#..",
		},
	},
	{
		ID: "curated-5-boat", Title: "Sailboat", Category: "cozy", Size: 5,
		Rows: []string{
			"..#..",
			"..##.",
			".####",
			"#####",
			".###.",
		},
	},
	{
		ID: "curated-5-star", Title: "Star", Category: "nature", Size: 5,
		Rows: []string{
			"..#..",
			"#####",
			".###.",
			".#.#.",
			"#...#",
		},
	},
	{
		ID: "curated-5-mushroom", Title: "Toadstool", Category: "nature", Size: 5,
		Rows: []string{
			".###.",
			"#####",
			"#####",
			"..#..",
			".###.",
		},
	},
	{
		ID: "curated-5-crown", Title: "Crown", Category: "cozy", Size: 5,
		Rows: []string{
			"#.#.#",
			"#####",
			"#####",
			"#####",
			".###.",
		},
	},
	{
		ID: "curated-5-cat", Title: "Cat Face", Category: "animals", Size: 5,
		Rows: []string{
			"#...#",
			"#####",
			"#.#.#",
			"#####",
			".###.",
		},
	},
	{
		ID: "curated-5-note", Title: "Music Note", Category: "cozy", Size: 5,
		Rows: []string{
			"..###",
			"..#..",
			"..#..",
			"###..",
			"###..",
		},
	},
	{
		ID: "curated-5-candle", Title: "Candle", Category: "cozy", Size: 5,
		Rows: []string{
			"..#..",
			"..#..",
			".###.",
			".###.",
			"#####",
		},
	},
	{
		ID: "curated-5-apple", Title: "Apple", Category: "food", Size: 5,
		Rows: []string{
			"..##.",
			".###.",
			"#####",
			"#####",
			".###.",
		},
	},
	{
		ID: "curated-5-moon", Title: "Crescent Moon", Category: "nature", Size: 5,
		Rows: []string{
			".####",
			".##..",
			"##...",
			".##..",
			"..###",
		},
	},
	{
		ID: "curated-5-tulip", Title: "Tulip", Category: "nature", Size: 5,
		Rows: []string{
			"#.#.#",
			"#####",
			".###.",
			"..#..",
			".###.",
		},
	},
	{
		ID: "curated-5-mug", Title: "Cocoa Mug", Category: "food", Size: 5,
		Rows: []string{
			"###..",
			"#####",
			"####.",
			"#####",
			"###..",
		},
	},
}

var medium10x10 = []Picture{
	{
		ID: "curated-10-heart", Title: "Big Heart", Category: "cozy", Size: 10,
		Rows: []string{
			"..##..##..",
			".########.",
			"##########",
			"##########",
			"##########",
			".########.",
			"..######..",
			"...####...",
			"....##....",
			"..........",
		},
	},
	{
		ID: "curated-10-cottage", Title: "Warm Cottage", Category: "cozy", Size: 10,
		Rows: []string{
			"....##....",
			"...####...",
			"..######..",
			".########.",
			"##########",
			".###..###.",
			".###..###.",
			".########.",
			".###..###.",
			".###..###.",
		},
	},
	{
		ID: "curated-10-mug", Title: "Steaming Mug", Category: "food", Size: 10,
		Rows: []string{
			"..#..#..#.",
			"...#..#...",
			".#######..",
			".########.",
			".#######.#",
			".#######.#",
			".########.",
			".#######..",
			"..#####...",
			".#######..",
		},
	},
	{
		ID: "curated-10-pine", Title: "Evergreen", Category: "nature", Size: 10,
		Rows: []string{
			"....##....",
			"...####...",
			"..######..",
			"...####...",
			"..######..",
			".########.",
			"##########",
			".########.",
			"....##....",
			"...####...",
		},
	},
	{
		ID: "curated-10-sailboat", Title: "River Boat", Category: "cozy", Size: 10,
		Rows: []string{
			"....##....",
			"....###...",
			"....####..",
			"...#####..",
			"..######..",
			"....##....",
			"##########",
			".########.",
			"..######..",
			"..........",
		},
	},
	{
		ID: "curated-10-mushroom", Title: "Red Cap", Category: "nature", Size: 10,
		Rows: []string{
			"...####...",
			"..######..",
			".###..###.",
			"##########",
			"##..##..##",
			"##########",
			"...####...",
			"...####...",
			"...####...",
			"..######..",
		},
	},
	{
		ID: "curated-10-duck", Title: "Duckling", Category: "animals", Size: 10,
		Rows: []string{
			"...###....",
			"..#####...",
			"..#.####..",
			"..#####...",
			"...####...",
			".#######..",
			"#########.",
			"#########.",
			".#######..",
			"..#####...",
		},
	},
	{
		ID: "curated-10-fish", Title: "Goldfish", Category: "animals", Size: 10,
		Rows: []string{
			"..........",
			"...###....",
			"..#####..#",
			".######.##",
			"##########",
			"##########",
			".######.##",
			"..#####..#",
			"...###....",
			"..........",
		},
	},
	{
		ID: "curated-10-cupcake", Title: "Cupcake", Category: "food", Size: 10,
		Rows: []string{
			"....##....",
			"...####...",
			"..######..",
			".########.",
			"##########",
			".########.",
			".###..###.",
			"..##..##..",
			"..######..",
			"..######..",
		},
	},
	{
		ID: "curated-10-apple", Title: "Orchard Apple", Category: "food", Size: 10,
		Rows: []string{
			".....##...",
			"....###...",
			"..###.##..",
			".########.",
			"##########",
			"##########",
			"##########",
			".########.",
			"..######..",
			"...####...",
		},
	},
	{
		ID: "curated-10-tulip", Title: "Garden Tulip", Category: "nature", Size: 10,
		Rows: []string{
			".##.##.##.",
			".########.",
			".########.",
			"..######..",
			"...####...",
			"....##.##.",
			"##..#####.",
			".#####....",
			"..####....",
			"...##.....",
		},
	},
	{
		ID: "curated-10-crown", Title: "Royal Crown", Category: "cozy", Size: 10,
		Rows: []string{
			"#...##...#",
			"##..##..##",
			"###.##.###",
			"##########",
			"##########",
			"##.####.##",
			"##########",
			"##########",
			".########.",
			".########.",
		},
	},
	{
		ID: "curated-10-owl", Title: "Little Owl", Category: "animals", Size: 10,
		Rows: []string{
			".##....##.",
			".########.",
			"##..##..##",
			"##.#..#.##",
			"####..####",
			".########.",
			"###.##.###",
			"###.##.###",
			".########.",
			"..##..##..",
		},
	},
	{
		ID: "curated-10-teapot", Title: "Teapot", Category: "cozy", Size: 10,
		Rows: []string{
			"...####...",
			"....##....",
			"..######..",
			".########.",
			"##########",
			"##.#####.#",
			"##.######.",
			".#######..",
			"..######..",
			"..######..",
		},
	},
	{
		ID: "curated-10-leaf", Title: "Maple Leaf", Category: "nature", Size: 10,
		Rows: []string{
			"....##....",
			"...####...",
			"##.####.##",
			"##########",
			".########.",
			"..######..",
			"...####...",
			"....##....",
			"....##....",
			"....###...",
		},
	},
	{
		ID: "curated-10-lantern", Title: "Lantern", Category: "cozy", Size: 10,
		Rows: []string{
			"...####...",
			"..#....#..",
			"..######..",
			".########.",
			".##.##.##.",
			".##.##.##.",
			".##.##.##.",
			".########.",
			"..######..",
			".########.",
		},
	},
}

var hard15x15 = []Picture{
	{
		ID: "curated-15-heart", Title: "Hearth Heart", Category: "cozy", Size: 15,
		Rows: []string{
			"..####...####..",
			".######.######.",
			"###############",
			"###############",
			"###############",
			"###############",
			".#############.",
			"..###########..",
			"...#########...",
			"....#######....",
			".....#####.....",
			"......###......",
			".......#.......",
			"....#######....",
			"....#######....",
		},
	},
	{
		ID: "curated-15-cabin", Title: "Forest Cabin", Category: "cozy", Size: 15,
		Rows: []string{
			".......#.......",
			"......###......",
			".....#####.....",
			"....#######....",
			"...#########...",
			"..###########..",
			".#############.",
			"###############",
			".####.###.####.",
			".####.###.####.",
			".#############.",
			".####.###.####.",
			".####.###.####.",
			".#############.",
			"###############",
		},
	},
	{
		ID: "curated-15-mug", Title: "Morning Cocoa", Category: "food", Size: 15,
		Rows: []string{
			"...#...#...#...",
			"....#...#...#..",
			"...#...#...#...",
			".###########...",
			".###########...",
			".#############.",
			".###########.##",
			".###########.##",
			".###########.##",
			".#############.",
			".###########...",
			"..#########....",
			"...#######.....",
			".###########...",
			"..#########....",
		},
	},
	{
		ID: "curated-15-tree", Title: "Mountain Pine", Category: "nature", Size: 15,
		Rows: []string{
			".......#.......",
			"......###......",
			".....#####.....",
			"....#######....",
			".....#####.....",
			"....#######....",
			"...#########...",
			"..###########..",
			"....#######....",
			"...#########...",
			"..###########..",
			".#############.",
			"......###......",
			"......###......",
			"....#######....",
		},
	},
	{
		ID: "curated-15-lighthouse", Title: "Lighthouse", Category: "cozy", Size: 15,
		Rows: []string{
			"......###......",
			".....#####.....",
			".....#...#.....",
			".....#####.....",
			"......###......",
			".....#####.....",
			".....#####.....",
			"....#######....",
			"....###.###....",
			"....#######....",
			"...#########...",
			"...#########...",
			"..###########..",
			".#############.",
			"###############",
		},
	},
	{
		ID: "curated-15-mushroom", Title: "Woodland Cap", Category: "nature", Size: 15,
		Rows: []string{
			".....#####.....",
			"...#########...",
			"..####...####..",
			".#####...#####.",
			"###############",
			"###...###...###",
			"###...###...###",
			"###############",
			".#############.",
			".....#####.....",
			".....#####.....",
			".....#####.....",
			"....#######....",
			"....#######....",
			"...#########...",
		},
	},
	{
		ID: "curated-15-boat", Title: "Schooner", Category: "cozy", Size: 15,
		Rows: []string{
			".......#.......",
			"......###......",
			"......####.....",
			"......#####....",
			".....######....",
			"....#######....",
			"...########....",
			"..#########....",
			".......#.......",
			"###############",
			".#############.",
			"..###########..",
			"...#########...",
			".###.###.###.#.",
			"..###.###.###..",
		},
	},
	{
		ID: "curated-15-owl", Title: "Night Owl", Category: "animals", Size: 15,
		Rows: []string{
			"..###.....###..",
			"..####...####..",
			".#############.",
			".###...#...###.",
			".##.###.###.##.",
			".##.###.###.##.",
			".###...#...###.",
			".######.######.",
			"..####...####..",
			".#############.",
			".###.#####.###.",
			".###.#####.###.",
			"..###########..",
			"...###...###...",
			"..####...####..",
		},
	},
	{
		ID: "curated-15-cupcake", Title: "Berry Cupcake", Category: "food", Size: 15,
		Rows: []string{
			"......###......",
			".....#####.....",
			"....#######....",
			"...#########...",
			"..###########..",
			".#############.",
			"###############",
			".#############.",
			".###..###..###.",
			".###..###..###.",
			"..##..###..##..",
			"..###########..",
			"..###########..",
			"...#########...",
			"...#########...",
		},
	},
	{
		ID: "curated-15-apple", Title: "Honeycrisp", Category: "food", Size: 15,
		Rows: []string{
			"........##.....",
			".......###.....",
			"......###..##..",
			"...####..####..",
			"..############.",
			".##############",
			"###############",
			"###############",
			"###############",
			"###############",
			".##############",
			".#############.",
			"..###########..",
			"...####.####...",
			"....###.###....",
		},
	},
	{
		ID: "curated-15-cat", Title: "Cozy Cat", Category: "animals", Size: 15,
		Rows: []string{
			".###.......###.",
			".####.....####.",
			".#####...#####.",
			".#############.",
			"###..#####..###",
			"###..#####..###",
			"###############",
			"######.#.######",
			".#############.",
			"..###########..",
			"..###########..",
			"...###...###...",
			"...###...###...",
			"..####...####..",
			"..####...####..",
		},
	},
	{
		ID: "curated-15-fish", Title: "Koi Fish", Category: "animals", Size: 15,
		Rows: []string{
			"......###......",
			"....#######....",
			"...#########...",
			"..###########.#",
			".############.#",
			"##############.",
			"###############",
			"###############",
			"##############.",
			".############.#",
			"..###########.#",
			"...#########...",
			"....#######....",
			"......###......",
			"......###......",
		},
	},
	{
		ID: "curated-15-flower", Title: "Sunflower", Category: "nature", Size: 15,
		Rows: []string{
			".....#####.....",
			"..###.###.###..",
			".#############.",
			".####.###.####.",
			"####.#####.####",
			"###.#######.###",
			"####.#####.####",
			".####.###.####.",
			".#############.",
			"..###.###.###..",
			".....#####.....",
			".......#.......",
			"...###.#.###...",
			"....#######....",
			"......###......",
		},
	},
	{
		ID: "curated-15-crown", Title: "Hearth Crown", Category: "cozy", Size: 15,
		Rows: []string{
			"#......#......#",
			"##....###....##",
			"###...###...###",
			"####.#####.####",
			"###############",
			"###############",
			"###.#######.###",
			"###.#######.###",
			"###############",
			"###############",
			".#############.",
			".#############.",
			"..###########..",
			"..###########..",
			"..###########..",
		},
	},
	{
		ID: "curated-15-lantern", Title: "Porch Lantern", Category: "cozy", Size: 15,
		Rows: []string{
			".....#####.....",
			"....#.....#....",
			"...#########...",
			"..###########..",
			".#############.",
			"..###.###.###..",
			"..###.###.###..",
			"..###.###.###..",
			"..###.###.###..",
			"..###.###.###..",
			".#############.",
			"..###########..",
			"...#########...",
			"..###########..",
			".#############.",
		},
	},
}
