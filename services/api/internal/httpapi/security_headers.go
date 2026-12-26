package httpapi

import "net/http"

// ContentSecurityPolicy defines the strict browser CSP enforced across API and PWA responses.
// 'wasm-unsafe-eval' is required so Standard Go WebAssembly compiles and instantiates inside the Web Worker.
// Under CSP Level 3, connect-src 'self' permits both same-origin HTTP fetch and same-origin WebSocket upgrades.
const ContentSecurityPolicy = "default-src 'self'; " +
	"script-src 'self' 'wasm-unsafe-eval'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"style-src-elem 'self'; " +
	"style-src-attr 'unsafe-inline'; " +
	"img-src 'self' data: blob:; " +
	"font-src 'self' data:; " +
	"connect-src 'self'; " +
	"worker-src 'self'; " +
	"manifest-src 'self'; " +
	"frame-ancestors 'none'; " +
	"base-uri 'self'; " +
	"form-action 'self'"

// PermissionsPolicy disables privileged browser hardware and tracking capabilities.
const PermissionsPolicy = "camera=(), microphone=(), geolocation=(), interest-cohort=()"

// SecurityHeadersMiddleware attaches defense-in-depth HTTP security headers to all responses
// and adds Strict-Transport-Security when CookieSecure (HTTPS) is enabled.
func SecurityHeadersMiddleware(cookieSecure bool, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Permissions-Policy", PermissionsPolicy)
		h.Set("Content-Security-Policy", ContentSecurityPolicy)
		if cookieSecure {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		next.ServeHTTP(w, r)
	})
}
