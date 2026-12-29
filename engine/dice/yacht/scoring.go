package yacht

// Category identifies one of the 13 Yacht Dice scorecard rows.
type Category string

// Upper and lower section scorecard categories.
const (
	CatOnes          Category = "ones"
	CatTwos          Category = "twos"
	CatThrees        Category = "threes"
	CatFours         Category = "fours"
	CatFives         Category = "fives"
	CatSixes         Category = "sixes"
	CatThreeOfAKind  Category = "three_of_a_kind"
	CatFourOfAKind   Category = "four_of_a_kind"
	CatFullHouse     Category = "full_house"
	CatSmallStraight Category = "small_straight"
	CatLargeStraight Category = "large_straight"
	CatYacht         Category = "yacht"
	CatChance        Category = "chance"
)

// UpperBonusThreshold is the upper subtotal required for the +35 bonus.
const UpperBonusThreshold = 63

// UpperBonusPoints is awarded when upper subtotal >= 63.
const UpperBonusPoints = 35

// YachtBonusPoints is awarded for each extra 5-of-a-kind after scoring 50 in Yacht.
const YachtBonusPoints = 100

var allCategories = []Category{
	CatOnes, CatTwos, CatThrees, CatFours, CatFives, CatSixes,
	CatThreeOfAKind, CatFourOfAKind, CatFullHouse, CatSmallStraight,
	CatLargeStraight, CatYacht, CatChance,
}

var upperCategories = []Category{
	CatOnes, CatTwos, CatThrees, CatFours, CatFives, CatSixes,
}

// AllCategories returns all 13 scorecard categories in display order.
func AllCategories() []Category {
	out := make([]Category, len(allCategories))
	copy(out, allCategories)
	return out
}

// IsValidCategory reports whether cat is one of the 13 Yacht categories.
func IsValidCategory(cat Category) bool {
	for _, c := range allCategories {
		if c == cat {
			return true
		}
	}
	return false
}

// IsUpperCategory reports whether cat belongs to the upper section.
func IsUpperCategory(cat Category) bool {
	for _, c := range upperCategories {
		if c == cat {
			return true
		}
	}
	return false
}

func upperFaceForCategory(cat Category) int {
	switch cat {
	case CatOnes:
		return 1
	case CatTwos:
		return 2
	case CatThrees:
		return 3
	case CatFours:
		return 4
	case CatFives:
		return 5
	case CatSixes:
		return 6
	default:
		return 0
	}
}

func categoryForFace(face int) Category {
	switch face {
	case 1:
		return CatOnes
	case 2:
		return CatTwos
	case 3:
		return CatThrees
	case 4:
		return CatFours
	case 5:
		return CatFives
	case 6:
		return CatSixes
	default:
		return ""
	}
}

// Scorecard tracks one player's 13 category entries and computed totals.
type Scorecard struct {
	Entries    map[Category]int `json:"entries"`
	UpperTotal int              `json:"upperTotal"`
	UpperBonus int              `json:"upperBonus"`
	LowerTotal int              `json:"lowerTotal"`
	YachtBonus int              `json:"yachtBonus"`
	GrandTotal int              `json:"grandTotal"`
}

// NewScorecard returns an empty scorecard.
func NewScorecard() Scorecard {
	return Scorecard{Entries: make(map[Category]int, 13)}
}

func cloneScorecard(sc Scorecard) Scorecard {
	entries := make(map[Category]int, len(sc.Entries))
	for k, v := range sc.Entries {
		entries[k] = v
	}
	sc.Entries = entries
	return sc
}

