// Package config loads and validates environment configuration for hearthside-api.
package config

import (
	"fmt"
	"log/slog"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Default configuration values for local development and containerized execution.
const (
	DefaultAddr                   = ":8080"
	DefaultDBPath                 = "./data/hearthside.db"
	DefaultPublicBaseURL          = "http://localhost:5173"
	DefaultCookieSecure           = true
	DefaultLogLevel               = slog.LevelInfo
	DefaultOIDCScopes             = "openid profile email"
	DefaultPuzzleSchedulerEnabled = true
	DefaultPuzzlePoolTarget       = 50
	DefaultPuzzlePoolLowWater     = 20
	DefaultPuzzlePoolMaxTotal     = 2000
	DefaultDailyLookaheadDays     = 7
	DefaultRateLimitEnabled       = true
	DefaultTrustedProxies         = "127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
)

// PuzzleConfig controls server-side puzzle bank generation and daily pre-generation.
type PuzzleConfig struct {
	SchedulerEnabled   bool
	PoolTarget         int
	PoolLowWater       int
	PoolMaxTotal       int
	DailyLookaheadDays int
}

// OIDCConfig holds optional generic OpenID Connect provider settings.
type OIDCConfig struct {
	IssuerURL    string
	ClientID     string
	ClientSecret string
	ProviderName string
	Scopes       []string
}

// Enabled reports whether an OIDC provider is configured.
func (o OIDCConfig) Enabled() bool {
	return o.IssuerURL != "" && o.ClientID != ""
}

// Config contains validated runtime settings for the Hearthside API server.
type Config struct {
	Addr                string
	DBPath              string
	WebDir              string
	PublicBaseURL       string
	PrivacyContactEmail string
	CookieSecure        bool
	LogLevel            slog.Level
	AdminEmail          string
	AuthInviteOnly      bool
	AuthAdminEmails     []string
	BootstrapToken      string
	TrustedProxies      []netip.Prefix
	RateLimitEnabled    bool
	TestAuthEnabled     bool
	CardTakeoverGraceMs int
	OIDC                OIDCConfig
	Puzzles             PuzzleConfig
}

// LookupFunc resolves environment variable names to values.
type LookupFunc func(string) (string, bool)

// Load reads configuration from process environment variables.
func Load() (Config, error) {
	return LoadFromLookup(os.LookupEnv)
}

// LoadFromLookup reads and validates configuration using the supplied lookup function.
func LoadFromLookup(lookup LookupFunc) (Config, error) {
	cfg := Config{
		Addr:             DefaultAddr,
		DBPath:           DefaultDBPath,
		PublicBaseURL:    DefaultPublicBaseURL,
		CookieSecure:     DefaultCookieSecure,
		LogLevel:         DefaultLogLevel,
		TrustedProxies:   DefaultTrustedProxyPrefixes(),
		RateLimitEnabled: DefaultRateLimitEnabled,
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_ADDR"); ok {
		cfg.Addr = v
	}
	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_DB_PATH"); ok {
		cfg.DBPath = v
	}
	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_WEB_DIR"); ok {
		cleaned := filepath.Clean(v)
		if err := validateWebDir(cleaned); err != nil {
			return Config{}, err
		}
		cfg.WebDir = cleaned
	}
	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_PUBLIC_BASE_URL"); ok {
		cfg.PublicBaseURL = strings.TrimRight(v, "/")
	}
	if err := validateHTTPURL("HEARTHSIDE_PUBLIC_BASE_URL", cfg.PublicBaseURL); err != nil {
		return Config{}, err
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_COOKIE_SECURE"); ok {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return Config{}, fmt.Errorf("invalid HEARTHSIDE_COOKIE_SECURE %q: %w", v, err)
		}
		cfg.CookieSecure = b
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_LOG_LEVEL"); ok {
		lvl, err := ParseLogLevel(v)
		if err != nil {
			return Config{}, fmt.Errorf("invalid HEARTHSIDE_LOG_LEVEL: %w", err)
		}
		cfg.LogLevel = lvl
	}

	var rawAdminLists []string
	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_ADMIN_EMAILS"); ok {
		rawAdminLists = append(rawAdminLists, v)
	}
	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_ADMIN_EMAIL"); ok {
		cfg.AdminEmail = strings.ToLower(strings.TrimSpace(v))
		rawAdminLists = append(rawAdminLists, v)
	}
	if len(rawAdminLists) > 0 {
		cfg.AuthAdminEmails = ParseEmailList(strings.Join(rawAdminLists, ","))
		if cfg.AdminEmail == "" && len(cfg.AuthAdminEmails) > 0 {
			cfg.AdminEmail = cfg.AuthAdminEmails[0]
		}
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_AUTH_INVITE_ONLY"); ok {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return Config{}, fmt.Errorf("invalid HEARTHSIDE_AUTH_INVITE_ONLY %q: %w", v, err)
		}
		cfg.AuthInviteOnly = b
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_PRIVACY_CONTACT_EMAIL"); ok {
		cfg.PrivacyContactEmail = strings.TrimSpace(v)
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_BOOTSTRAP_TOKEN"); ok {
		cfg.BootstrapToken = v
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_TRUSTED_PROXIES"); ok {
		prefixes, err := ParseTrustedProxies(v)
		if err != nil {
			return Config{}, fmt.Errorf("invalid HEARTHSIDE_TRUSTED_PROXIES: %w", err)
		}
		cfg.TrustedProxies = prefixes
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_RATE_LIMIT_ENABLED"); ok {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return Config{}, fmt.Errorf("invalid HEARTHSIDE_RATE_LIMIT_ENABLED %q: %w", v, err)
		}
		cfg.RateLimitEnabled = b
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_TEST_AUTH"); ok {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return Config{}, fmt.Errorf("invalid HEARTHSIDE_TEST_AUTH %q: %w", v, err)
		}
		cfg.TestAuthEnabled = b
	}
	if cfg.TestAuthEnabled && (cfg.CookieSecure || !IsLoopbackURL(cfg.PublicBaseURL)) {
		return Config{}, fmt.Errorf("HEARTHSIDE_TEST_AUTH requires HEARTHSIDE_COOKIE_SECURE=false and a loopback HEARTHSIDE_PUBLIC_BASE_URL")
	}
	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_CARD_TAKEOVER_GRACE_MS"); ok {
		ms, err := strconv.Atoi(v)
		if err != nil {
			return Config{}, fmt.Errorf("invalid HEARTHSIDE_CARD_TAKEOVER_GRACE_MS %q: %w", v, err)
		}
		cfg.CardTakeoverGraceMs = ms
	}

	oidcCfg, err := loadOIDC(lookup)
	if err != nil {
		return Config{}, err
	}
	cfg.OIDC = oidcCfg

	puzzleCfg, err := loadPuzzleConfig(lookup)
	if err != nil {
		return Config{}, err
	}
	cfg.Puzzles = puzzleCfg

	return cfg, nil
}

