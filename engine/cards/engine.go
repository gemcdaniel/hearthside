// Package cards provides pure-Go card decks, deterministic shuffling,
// seat/turn management, hidden-hand redaction, and the 8-character CPU cast
// and banter engine shared by all Hearthside v3.0.0 card games.
package cards

// EngineVersion identifies the shared card engine schema and RNG contract.
const EngineVersion = "1.0.0"

// MaxSafeJSRNGState is 2^53 - 1 so uint64 RNGState values survive JS JSON round-trips losslessly.
const MaxSafeJSRNGState uint64 = (1 << 53) - 1

// MaskSafeRNGState truncates v to 53 bits for lossless Go WASM <-> JS JSON serialization.
func MaskSafeRNGState(v uint64) uint64 {
	return v & MaxSafeJSRNGState
}

// Version returns the shared card engine version string.
func Version() string {
	return EngineVersion
}

// RNG is a self-contained SplitMix64 deterministic pseudorandom generator.
// Identical seeds yield byte-for-byte identical outputs across native Go and WASM.
type RNG struct {
	state uint64
}

// NewRNG initializes a deterministic SplitMix64 generator from seed.
func NewRNG(seed uint64) *RNG {
	return &RNG{state: seed}
}

// Uint64 returns the next pseudorandom uint64 value.
func (r *RNG) Uint64() uint64 {
	r.state += 0x9e3779b97f4a7c15
	z := r.state
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return z ^ (z >> 31)
}

// Intn returns a deterministic pseudorandom int in [0, n).
// Returns 0 if n <= 0.
func (r *RNG) Intn(n int) int {
	if n <= 0 {
		return 0
	}
	return int(r.Uint64() % uint64(n))
}

// Float64 returns a deterministic pseudorandom float64 in [0.0, 1.0).
func (r *RNG) Float64() float64 {
	const denom = float64(1 << 53)
	return float64(r.Uint64()>>11) / denom
}
