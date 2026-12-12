//go:build race

package httpapi

import "time"

// Pure-Go modernc.org/sqlite runs ~14x slower under Go's race detector;
// keep a generous ceiling under -race so 2-vCPU CI runners never flake while
// non-race runs enforce the strict 100ms p95 SLA.
const loadTestMaxP95 = 500 * time.Millisecond
