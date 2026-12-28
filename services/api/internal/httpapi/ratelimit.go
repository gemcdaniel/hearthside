package httpapi

import (
	"math"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/config"
)

const (
	authRatePerMinute     = 10.0
	authBurst             = 20
	standardRatePerMinute = 120.0
	standardBurst         = 40

	rateLimitMaxBuckets   = 10000
	rateLimitStaleAfter   = 10 * time.Minute
	rateLimitCleanupEvery = 1 * time.Minute
)

type rateLimitTier int

const (
	tierExempt rateLimitTier = iota
	tierAuth
	tierStandard
)

type tokenBucket struct {
	tokens     float64
	lastRefill time.Time
	lastSeen   time.Time
}

// RateLimiter implements a thread-safe, memory-bounded per-key token-bucket limiter.
type RateLimiter struct {
	mu           sync.Mutex
	ratePerSec   float64
	burst        float64
	now          func() time.Time
	staleAfter   time.Duration
	cleanupEvery time.Duration
	maxBuckets   int
	lastSweep    time.Time
	buckets      map[string]*tokenBucket
}

// NewRateLimiter constructs an in-memory token-bucket RateLimiter.
func NewRateLimiter(ratePerMinute float64, burst int, now func() time.Time) *RateLimiter {
	if ratePerMinute <= 0 {
		ratePerMinute = 1
	}
	if burst < 1 {
		burst = 1
	}
	if now == nil {
		now = time.Now
	}
	return &RateLimiter{
		ratePerSec:   ratePerMinute / 60.0,
		burst:        float64(burst),
		now:          now,
		staleAfter:   rateLimitStaleAfter,
		cleanupEvery: rateLimitCleanupEvery,
		maxBuckets:   rateLimitMaxBuckets,
		buckets:      make(map[string]*tokenBucket),
	}
}

// Allow checks whether a request for key may proceed and returns the retry delay if denied.
func (rl *RateLimiter) Allow(key string) (bool, time.Duration) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	current := rl.now()
	if rl.lastSweep.IsZero() || current.Sub(rl.lastSweep) >= rl.cleanupEvery {
		rl.sweepStaleLocked(current)
	}

	b, exists := rl.buckets[key]
	if !exists {
		if len(rl.buckets) >= rl.maxBuckets {
			rl.sweepStaleLocked(current)
		}
		if len(rl.buckets) >= rl.maxBuckets {
			rl.evictOldestLocked()
		}
		b = &tokenBucket{
			tokens:     rl.burst,
			lastRefill: current,
			lastSeen:   current,
		}
		rl.buckets[key] = b
	} else {
		elapsed := current.Sub(b.lastRefill).Seconds()
		if elapsed > 0 {
			b.tokens = math.Min(rl.burst, b.tokens+elapsed*rl.ratePerSec)
		}
		b.lastRefill = current
		b.lastSeen = current
	}

	if b.tokens >= 1.0 {
		b.tokens -= 1.0
		return true, 0
	}

	deficit := 1.0 - b.tokens
	waitSecs := max(int(math.Ceil(deficit/rl.ratePerSec)), 1)
	return false, time.Duration(waitSecs) * time.Second
}

func (rl *RateLimiter) bucketCount() int {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	return len(rl.buckets)
}

func (rl *RateLimiter) sweepStaleLocked(current time.Time) {
	for k, b := range rl.buckets {
		if current.Sub(b.lastSeen) > rl.staleAfter {
			delete(rl.buckets, k)
		}
	}
	rl.lastSweep = current
}

func (rl *RateLimiter) evictOldestLocked() {
	var oldestKey string
	var oldestTime time.Time
	first := true
	for k, b := range rl.buckets {
		if first || b.lastSeen.Before(oldestTime) {
			oldestKey = k
			oldestTime = b.lastSeen
			first = false
		}
	}
	if !first {
		delete(rl.buckets, oldestKey)
	}
}