// ParseEmailList splits a comma-separated email list, normalizes entries to lowercase,
// skips empty entries, and deduplicates preserving order.
func ParseEmailList(raw string) []string {
	parts := strings.Split(raw, ",")
	seen := make(map[string]struct{}, len(parts))
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		norm := strings.ToLower(strings.TrimSpace(part))
		if norm == "" {
			continue
		}
		if _, exists := seen[norm]; exists {
			continue
		}
		seen[norm] = struct{}{}
		out = append(out, norm)
	}
	return out
}

// IsAdminEmail reports whether email (normalized) is present in adminEmails.
func IsAdminEmail(adminEmails []string, email string) bool {
	norm := strings.ToLower(strings.TrimSpace(email))
	if norm == "" {
		return false
	}
	for _, entry := range adminEmails {
		if strings.ToLower(strings.TrimSpace(entry)) == norm {
			return true
		}
	}
	return false
}

// AllAdminEmails returns the deduplicated, normalized list combining HEARTHSIDE_ADMIN_EMAILS
// and the legacy single-email HEARTHSIDE_ADMIN_EMAIL field.
func (c Config) AllAdminEmails() []string {
	parts := make([]string, 0, len(c.AuthAdminEmails)+1)
	parts = append(parts, c.AuthAdminEmails...)
	if strings.TrimSpace(c.AdminEmail) != "" {
		parts = append(parts, c.AdminEmail)
	}
	if len(parts) == 0 {
		return []string{}
	}
	return ParseEmailList(strings.Join(parts, ","))
}

