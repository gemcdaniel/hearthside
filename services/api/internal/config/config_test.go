package config

import (
	"log/slog"
	"net/netip"
	"os"
	"path/filepath"
	"testing"
)

func mapLookup(values map[string]string) LookupFunc {
	return func(key string) (string, bool) {
		v, ok := values[key]
		return v, ok
	}
}

func TestLoadDefaults(t *testing.T) {
	cfg, err := LoadFromLookup(mapLookup(map[string]string{}))
	if err != nil {
		t.Fatalf("LoadFromLookup returned unexpected error: %v", err)
	}

	if cfg.Addr != DefaultAddr {
		t.Fatalf("Addr = %q, want %q", cfg.Addr, DefaultAddr)
	}
	if cfg.DBPath != DefaultDBPath {
		t.Fatalf("DBPath = %q, want %q", cfg.DBPath, DefaultDBPath)
	}
	if cfg.PublicBaseURL != DefaultPublicBaseURL {
		t.Fatalf("PublicBaseURL = %q, want %q", cfg.PublicBaseURL, DefaultPublicBaseURL)
	}
	if !cfg.CookieSecure {
		t.Fatalf("CookieSecure = false, want true")
	}
	if cfg.LogLevel != slog.LevelInfo {
		t.Fatalf("LogLevel = %v, want %v", cfg.LogLevel, slog.LevelInfo)
	}
	if cfg.OIDC.Enabled() {
		t.Fatalf("OIDC.Enabled() = true, want false")
	}
	if cfg.BootstrapToken != "" {
		t.Fatalf("BootstrapToken = %q, want empty", cfg.BootstrapToken)
	}
	if cfg.WebDir != "" {
		t.Fatalf("WebDir = %q, want empty", cfg.WebDir)
	}
	if !cfg.RateLimitEnabled {
		t.Fatalf("RateLimitEnabled = false, want true")
	}
	if len(cfg.TrustedProxies) != 5 {
		t.Fatalf("len(TrustedProxies) = %d, want 5", len(cfg.TrustedProxies))
	}
	if !cfg.TrustedProxies[0].Contains(netip.MustParseAddr("127.0.0.1")) {
		t.Fatalf("expected default TrustedProxies to match 127.0.0.1")
	}
	if !cfg.Puzzles.SchedulerEnabled || cfg.Puzzles.PoolTarget != DefaultPuzzlePoolTarget ||
		cfg.Puzzles.PoolLowWater != DefaultPuzzlePoolLowWater ||
		cfg.Puzzles.PoolMaxTotal != DefaultPuzzlePoolMaxTotal ||
		cfg.Puzzles.DailyLookaheadDays != DefaultDailyLookaheadDays {
		t.Fatalf("unexpected default Puzzles config: %+v", cfg.Puzzles)
	}
}