// RecomputeTotals updates UpperTotal, UpperBonus, LowerTotal, and GrandTotal.
func (sc *Scorecard) RecomputeTotals() {
	upper := 0
	for _, c := range upperCategories {
		if v, ok := sc.Entries[c]; ok {
			upper += v
		}
	}
	bonus := 0
	if upper >= UpperBonusThreshold {
		bonus = UpperBonusPoints
	}
	lower := 0
	for _, c := range allCategories {
		if IsUpperCategory(c) {
			continue
		}
		if v, ok := sc.Entries[c]; ok {
			lower += v
		}
	}
	sc.UpperTotal = upper
	sc.UpperBonus = bonus
	sc.LowerTotal = lower
	sc.GrandTotal = upper + bonus + lower + sc.YachtBonus
}

func faceCounts(dice [5]int) (counts [7]int, sum int) {
	for _, d := range dice {
		if d >= 1 && d <= 6 {
			counts[d]++
			sum += d
		}
	}
	return counts, sum
}

// IsFiveOfAKind reports whether all 5 dice share the same valid face (1..6).
func IsFiveOfAKind(dice [5]int) (bool, int) {
	if dice[0] < 1 || dice[0] > 6 {
		return false, 0
	}
	for i := 1; i < 5; i++ {
		if dice[i] != dice[0] {
			return false, 0
		}
	}
	return true, dice[0]
}

// IsJokerEligible reports whether a bonus Yacht qualifies as a Joker in lower categories.
func IsJokerEligible(dice [5]int, sc Scorecard, yachtBonusEnabled bool) bool {
	if !yachtBonusEnabled {
		return false
	}
	isYacht, face := IsFiveOfAKind(dice)
	if !isYacht {
		return false
	}
	if _, scoredYacht := sc.Entries[CatYacht]; !scoredYacht {
		return false
	}
	_, upperFilled := sc.Entries[categoryForFace(face)]
	return upperFilled
}

func hasStraight(counts [7]int, length int) bool {
	run := 0
	for face := 1; face <= 6; face++ {
		if counts[face] > 0 {
			run++
			if run >= length {
				return true
			}
		} else {
			run = 0
		}
	}
	return false
}

// ScoreCategory computes the authoritative score for committing dice into cat.
func ScoreCategory(dice [5]int, cat Category, sc Scorecard, yachtBonusEnabled bool) int {
	counts, sum := faceCounts(dice)
	isYacht, _ := IsFiveOfAKind(dice)
	joker := IsJokerEligible(dice, sc, yachtBonusEnabled)

	switch cat {
	case CatOnes, CatTwos, CatThrees, CatFours, CatFives, CatSixes:
		face := upperFaceForCategory(cat)
		return counts[face] * face
	case CatThreeOfAKind:
		for f := 1; f <= 6; f++ {
			if counts[f] >= 3 {
				return sum
			}
		}
		if joker {
			return sum
		}
		return 0
	case CatFourOfAKind:
		for f := 1; f <= 6; f++ {
			if counts[f] >= 4 {
				return sum
			}
		}
		if joker {
			return sum
		}
		return 0
	case CatFullHouse:
		if joker {
			return 25
		}
		has3, has2 := false, false
		for f := 1; f <= 6; f++ {
			switch counts[f] {
			case 3:
				has3 = true
			case 2:
				has2 = true
			}
		}
		if has3 && has2 {
			return 25
		}
		return 0
	case CatSmallStraight:
		if joker || hasStraight(counts, 4) {
			return 30
		}
		return 0
	case CatLargeStraight:
		if joker || hasStraight(counts, 5) {
			return 40
		}
		return 0
	case CatYacht:
		if isYacht {
			return 50
		}
		return 0
	case CatChance:
		return sum
	default:
		return 0
	}
}

// PreviewScores computes potential scores for every open category given the current roll.
func PreviewScores(dice [5]int, sc Scorecard, yachtBonusEnabled bool) map[Category]int {
	out := make(map[Category]int, 13)
	for _, cat := range allCategories {
		if _, taken := sc.Entries[cat]; taken {
			continue
		}
		out[cat] = ScoreCategory(dice, cat, sc, yachtBonusEnabled)
	}
	return out
}
