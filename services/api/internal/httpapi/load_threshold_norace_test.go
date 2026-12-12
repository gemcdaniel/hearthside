//go:build !race

package httpapi

import "time"

const loadTestMaxP95 = 100 * time.Millisecond