func TestLoadCustomAndOIDC(t *testing.T) {
	webDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(webDir, "index.html"), []byte("<!doctype html>"), 0o600); err != nil {
		t.Fatalf("write index.html failed: %v", err)
	}

	cfg, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_ADDR":                     ":9090",
		"HEARTHSIDE_DB_PATH":                  "/data/custom.db",
		"HEARTHSIDE_WEB_DIR":                  webDir,
		"HEARTHSIDE_PUBLIC_BASE_URL":          "https://hearthside.example.com/",
		"HEARTHSIDE_COOKIE_SECURE":            "false",
		"HEARTHSIDE_LOG_LEVEL":                "debug",
		"HEARTHSIDE_BOOTSTRAP_TOKEN":          "bootstrap-secret",
		"HEARTHSIDE_OIDC_ISSUER_URL":          "https://accounts.google.com/",
		"HEARTHSIDE_OIDC_CLIENT_ID":           "client-123",
		"HEARTHSIDE_OIDC_PROVIDER_NAME":       "Google",
		"HEARTHSIDE_OIDC_SCOPES":              "openid email",
		"HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED": "false",
		"HEARTHSIDE_PUZZLE_POOL_TARGET":       "25",
		"HEARTHSIDE_PUZZLE_POOL_LOW_WATER":    "5",
		"HEARTHSIDE_PUZZLE_POOL_MAX_TOTAL":    "500",
		"HEARTHSIDE_DAILY_LOOKAHEAD_DAYS":     "3",
	}))
	if err != nil {
		t.Fatalf("LoadFromLookup returned unexpected error: %v", err)
	}
	if cfg.Puzzles.SchedulerEnabled || cfg.Puzzles.PoolTarget != 25 || cfg.Puzzles.PoolLowWater != 5 || cfg.Puzzles.PoolMaxTotal != 500 || cfg.Puzzles.DailyLookaheadDays != 3 {
		t.Fatalf("unexpected custom Puzzles config: %+v", cfg.Puzzles)
	}

	if cfg.Addr != ":9090" {
		t.Fatalf("Addr = %q, want :9090", cfg.Addr)
	}
	if cfg.DBPath != "/data/custom.db" {
		t.Fatalf("DBPath = %q, want /data/custom.db", cfg.DBPath)
	}
	if cfg.WebDir != filepath.Clean(webDir) {
		t.Fatalf("WebDir = %q, want %q", cfg.WebDir, filepath.Clean(webDir))
	}
	if cfg.PublicBaseURL != "https://hearthside.example.com" {
		t.Fatalf("PublicBaseURL = %q", cfg.PublicBaseURL)
	}
	if cfg.CookieSecure {
		t.Fatalf("CookieSecure = true, want false")
	}
	if cfg.LogLevel != slog.LevelDebug {
		t.Fatalf("LogLevel = %v, want debug", cfg.LogLevel)
	}
	if cfg.BootstrapToken != "bootstrap-secret" {
		t.Fatalf("BootstrapToken = %q, want bootstrap-secret", cfg.BootstrapToken)
	}
	if !cfg.OIDC.Enabled() {
		t.Fatalf("OIDC.Enabled() = false, want true")
	}
	if cfg.OIDC.IssuerURL != "https://accounts.google.com" {
		t.Fatalf("OIDC.IssuerURL = %q", cfg.OIDC.IssuerURL)
	}
	if len(cfg.OIDC.Scopes) != 2 || cfg.OIDC.Scopes[0] != "openid" || cfg.OIDC.Scopes[1] != "email" {
		t.Fatalf("OIDC.Scopes = %v", cfg.OIDC.Scopes)
	}
}

func TestLoadOIDCDisabledWhenIncomplete(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
	}{
		{
			name: "only scopes and provider name set",
			env: map[string]string{
				"HEARTHSIDE_OIDC_PROVIDER_NAME": "Google",
				"HEARTHSIDE_OIDC_SCOPES":        "openid profile email",
			},
		},
		{
			name: "missing client id",
			env: map[string]string{
				"HEARTHSIDE_OIDC_ISSUER_URL": "https://idp.example.com",
			},
		},
		{
			name: "missing issuer url",
			env: map[string]string{
				"HEARTHSIDE_OIDC_CLIENT_ID": "abc",
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg, err := LoadFromLookup(mapLookup(tc.env))
			if err != nil {
				t.Fatalf("expected OIDC to cleanly disable without error, got: %v", err)
			}
			if cfg.OIDC.Enabled() {
				t.Fatalf("OIDC.Enabled() = true, want false")
			}
		})
	}
}

func TestLoadWebDirValidationErrors(t *testing.T) {
	emptyDir := t.TempDir()
	regularFile := filepath.Join(emptyDir, "not-a-dir")
	if err := os.WriteFile(regularFile, []byte("hi"), 0o600); err != nil {
		t.Fatalf("write file failed: %v", err)
	}

	for _, tc := range []struct {
		name string
		val  string
	}{
		{name: "missing path", val: filepath.Join(emptyDir, "missing")},
		{name: "not a directory", val: regularFile},
		{name: "missing index.html", val: emptyDir},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := LoadFromLookup(mapLookup(map[string]string{"HEARTHSIDE_WEB_DIR": tc.val})); err == nil {
				t.Fatalf("expected error for HEARTHSIDE_WEB_DIR=%q, got nil", tc.val)
			}
		})
	}
}