// IsAdminEmail reports whether email (normalized) is configured in HEARTHSIDE_ADMIN_EMAILS
// or legacy HEARTHSIDE_ADMIN_EMAIL.
func (c Config) IsAdminEmail(email string) bool {
	return IsAdminEmail(c.AllAdminEmails(), email)
}

// ParseLogLevel parses a string log level name into slog.Level.
func ParseLogLevel(raw string) (slog.Level, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "debug":
		return slog.LevelDebug, nil
	case "info":
		return slog.LevelInfo, nil
	case "warn", "warning":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	default:
		return slog.LevelInfo, fmt.Errorf("unsupported log level %q (expected debug, info, warn, or error)", raw)
	}
}

func loadOIDC(lookup LookupFunc) (OIDCConfig, error) {
	issuer, _ := lookupNonEmpty(lookup, "HEARTHSIDE_OIDC_ISSUER_URL")
	clientID, _ := lookupNonEmpty(lookup, "HEARTHSIDE_OIDC_CLIENT_ID")
	clientSecret, _ := lookupNonEmpty(lookup, "HEARTHSIDE_OIDC_CLIENT_SECRET")
	providerName, _ := lookupNonEmpty(lookup, "HEARTHSIDE_OIDC_PROVIDER_NAME")
	rawScopes, hasScopes := lookupNonEmpty(lookup, "HEARTHSIDE_OIDC_SCOPES")

	// OIDC is cleanly disabled whenever either issuer URL or client ID is empty.
	if issuer == "" || clientID == "" {
		return OIDCConfig{}, nil
	}

	if err := validateHTTPURL("HEARTHSIDE_OIDC_ISSUER_URL", issuer); err != nil {
		return OIDCConfig{}, err
	}

	if providerName == "" {
		providerName = "SSO"
	}
	scopesStr := DefaultOIDCScopes
	if hasScopes {
		scopesStr = rawScopes
	}

	return OIDCConfig{
		IssuerURL:    strings.TrimRight(issuer, "/"),
		ClientID:     clientID,
		ClientSecret: clientSecret,
		ProviderName: providerName,
		Scopes:       strings.Fields(scopesStr),
	}, nil
}

// IsLoopbackURL reports whether raw parses as a URL pointing at localhost or a loopback IP.
func IsLoopbackURL(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if host == "localhost" {
		return true
	}
	addr, err := netip.ParseAddr(host)
	return err == nil && addr.Unmap().IsLoopback()
}

func validateHTTPURL(name, raw string) error {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return fmt.Errorf("%s must be a valid http or https URL (got %q)", name, raw)
	}
	return nil
}

