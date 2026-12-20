package httpapi

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
)

const (
	avatarCacheTTL       = 24 * time.Hour
	avatarFetchTimeout   = 5 * time.Second
	avatarMaxBytes       = 2 * 1024 * 1024
	avatarMaxCacheItems  = 128
	avatarCacheHeaderVal = "public, max-age=86400"
)

type cachedAvatar struct {
	contentType string
	data        []byte
	expiresAt   time.Time
}

type avatarCache struct {
	mu      sync.RWMutex
	entries map[string]cachedAvatar
	order   []string
}

func newAvatarCache() *avatarCache {
	return &avatarCache{
		entries: make(map[string]cachedAvatar),
	}
}

func (c *avatarCache) get(key string, now time.Time) (cachedAvatar, bool) {
	c.mu.RLock()
	entry, ok := c.entries[key]
	c.mu.RUnlock()
	if !ok || now.After(entry.expiresAt) {
		return cachedAvatar{}, false
	}
	return entry, true
}

func (c *avatarCache) set(key string, entry cachedAvatar) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, exists := c.entries[key]; !exists {
		if len(c.order) >= avatarMaxCacheItems {
			oldest := c.order[0]
			c.order = c.order[1:]
			delete(c.entries, oldest)
		}
		c.order = append(c.order, key)
	}
	c.entries[key] = entry
}

func userAvatarHandler(store *auth.Store, httpClient *http.Client, cache *avatarCache, nowFn func() time.Time, logger *slog.Logger) http.HandlerFunc {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: avatarFetchTimeout}
	}
	if cache == nil {
		cache = newAvatarCache()
	}
	if nowFn == nil {
		nowFn = time.Now
	}

	return func(w http.ResponseWriter, r *http.Request) {
		userID := strings.TrimSpace(r.PathValue("id"))
		if userID == "" {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "user id is required")
			return
		}

		user, err := store.GetUserByID(r.Context(), userID)
		if err != nil {
			if errors.Is(err, auth.ErrNotFound) {
				WriteError(w, r, http.StatusNotFound, "not_found", "avatar not found")
				return
			}
			logger.Error("load user for avatar failed",
				slog.String("request_id", RequestIDFromContext(r.Context())),
				slog.String("error", err.Error()),
			)
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load avatar")
			return
		}

		if user.AvatarSource != auth.AvatarSourceGoogle || user.GoogleAvatarURL == "" {
			WriteError(w, r, http.StatusNotFound, "not_found", "avatar not found")
			return
		}

		parsedURL, err := url.Parse(user.GoogleAvatarURL)
		if err != nil || (parsedURL.Scheme != "https" && parsedURL.Scheme != "http") || parsedURL.Host == "" {
			WriteError(w, r, http.StatusNotFound, "not_found", "avatar not found")
			return
		}

		now := nowFn()
		cacheKey := user.ID + "|" + user.GoogleAvatarURL
		if hit, ok := cache.get(cacheKey, now); ok {
			writeAvatarResponse(w, hit.contentType, hit.data)
			return
		}

		fetchCtx, cancel := context.WithTimeout(r.Context(), avatarFetchTimeout)
		defer cancel()

		req, err := http.NewRequestWithContext(fetchCtx, http.MethodGet, parsedURL.String(), nil)
		if err != nil {
			WriteError(w, r, http.StatusBadGateway, "avatar_fetch_failed", "failed to fetch avatar")
			return
		}

		resp, err := httpClient.Do(req)
		if err != nil {
			logger.Warn("google avatar fetch failed",
				slog.String("request_id", RequestIDFromContext(r.Context())),
			)
			WriteError(w, r, http.StatusBadGateway, "avatar_fetch_failed", "failed to fetch avatar")
			return
		}
		defer func() {
			_ = resp.Body.Close()
		}()

		if resp.StatusCode != http.StatusOK {
			WriteError(w, r, http.StatusBadGateway, "avatar_fetch_failed", "upstream avatar unavailable")
			return
		}

		contentType := strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0])
		if !strings.HasPrefix(strings.ToLower(contentType), "image/") {
			WriteError(w, r, http.StatusBadGateway, "invalid_avatar_content", "upstream avatar is not an image")
			return
		}

		data, err := io.ReadAll(io.LimitReader(resp.Body, avatarMaxBytes+1))
		if err != nil {
			WriteError(w, r, http.StatusBadGateway, "avatar_fetch_failed", "failed to read avatar")
			return
		}
		if len(data) == 0 || len(data) > avatarMaxBytes {
			WriteError(w, r, http.StatusBadGateway, "invalid_avatar_size", "upstream avatar exceeds size limit")
			return
		}

		cache.set(cacheKey, cachedAvatar{
			contentType: contentType,
			data:        data,
			expiresAt:   now.Add(avatarCacheTTL),
		})
		writeAvatarResponse(w, contentType, data)
	}
}

func writeAvatarResponse(w http.ResponseWriter, contentType string, data []byte) {
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", avatarCacheHeaderVal)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