// RateLimitMiddleware applies per-client tiered rate limits on API endpoints while
// exempting /api/v1/healthz and static PWA assets.
func RateLimitMiddleware(cfg config.Config, now func() time.Time, next http.Handler) http.Handler {
	if !cfg.RateLimitEnabled {
		return next
	}

	authLimiter := NewRateLimiter(authRatePerMinute, authBurst, now)
	standardLimiter := NewRateLimiter(standardRatePerMinute, standardBurst, now)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tier := classifyRateLimitTier(r.URL.Path)
		if tier == tierExempt {
			next.ServeHTTP(w, r)
			return
		}

		clientIP := extractClientIP(r, cfg.TrustedProxies)
		limiter := standardLimiter
		if tier == tierAuth {
			limiter = authLimiter
		}

		allowed, retryAfter := limiter.Allow(clientIP)
		if !allowed {
			secs := max(int(retryAfter.Seconds()), 1)
			w.Header().Set("Retry-After", strconv.Itoa(secs))
			WriteError(w, r, http.StatusTooManyRequests, "rate_limited", "too many requests; please try again shortly")
			return
		}

		next.ServeHTTP(w, r)
	})
}

func classifyRateLimitTier(urlPath string) rateLimitTier {
	if urlPath == "/api/v1/healthz" {
		return tierExempt
	}
	if urlPath != "/api" && !strings.HasPrefix(urlPath, "/api/") {
		return tierExempt
	}

	switch {
	case urlPath == "/api/v1/auth/login",
		urlPath == "/api/v1/auth/register",
		urlPath == "/api/v1/auth/bootstrap",
		urlPath == "/api/v1/auth/test-login",
		urlPath == "/api/v1/card-stats/record",
		urlPath == "/api/v1/solitaire/record",
		strings.HasPrefix(urlPath, "/api/v1/auth/oidc/"),
		urlPath == "/api/v1/invites",
		strings.HasPrefix(urlPath, "/api/v1/invites/"),
		urlPath == "/api/v1/household/invites",
		strings.HasPrefix(urlPath, "/api/v1/household/invites/"):
		return tierAuth
	default:
		return tierStandard
	}
}

func extractClientIP(r *http.Request, trusted []netip.Prefix) string {
	peer := parseRemoteAddr(r.RemoteAddr)
	if !peer.IsValid() {
		return "unknown"
	}

	// Only inspect forwarding headers when the immediate TCP peer is a configured trusted proxy.
	if !isTrustedIP(peer, trusted) {
		return peer.String()
	}

	if xffValues := r.Header.Values("X-Forwarded-For"); len(xffValues) > 0 {
		if hops, ok := parseForwardedForHops(xffValues); ok && len(hops) > 0 {
			for i := len(hops) - 1; i >= 0; i-- {
				if !isTrustedIP(hops[i], trusted) {
					return hops[i].String()
				}
			}
			return hops[0].String()
		}
		return peer.String()
	}

	if xRealIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); xRealIP != "" {
		if addr := parseAddrToken(xRealIP); addr.IsValid() {
			return addr.String()
		}
	}

	return peer.String()
}

func parseRemoteAddr(remoteAddr string) netip.Addr {
	trimmed := strings.TrimSpace(remoteAddr)
	if trimmed == "" {
		return netip.Addr{}
	}
	if host, _, err := net.SplitHostPort(trimmed); err == nil {
		trimmed = host
	}
	return parseAddrToken(trimmed)
}

func parseAddrToken(raw string) netip.Addr {
	cleaned := strings.Trim(strings.TrimSpace(raw), "[]")
	if cleaned == "" {
		return netip.Addr{}
	}
	addr, err := netip.ParseAddr(cleaned)
	if err != nil {
		return netip.Addr{}
	}
	return addr.Unmap()
}

func parseForwardedForHops(values []string) ([]netip.Addr, bool) {
	joined := strings.Join(values, ",")
	parts := strings.Split(joined, ",")
	hops := make([]netip.Addr, 0, len(parts))
	for _, part := range parts {
		addr := parseAddrToken(part)
		if !addr.IsValid() {
			return nil, false
		}
		hops = append(hops, addr)
	}
	return hops, true
}

func isTrustedIP(addr netip.Addr, trusted []netip.Prefix) bool {
	if !addr.IsValid() {
		return false
	}
	unmapped := addr.Unmap()
	for _, prefix := range trusted {
		if prefix.Contains(unmapped) {
			return true
		}
	}
	return false
}