func validateWebDir(dir string) error {
	info, err := os.Stat(dir)
	if err != nil {
		return fmt.Errorf("HEARTHSIDE_WEB_DIR %q is not accessible: %w", dir, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("HEARTHSIDE_WEB_DIR %q must be a directory", dir)
	}
	indexPath := filepath.Join(dir, "index.html")
	indexInfo, err := os.Stat(indexPath)
	if err != nil {
		return fmt.Errorf("HEARTHSIDE_WEB_DIR %q must contain index.html: %w", dir, err)
	}
	if indexInfo.IsDir() {
		return fmt.Errorf("HEARTHSIDE_WEB_DIR %q index.html must be a regular file", dir)
	}
	return nil
}

func lookupNonEmpty(lookup LookupFunc, key string) (string, bool) {
	v, ok := lookup(key)
	if !ok {
		return "", false
	}
	trimmed := strings.TrimSpace(v)
	if trimmed == "" {
		return "", false
	}
	return trimmed, true
}

func loadPuzzleConfig(lookup LookupFunc) (PuzzleConfig, error) {
	pc := PuzzleConfig{
		SchedulerEnabled:   DefaultPuzzleSchedulerEnabled,
		PoolTarget:         DefaultPuzzlePoolTarget,
		PoolLowWater:       DefaultPuzzlePoolLowWater,
		PoolMaxTotal:       DefaultPuzzlePoolMaxTotal,
		DailyLookaheadDays: DefaultDailyLookaheadDays,
	}

	if v, ok := lookupNonEmpty(lookup, "HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED"); ok {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return PuzzleConfig{}, fmt.Errorf("invalid HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED %q: %w", v, err)
		}
		pc.SchedulerEnabled = b
	}

	if err := parseBoundedInt(lookup, "HEARTHSIDE_PUZZLE_POOL_TARGET", 1, 10000, &pc.PoolTarget); err != nil {
		return PuzzleConfig{}, err
	}
	if err := parseBoundedInt(lookup, "HEARTHSIDE_PUZZLE_POOL_LOW_WATER", 0, 10000, &pc.PoolLowWater); err != nil {
		return PuzzleConfig{}, err
	}
	if err := parseBoundedInt(lookup, "HEARTHSIDE_PUZZLE_POOL_MAX_TOTAL", 1, 100000, &pc.PoolMaxTotal); err != nil {
		return PuzzleConfig{}, err
	}
	if err := parseBoundedInt(lookup, "HEARTHSIDE_DAILY_LOOKAHEAD_DAYS", 0, 365, &pc.DailyLookaheadDays); err != nil {
		return PuzzleConfig{}, err
	}

	if pc.PoolMaxTotal < pc.PoolTarget {
		return PuzzleConfig{}, fmt.Errorf(
			"HEARTHSIDE_PUZZLE_POOL_MAX_TOTAL (%d) must be >= HEARTHSIDE_PUZZLE_POOL_TARGET (%d)",
			pc.PoolMaxTotal, pc.PoolTarget,
		)
	}
	return pc, nil
}

func parseBoundedInt(lookup LookupFunc, key string, minVal, maxVal int, dst *int) error {
	raw, ok := lookupNonEmpty(lookup, key)
	if !ok {
		return nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return fmt.Errorf("invalid %s %q: %w", key, raw, err)
	}
	if n < minVal || n > maxVal {
		return fmt.Errorf("%s (%d) must be between %d and %d", key, n, minVal, maxVal)
	}
	*dst = n
	return nil
}

// DefaultTrustedProxyPrefixes returns the default loopback and private network CIDR prefixes trusted for forwarding headers.
func DefaultTrustedProxyPrefixes() []netip.Prefix {
	prefixes, err := ParseTrustedProxies(DefaultTrustedProxies)
	if err != nil {
		return nil
	}
	return prefixes
}

// ParseTrustedProxies parses a comma-separated list of CIDR prefixes or IP addresses.
// Passing an empty string returns DefaultTrustedProxyPrefixes; passing "none" disables proxy header trust.
func ParseTrustedProxies(raw string) ([]netip.Prefix, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ParseTrustedProxies(DefaultTrustedProxies)
	}
	if strings.EqualFold(trimmed, "none") {
		return nil, nil
	}

	parts := strings.Split(trimmed, ",")
	prefixes := make([]netip.Prefix, 0, len(parts))
	for _, part := range parts {
		token := strings.TrimSpace(part)
		if token == "" {
			return nil, fmt.Errorf("empty entry in trusted proxy list")
		}
		prefix, err := parseNormalizedPrefix(token)
		if err != nil {
			return nil, err
		}
		prefixes = append(prefixes, prefix)
	}
	return prefixes, nil
}

func parseNormalizedPrefix(token string) (netip.Prefix, error) {
	if strings.Contains(token, "/") {
		prefix, err := netip.ParsePrefix(token)
		if err != nil {
			return netip.Prefix{}, fmt.Errorf("invalid CIDR %q: %w", token, err)
		}
		addr := prefix.Addr()
		if addr.Is4In6() {
			unmapped := addr.Unmap()
			bits := max(prefix.Bits()-96, 0)
			return netip.PrefixFrom(unmapped, bits).Masked(), nil
		}
		return prefix.Masked(), nil
	}

	addr, err := netip.ParseAddr(token)
	if err != nil {
		return netip.Prefix{}, fmt.Errorf("invalid IP address %q: %w", token, err)
	}
	unmapped := addr.Unmap()
	return netip.PrefixFrom(unmapped, unmapped.BitLen()), nil
}