func TestLoadValidationErrors(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
	}{
		{
			name: "invalid public url",
			env:  map[string]string{"HEARTHSIDE_PUBLIC_BASE_URL": "ftp://example.com"},
		},
		{
			name: "invalid cookie secure bool",
			env:  map[string]string{"HEARTHSIDE_COOKIE_SECURE": "sometimes"},
		},
		{
			name: "invalid log level",
			env:  map[string]string{"HEARTHSIDE_LOG_LEVEL": "verbose"},
		},
		{
			name: "oidc invalid issuer url",
			env: map[string]string{
				"HEARTHSIDE_OIDC_ISSUER_URL": "not-a-url",
				"HEARTHSIDE_OIDC_CLIENT_ID":  "abc",
			},
		},
		{
			name: "puzzle max total below target",
			env: map[string]string{
				"HEARTHSIDE_PUZZLE_POOL_TARGET":    "100",
				"HEARTHSIDE_PUZZLE_POOL_MAX_TOTAL": "50",
			},
		},
		{
			name: "invalid puzzle scheduler bool",
			env:  map[string]string{"HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED": "nope"},
		},
		{
			name: "invalid rate limit bool",
			env:  map[string]string{"HEARTHSIDE_RATE_LIMIT_ENABLED": "sometimes"},
		},
		{
			name: "invalid trusted proxy cidr",
			env:  map[string]string{"HEARTHSIDE_TRUSTED_PROXIES": "127.0.0.1,not-an-ip"},
		},
		{
			name: "empty segment in trusted proxy list",
			env:  map[string]string{"HEARTHSIDE_TRUSTED_PROXIES": "10.0.0.0/8,,192.168.0.0/16"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := LoadFromLookup(mapLookup(tc.env)); err == nil {
				t.Fatalf("expected validation error for %s, got nil", tc.name)
			}
		})
	}
}

func TestTrustedProxiesAndRateLimitToggle(t *testing.T) {
	cfg, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_RATE_LIMIT_ENABLED": "false",
		"HEARTHSIDE_TRUSTED_PROXIES":    "172.18.0.2, 100.64.0.0/10, ::ffff:192.0.2.10/128",
	}))
	if err != nil {
		t.Fatalf("LoadFromLookup failed: %v", err)
	}
	if cfg.RateLimitEnabled {
		t.Fatalf("RateLimitEnabled = true, want false")
	}
	if len(cfg.TrustedProxies) != 3 {
		t.Fatalf("len(TrustedProxies) = %d, want 3", len(cfg.TrustedProxies))
	}
	if !cfg.TrustedProxies[0].Contains(netip.MustParseAddr("172.18.0.2")) {
		t.Fatalf("expected bare IP to parse as /32 prefix")
	}
	if !cfg.TrustedProxies[2].Contains(netip.MustParseAddr("192.0.2.10")) {
		t.Fatalf("expected v4-mapped v6 prefix to normalize to IPv4 /32")
	}

	noneCfg, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_TRUSTED_PROXIES": "none",
	}))
	if err != nil {
		t.Fatalf("LoadFromLookup(none) failed: %v", err)
	}
	if len(noneCfg.TrustedProxies) != 0 {
		t.Fatalf("expected empty TrustedProxies for none, got %v", noneCfg.TrustedProxies)
	}
}

func TestTestAuthRequiresLoopbackAndInsecureCookie(t *testing.T) {
	// Reject when CookieSecure is true.
	if _, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_TEST_AUTH":       "true",
		"HEARTHSIDE_COOKIE_SECURE":   "true",
		"HEARTHSIDE_PUBLIC_BASE_URL": "http://127.0.0.1:8080",
	})); err == nil {
		t.Fatal("expected error when HEARTHSIDE_TEST_AUTH=true and CookieSecure=true")
	}

	// Reject when PublicBaseURL is non-loopback.
	if _, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_TEST_AUTH":       "true",
		"HEARTHSIDE_COOKIE_SECURE":   "false",
		"HEARTHSIDE_PUBLIC_BASE_URL": "https://hearthside.example.com",
	})); err == nil {
		t.Fatal("expected error when HEARTHSIDE_TEST_AUTH=true and PublicBaseURL is non-loopback")
	}

	// Allow when CookieSecure=false and PublicBaseURL is loopback.
	cfg, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_TEST_AUTH":       "true",
		"HEARTHSIDE_COOKIE_SECURE":   "false",
		"HEARTHSIDE_PUBLIC_BASE_URL": "http://127.0.0.1:8080",
	}))
	if err != nil {
		t.Fatalf("expected loopback test auth config to succeed, got: %v", err)
	}
	if !cfg.TestAuthEnabled {
		t.Fatal("expected TestAuthEnabled=true")
	}
}

func TestPrivacyContactEmailConfig(t *testing.T) {
	cfg, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_PRIVACY_CONTACT_EMAIL": "  privacy@example.com  ",
	}))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.PrivacyContactEmail != "privacy@example.com" {
		t.Fatalf("PrivacyContactEmail = %q, want privacy@example.com", cfg.PrivacyContactEmail)
	}

	emptyCfg, err := LoadFromLookup(mapLookup(nil))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if emptyCfg.PrivacyContactEmail != "" {
		t.Fatalf("default PrivacyContactEmail = %q, want empty", emptyCfg.PrivacyContactEmail)
	}
}

func TestInviteOnlyAndAdminEmailsConfig(t *testing.T) {
	defCfg, err := LoadFromLookup(mapLookup(nil))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if defCfg.AuthInviteOnly {
		t.Fatal("default AuthInviteOnly = true, want false")
	}
	if len(defCfg.AuthAdminEmails) != 0 {
		t.Fatalf("default AuthAdminEmails = %v, want empty", defCfg.AuthAdminEmails)
	}

	cfg, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_AUTH_INVITE_ONLY": "true",
		"HEARTHSIDE_ADMIN_EMAILS":     " Alice@Example.com , , bob@example.com, alice@example.com , ",
	}))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !cfg.AuthInviteOnly {
		t.Fatal("AuthInviteOnly = false, want true")
	}
	if len(cfg.AuthAdminEmails) != 2 || cfg.AuthAdminEmails[0] != "alice@example.com" || cfg.AuthAdminEmails[1] != "bob@example.com" {
		t.Fatalf("AuthAdminEmails = %v, want [alice@example.com bob@example.com]", cfg.AuthAdminEmails)
	}
	if !cfg.IsAdminEmail("  ALICE@example.com ") {
		t.Fatal("expected IsAdminEmail to match normalized admin email")
	}
	if cfg.IsAdminEmail("guest@example.com") {
		t.Fatal("expected IsAdminEmail to reject non-admin email")
	}
	if cfg.IsAdminEmail("   ") {
		t.Fatal("expected IsAdminEmail to reject blank email")
	}
	if cfg.AdminEmail != "alice@example.com" {
		t.Fatalf("AdminEmail = %q, want alice@example.com", cfg.AdminEmail)
	}

	legacyOnly, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_ADMIN_EMAIL": " Owner@Example.com ",
	}))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if all := legacyOnly.AllAdminEmails(); len(all) != 1 || all[0] != "owner@example.com" {
		t.Fatalf("legacyOnly.AllAdminEmails() = %v, want [owner@example.com]", all)
	}
	if !legacyOnly.IsAdminEmail("owner@example.com") {
		t.Fatal("expected legacy HEARTHSIDE_ADMIN_EMAIL to satisfy IsAdminEmail")
	}

	combined, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_ADMIN_EMAILS": "alice@example.com, bob@example.com",
		"HEARTHSIDE_ADMIN_EMAIL":  "BOB@example.com, carol@example.com",
	}))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if all := combined.AllAdminEmails(); len(all) != 3 || all[0] != "alice@example.com" || all[1] != "bob@example.com" || all[2] != "carol@example.com" {
		t.Fatalf("combined.AllAdminEmails() = %v, want [alice bob carol]", all)
	}

	if _, err := LoadFromLookup(mapLookup(map[string]string{
		"HEARTHSIDE_AUTH_INVITE_ONLY": "maybe",
	})); err == nil {
		t.Fatal("expected error for invalid HEARTHSIDE_AUTH_INVITE_ONLY")
	}
}
