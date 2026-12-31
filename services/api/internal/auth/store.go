// Package auth implements Google OIDC-only v3.0.0 authentication, sessions,
// family approval queue management, pre-approved email allowlists, and self-profile updates (D64).
package auth

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"
	"unicode"

	"github.com/gemcdaniel/hearthside/services/api/internal/config"
)

// Domain sentinel errors returned by Store operations.
var (
	ErrUnauthorized     = errors.New("unauthorized")
	ErrForbidden        = errors.New("forbidden")
	ErrAccountPending   = errors.New("account pending approval")
	ErrAccountDenied    = errors.New("account denied")
	ErrNotFound         = errors.New("not found")
	ErrInvalidInput     = errors.New("invalid input")
	ErrInviteRequired   = errors.New("sign-in is invite-only")
	ErrEmailNotVerified = errors.New("google email must be verified")
	ErrConflict         = errors.New("already exists")
	ErrLastAdmin        = errors.New("cannot remove or demote the last admin")
	ErrOIDCDisabled     = errors.New("oidc is not configured")
	ErrInvalidState     = errors.New("invalid or expired oidc state")
)

// Account roles, statuses, and avatar source values.
const (
	RoleAdmin  = "admin"
	RoleMember = "member"

	StatusApproved = "approved"
	StatusPending  = "pending"
	StatusDenied   = "denied"

	AvatarSourceGoogle = "google"
	AvatarSourcePreset = "preset"
)

var allowedAvatarIDs = map[string]bool{
	"bear":     true,
	"bunny":    true,
	"cat":      true,
	"fox":      true,
	"hedgehog": true,
	"otter":    true,
	"owl":      true,
	"panda":    true,
	"pup":      true,
	"squirrel": true,
}

var allowedAccents = map[string]bool{
	"cobalt":     true,
	"terracotta": true,
	"forest":     true,
	"plum":       true,
	"amber":      true,
	"teal":       true,
}

// User represents a single player account in v3.0.0 (1 Account = 1 Player).
type User struct {
	ID              string `json:"id"`
	Email           string `json:"email"`
	GoogleSub       string `json:"-"`
	Nickname        string `json:"nickname"`
	Role            string `json:"role"`
	Status          string `json:"status"`
	IsChild         bool   `json:"isChild"`
	IsAdmin         bool   `json:"isAdmin"`
	AvatarSource    string `json:"avatarSource"`
	GoogleAvatarURL string `json:"-"`
	AvatarURL       string `json:"avatarUrl,omitempty"`
	PresetAvatarID  string `json:"presetAvatarId"`
	Accent          string `json:"accent"`
	CreatedAt       string `json:"createdAt"`
	UpdatedAt       string `json:"updatedAt"`
}

func (u *User) populateAvatarURL() {
	if u.AvatarSource == AvatarSourceGoogle && u.GoogleAvatarURL != "" {
		u.AvatarURL = "/api/v1/users/" + u.ID + "/avatar"
	} else {
		u.AvatarURL = ""
	}
}

// PreapprovedEmail represents an admin-added email allowed to auto-approve on first Google login.
type PreapprovedEmail struct {
	Email     string `json:"email"`
	IsChild   bool   `json:"isChild"`
	AddedBy   string `json:"addedBy"`
	CreatedAt string `json:"createdAt"`
}

// InvitedEmail represents a row in the zero-restart SQLite invited_emails allowlist.
type InvitedEmail struct {
	ID        int64   `json:"id"`
	Email     string  `json:"email"`
	Note      string  `json:"note"`
	InvitedBy string  `json:"invitedBy"`
	CreatedAt string  `json:"createdAt"`
	UsedAt    *string `json:"usedAt"`
}

// OIDCLoginOptions configures bootstrap admins and invite-only enforcement for Google OIDC login.
type OIDCLoginOptions struct {
	AdminEmail  string
	InviteOnly  bool
	AdminEmails []string
}

// Session represents an active server-side session record.
type Session struct {
	ID         string `json:"id"`
	UserID     string `json:"userId"`
	CreatedAt  string `json:"createdAt"`
	ExpiresAt  string `json:"expiresAt"`
	LastSeenAt string `json:"lastSeenAt"`
}

// SessionContext holds the authenticated user and session attached to a request.
type SessionContext struct {
	User    User
	Session Session
}

// Result is returned by LoginWithGoogleOIDC.
type Result struct {
	User      User
	Session   Session
	Token     string
	ExpiresAt time.Time
}

// SelfUpdateInput describes fields a user may update on their own profile (PATCH /api/v1/me).
type SelfUpdateInput struct {
	Nickname       *string `json:"nickname,omitempty"`
	AvatarSource   *string `json:"avatarSource,omitempty"`
	PresetAvatarID *string `json:"presetAvatarId,omitempty"`
	Accent         *string `json:"accent,omitempty"`
}

// AdminUpdateUserInput describes fields an admin may update on a user account.
type AdminUpdateUserInput struct {
	Status  *string `json:"status,omitempty"`
	IsChild *bool   `json:"isChild,omitempty"`
	Role    *string `json:"role,omitempty"`
}

// AdminUsersResponse bundles all users and pre-approved allowlist emails for GET /api/v1/admin/users.
type AdminUsersResponse struct {
	Users       []User             `json:"users"`
	Preapproved []PreapprovedEmail `json:"preapproved"`
}

// Store persists v3 users, pre-approved emails, sessions, and OIDC PKCE states in SQLite.
type Store struct {
	db  *sql.DB
	now func() time.Time
}

// NewStore creates a Store backed by database.
func NewStore(database *sql.DB, nowFn func() time.Time) *Store {
	if nowFn == nil {
		nowFn = time.Now
	}
	return &Store{
		db:  database,
		now: nowFn,
	}
}

// NormalizeEmail trims, lowercases, and validates an email address.
func NormalizeEmail(raw string) (string, error) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	if trimmed == "" || len(trimmed) > 254 {
		return "", fmt.Errorf("%w: invalid email address", ErrInvalidInput)
	}
	addr, err := mail.ParseAddress(trimmed)
	if err != nil || strings.ToLower(addr.Address) != trimmed {
		return "", fmt.Errorf("%w: invalid email address", ErrInvalidInput)
	}
	return trimmed, nil
}

// ValidateInviteEmail strictly validates and normalizes an email address for invite allowlisting.
func ValidateInviteEmail(raw string) (string, error) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	if trimmed == "" || len(trimmed) > 254 {
		return "", fmt.Errorf("%w: invalid email address", ErrInvalidInput)
	}
	for _, r := range trimmed {
		if unicode.IsSpace(r) {
			return "", fmt.Errorf("%w: invalid email address", ErrInvalidInput)
		}
	}
	addr, err := mail.ParseAddress(trimmed)
	if err != nil || strings.ToLower(addr.Address) != trimmed {
		return "", fmt.Errorf("%w: invalid email address", ErrInvalidInput)
	}
	local, domain, ok := strings.Cut(trimmed, "@")
	if !ok || local == "" || domain == "" {
		return "", fmt.Errorf("%w: invalid email address", ErrInvalidInput)
	}
	if strings.HasPrefix(local, ".") || strings.HasSuffix(local, ".") ||
		strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") ||
		!strings.Contains(domain, ".") || strings.Contains(domain, "..") {
		return "", fmt.Errorf("%w: invalid email address", ErrInvalidInput)
	}
	return trimmed, nil
}

// LoginWithGoogleOIDC authenticates or provisions a v3 user from verified Google OIDC claims.
func (s *Store) LoginWithGoogleOIDC(
	ctx context.Context,
	claims *OIDCClaims,
	adminEmail string,
	userAgent string,
) (*Result, error) {
	return s.LoginWithGoogleOIDCWithOptions(ctx, claims, OIDCLoginOptions{
		AdminEmail: adminEmail,
	}, userAgent)
}

// LoginWithGoogleOIDCWithOptions authenticates or provisions a v3 user from verified Google OIDC claims
// while enforcing optional invite-only allowlisting and bootstrap admin lists.
func (s *Store) LoginWithGoogleOIDCWithOptions(
	ctx context.Context,
	claims *OIDCClaims,
	opts OIDCLoginOptions,
	userAgent string,
) (*Result, error) {
	if claims == nil || strings.TrimSpace(claims.Subject) == "" {
		return nil, fmt.Errorf("%w: missing google subject claim", ErrInvalidInput)
	}
	if !claims.EmailVerified {
		return nil, ErrEmailNotVerified
	}
	email, err := NormalizeEmail(claims.Email)
	if err != nil {
		return nil, err
	}
	adminNorm := strings.ToLower(strings.TrimSpace(opts.AdminEmail))
	isEnvAdmin := config.IsAdminEmail(opts.AdminEmails, email)
	isLegacyAdmin := adminNorm != "" && email == adminNorm
	isBootstrapAdmin := isEnvAdmin || isLegacyAdmin
	now := s.now().UTC()
	nowStr := FormatTime(now)
	picture := strings.TrimSpace(claims.Picture)
	googleSub := strings.TrimSpace(claims.Subject)

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("begin oidc login tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var invitedID int64
	invErr := tx.QueryRowContext(ctx, `SELECT id FROM invited_emails WHERE email = ?`, email).Scan(&invitedID)
	invitedFound := invErr == nil
	if invErr != nil && !errors.Is(invErr, sql.ErrNoRows) {
		return nil, fmt.Errorf("lookup invited email: %w", invErr)
	}

	if opts.InviteOnly && !isEnvAdmin && !invitedFound {
		return nil, ErrInviteRequired
	}

	var user User
	var isChildInt int
	err = tx.QueryRowContext(ctx, `
		SELECT id, email, google_sub, nickname, role, status, is_child,
		       avatar_source, google_avatar_url, preset_avatar_id, accent,
		       created_at, updated_at
		FROM users
		WHERE google_sub = ? OR email = ?
		LIMIT 1
	`, googleSub, email).Scan(
		&user.ID, &user.Email, &user.GoogleSub, &user.Nickname,
		&user.Role, &user.Status, &isChildInt,
		&user.AvatarSource, &user.GoogleAvatarURL, &user.PresetAvatarID, &user.Accent,
		&user.CreatedAt, &user.UpdatedAt,
	)

	if err == nil {
		user.IsChild = isChildInt == 1
		// Refresh Google picture URL & google_sub without overwriting nickname or avatar_source.
		nextRole := user.Role
		nextStatus := user.Status
		if isBootstrapAdmin {
			nextRole = RoleAdmin
			nextStatus = StatusApproved
		} else if invitedFound && user.Status == StatusPending {
			nextStatus = StatusApproved
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE users
			SET email = ?, google_sub = ?, google_avatar_url = ?, role = ?, status = ?, updated_at = ?
			WHERE id = ?
		`, email, googleSub, picture, nextRole, nextStatus, nowStr, user.ID); err != nil {
			return nil, fmt.Errorf("update existing oidc user: %w", err)
		}
		user.Email = email
		user.GoogleSub = googleSub
		user.GoogleAvatarURL = picture
		user.Role = nextRole
		user.Status = nextStatus
		user.UpdatedAt = nowStr
	} else if errors.Is(err, sql.ErrNoRows) {
		role := RoleMember
		status := StatusPending
		isChild := false

		if isBootstrapAdmin {
			role = RoleAdmin
			status = StatusApproved
		} else if invitedFound {
			status = StatusApproved
		}

		var preChildInt int
		preErr := tx.QueryRowContext(ctx, `
			SELECT is_child FROM preapproved_emails WHERE email = ?
		`, email).Scan(&preChildInt)
		if preErr == nil {
			if !isBootstrapAdmin {
				status = StatusApproved
			}
			isChild = preChildInt == 1
			if _, err := tx.ExecContext(ctx, `DELETE FROM preapproved_emails WHERE email = ?`, email); err != nil {
				return nil, fmt.Errorf("consume preapproved email: %w", err)
			}
		} else if !errors.Is(preErr, sql.ErrNoRows) {
			return nil, fmt.Errorf("lookup preapproved email: %w", preErr)
		}

		nickname := sanitizeInitialNickname(claims.DisplayName, email)
		avatarSource := AvatarSourcePreset
		if picture != "" {
			avatarSource = AvatarSourceGoogle
		}

		user = User{
			ID:              NewID(),
			Email:           email,
			GoogleSub:       googleSub,
			Nickname:        nickname,
			Role:            role,
			Status:          status,
			IsChild:         isChild,
			AvatarSource:    avatarSource,
			GoogleAvatarURL: picture,
			PresetAvatarID:  "fox",
			Accent:          "terracotta",
			CreatedAt:       nowStr,
			UpdatedAt:       nowStr,
		}
		childVal := 0
		if user.IsChild {
			childVal = 1
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO users (
				id, email, google_sub, nickname, role, status, is_child,
				avatar_source, google_avatar_url, preset_avatar_id, accent,
				created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`,
			user.ID, user.Email, user.GoogleSub, user.Nickname,
			user.Role, user.Status, childVal,
			user.AvatarSource, user.GoogleAvatarURL, user.PresetAvatarID, user.Accent,
			user.CreatedAt, user.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("insert oidc user: %w", err)
		}
	} else {
		return nil, fmt.Errorf("lookup oidc user: %w", err)
	}

	if invitedFound {
		if _, err := tx.ExecContext(ctx, `
			UPDATE invited_emails SET used_at = COALESCE(used_at, ?) WHERE email = ?
		`, nowStr, email); err != nil {
			return nil, fmt.Errorf("mark invited email used: %w", err)
		}
	}

	rawToken, err := GenerateToken()
	if err != nil {
		return nil, err
	}
	expiresAt := now.Add(SessionTTL)
	session := Session{
		ID:         NewID(),
		UserID:     user.ID,
		CreatedAt:  nowStr,
		ExpiresAt:  FormatTime(expiresAt),
		LastSeenAt: nowStr,
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO sessions (id, user_id, token_hash, user_agent, created_at, expires_at, last_seen_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, session.ID, user.ID, HashToken(rawToken), truncate(userAgent, 255), session.CreatedAt, session.ExpiresAt, session.LastSeenAt); err != nil {
		return nil, fmt.Errorf("create session: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("commit oidc login tx: %w", err)
	}

	user.IsAdmin = isEnvAdmin
	user.populateAvatarURL()
	return &Result{
		User:      user,
		Session:   session,
		Token:     rawToken,
		ExpiresAt: expiresAt,
	}, nil
}

// AuthenticateSession validates a raw session token and returns the associated user and session.
func (s *Store) AuthenticateSession(ctx context.Context, rawToken string) (*SessionContext, error) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, ErrUnauthorized
	}
	hash := HashToken(rawToken)
	now := s.now().UTC()
	nowStr := FormatTime(now)

	var sc SessionContext
	var isChildInt int
	err := s.db.QueryRowContext(ctx, `
		SELECT
			s.id, s.user_id, s.created_at, s.expires_at, s.last_seen_at,
			u.id, u.email, u.google_sub, u.nickname, u.role, u.status, u.is_child,
			u.avatar_source, u.google_avatar_url, u.preset_avatar_id, u.accent,
			u.created_at, u.updated_at
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = ?
	`, hash).Scan(
		&sc.Session.ID, &sc.Session.UserID, &sc.Session.CreatedAt, &sc.Session.ExpiresAt, &sc.Session.LastSeenAt,
		&sc.User.ID, &sc.User.Email, &sc.User.GoogleSub, &sc.User.Nickname,
		&sc.User.Role, &sc.User.Status, &isChildInt,
		&sc.User.AvatarSource, &sc.User.GoogleAvatarURL, &sc.User.PresetAvatarID, &sc.User.Accent,
		&sc.User.CreatedAt, &sc.User.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrUnauthorized
	}
	if err != nil {
		return nil, fmt.Errorf("authenticate session: %w", err)
	}

	expiresAt, err := ParseTime(sc.Session.ExpiresAt)
	if err != nil || !expiresAt.After(now) {
		_, _ = s.db.ExecContext(ctx, `DELETE FROM sessions WHERE id = ?`, sc.Session.ID)
		return nil, ErrUnauthorized
	}

	sc.User.IsChild = isChildInt == 1
	sc.User.populateAvatarURL()
	_, _ = s.db.ExecContext(ctx, `UPDATE sessions SET last_seen_at = ? WHERE id = ?`, nowStr, sc.Session.ID)
	sc.Session.LastSeenAt = nowStr
	return &sc, nil
}

// RevokeSession deletes the session matching rawToken.
func (s *Store) RevokeSession(ctx context.Context, rawToken string) error {
	if strings.TrimSpace(rawToken) == "" {
		return nil
	}
	if _, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, HashToken(rawToken)); err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	return nil
}

// GetUserByID fetches a user by ID.
func (s *Store) GetUserByID(ctx context.Context, userID string) (*User, error) {
	var u User
	var isChildInt int
	err := s.db.QueryRowContext(ctx, `
		SELECT id, email, google_sub, nickname, role, status, is_child,
		       avatar_source, google_avatar_url, preset_avatar_id, accent,
		       created_at, updated_at
		FROM users
		WHERE id = ?
	`, strings.TrimSpace(userID)).Scan(
		&u.ID, &u.Email, &u.GoogleSub, &u.Nickname,
		&u.Role, &u.Status, &isChildInt,
		&u.AvatarSource, &u.GoogleAvatarURL, &u.PresetAvatarID, &u.Accent,
		&u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get user by id: %w", err)
	}
	u.IsChild = isChildInt == 1
	u.populateAvatarURL()
	return &u, nil
}

// UpdateSelf updates user-owned display fields while strictly forbidding role, status, or isChild changes.
func (s *Store) UpdateSelf(ctx context.Context, userID string, in SelfUpdateInput) (*User, error) {
	u, err := s.GetUserByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if in.Nickname != nil {
		cleaned, err := ValidateNickname(*in.Nickname)
		if err != nil {
			return nil, fmt.Errorf("%w: %s", ErrInvalidInput, err.Error())
		}
		u.Nickname = cleaned
	}
	if in.AvatarSource != nil {
		src := strings.ToLower(strings.TrimSpace(*in.AvatarSource))
		if src != AvatarSourceGoogle && src != AvatarSourcePreset {
			return nil, fmt.Errorf("%w: avatarSource must be google or preset", ErrInvalidInput)
		}
		u.AvatarSource = src
	}
	if in.PresetAvatarID != nil {
		av := strings.ToLower(strings.TrimSpace(*in.PresetAvatarID))
		if !allowedAvatarIDs[av] {
			return nil, fmt.Errorf("%w: invalid presetAvatarId", ErrInvalidInput)
		}
		u.PresetAvatarID = av
	}
	if in.Accent != nil {
		ac := strings.ToLower(strings.TrimSpace(*in.Accent))
		if !allowedAccents[ac] {
			return nil, fmt.Errorf("%w: invalid accent", ErrInvalidInput)
		}
		u.Accent = ac
	}
	nowStr := FormatTime(s.now().UTC())
	if _, err := s.db.ExecContext(ctx, `
		UPDATE users
		SET nickname = ?, avatar_source = ?, preset_avatar_id = ?, accent = ?, updated_at = ?
		WHERE id = ?
	`, u.Nickname, u.AvatarSource, u.PresetAvatarID, u.Accent, nowStr, u.ID); err != nil {
		return nil, fmt.Errorf("update self profile: %w", err)
	}
	u.UpdatedAt = nowStr
	u.populateAvatarURL()
	return u, nil
}

// ListAdminUsers returns all users and pre-approved allowlist emails for the admin console.
func (s *Store) ListAdminUsers(ctx context.Context) (*AdminUsersResponse, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, email, google_sub, nickname, role, status, is_child,
		       avatar_source, google_avatar_url, preset_avatar_id, accent,
		       created_at, updated_at
		FROM users
		ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("list users: %w", err)
	}
	defer func() { _ = rows.Close() }()

	users := []User{}
	for rows.Next() {
		var u User
		var isChildInt int
		if err := rows.Scan(
			&u.ID, &u.Email, &u.GoogleSub, &u.Nickname,
			&u.Role, &u.Status, &isChildInt,
			&u.AvatarSource, &u.GoogleAvatarURL, &u.PresetAvatarID, &u.Accent,
			&u.CreatedAt, &u.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan user: %w", err)
		}
		u.IsChild = isChildInt == 1
		u.populateAvatarURL()
		users = append(users, u)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate users: %w", err)
	}

	pRows, err := s.db.QueryContext(ctx, `
		SELECT email, is_child, added_by, created_at
		FROM preapproved_emails
		ORDER BY created_at DESC, email ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("list preapproved emails: %w", err)
	}
	defer func() { _ = pRows.Close() }()

	preapproved := []PreapprovedEmail{}
	for pRows.Next() {
		var p PreapprovedEmail
		var isChildInt int
		if err := pRows.Scan(&p.Email, &isChildInt, &p.AddedBy, &p.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan preapproved email: %w", err)
		}
		p.IsChild = isChildInt == 1
		preapproved = append(preapproved, p)
	}
	if err := pRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate preapproved emails: %w", err)
	}

	return &AdminUsersResponse{
		Users:       users,
		Preapproved: preapproved,
	}, nil
}

// UpsertPreapprovedEmail adds or updates an email on the pre-approval allowlist.
func (s *Store) UpsertPreapprovedEmail(ctx context.Context, rawEmail string, isChild bool, addedBy string) (*PreapprovedEmail, error) {
	email, err := NormalizeEmail(rawEmail)
	if err != nil {
		return nil, err
	}
	childInt := 0
	if isChild {
		childInt = 1
	}
	nowStr := FormatTime(s.now().UTC())
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO preapproved_emails (email, is_child, added_by, created_at)
		VALUES (?, ?, ?, ?)
		ON CONFLICT(email) DO UPDATE SET is_child = excluded.is_child, added_by = excluded.added_by
	`, email, childInt, strings.TrimSpace(addedBy), nowStr); err != nil {
		return nil, fmt.Errorf("upsert preapproved email: %w", err)
	}
	return &PreapprovedEmail{
		Email:     email,
		IsChild:   isChild,
		AddedBy:   strings.TrimSpace(addedBy),
		CreatedAt: nowStr,
	}, nil
}

// DeletePreapprovedEmail removes an email from the pre-approval allowlist.
func (s *Store) DeletePreapprovedEmail(ctx context.Context, rawEmail string) error {
	email, err := NormalizeEmail(rawEmail)
	if err != nil {
		return err
	}
	res, err := s.db.ExecContext(ctx, `DELETE FROM preapproved_emails WHERE email = ?`, email)
	if err != nil {
		return fmt.Errorf("delete preapproved email: %w", err)
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return ErrNotFound
	}
	return nil
}

// ListInvitedEmails returns all invited_emails rows ordered newest-first.
func (s *Store) ListInvitedEmails(ctx context.Context) ([]InvitedEmail, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, email, note, invited_by, created_at, used_at
		FROM invited_emails
		ORDER BY created_at DESC, id DESC
	`)
	if err != nil {
		return nil, fmt.Errorf("list invited emails: %w", err)
	}
	defer func() { _ = rows.Close() }()

	invites := []InvitedEmail{}
	for rows.Next() {
		var inv InvitedEmail
		var usedAt sql.NullString
		if err := rows.Scan(&inv.ID, &inv.Email, &inv.Note, &inv.InvitedBy, &inv.CreatedAt, &usedAt); err != nil {
			return nil, fmt.Errorf("scan invited email: %w", err)
		}
		if usedAt.Valid {
			v := usedAt.String
			inv.UsedAt = &v
		}
		invites = append(invites, inv)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate invited emails: %w", err)
	}
	return invites, nil
}

// CreateInvitedEmail validates and inserts a new invited email into SQLite.
func (s *Store) CreateInvitedEmail(ctx context.Context, rawEmail, rawNote, invitedBy string) (*InvitedEmail, error) {
	email, err := ValidateInviteEmail(rawEmail)
	if err != nil {
		return nil, err
	}
	note := strings.TrimSpace(rawNote)
	if runes := []rune(note); len(runes) > 120 {
		note = string(runes[:120])
	}
	inviter := strings.ToLower(strings.TrimSpace(invitedBy))
	nowStr := FormatTime(s.now().UTC())

	res, err := s.db.ExecContext(ctx, `
		INSERT INTO invited_emails (email, note, invited_by, created_at, used_at)
		VALUES (?, ?, ?, ?, NULL)
	`, email, note, inviter, nowStr)
	if err != nil {
		if strings.Contains(strings.ToUpper(err.Error()), "UNIQUE CONSTRAINT FAILED") {
			return nil, fmt.Errorf("%w: email is already invited", ErrConflict)
		}
		return nil, fmt.Errorf("insert invited email: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, fmt.Errorf("read invited email id: %w", err)
	}
	return &InvitedEmail{
		ID:        id,
		Email:     email,
		Note:      note,
		InvitedBy: inviter,
		CreatedAt: nowStr,
		UsedAt:    nil,
	}, nil
}

// DeleteInvitedEmail deletes an invite by ID and revokes active sessions for that email
// unless the email is listed in adminEmails.
func (s *Store) DeleteInvitedEmail(ctx context.Context, id int64, adminEmails []string) (int64, error) {
	if id <= 0 {
		return 0, fmt.Errorf("%w: invalid invite id", ErrInvalidInput)
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("begin delete invite tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var email string
	err = tx.QueryRowContext(ctx, `SELECT email FROM invited_emails WHERE id = ?`, id).Scan(&email)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("lookup invited email: %w", err)
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM invited_emails WHERE id = ?`, id); err != nil {
		return 0, fmt.Errorf("delete invited email: %w", err)
	}

	var revoked int64
	if !config.IsAdminEmail(adminEmails, email) {
		res, err := tx.ExecContext(ctx, `
			DELETE FROM sessions
			WHERE user_id IN (SELECT id FROM users WHERE LOWER(email) = ?)
		`, strings.ToLower(strings.TrimSpace(email)))
		if err != nil {
			return 0, fmt.Errorf("revoke sessions for removed invite: %w", err)
		}
		revoked, _ = res.RowsAffected()
	}

	if err := tx.Commit(); err != nil {
		return 0, fmt.Errorf("commit delete invite tx: %w", err)
	}
	return revoked, nil
}

// AdminUpdateUser updates a user's status, isChild, or role while preventing lockout of the last approved admin.
func (s *Store) AdminUpdateUser(ctx context.Context, targetID string, in AdminUpdateUserInput) (*User, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("begin admin update tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var u User
	var isChildInt int
	err = tx.QueryRowContext(ctx, `
		SELECT id, email, google_sub, nickname, role, status, is_child,
		       avatar_source, google_avatar_url, preset_avatar_id, accent,
		       created_at, updated_at
		FROM users
		WHERE id = ?
	`, strings.TrimSpace(targetID)).Scan(
		&u.ID, &u.Email, &u.GoogleSub, &u.Nickname,
		&u.Role, &u.Status, &isChildInt,
		&u.AvatarSource, &u.GoogleAvatarURL, &u.PresetAvatarID, &u.Accent,
		&u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("query user: %w", err)
	}
	u.IsChild = isChildInt == 1

	wasActiveAdmin := u.Role == RoleAdmin && u.Status == StatusApproved
	if in.Status != nil {
		st := strings.ToLower(strings.TrimSpace(*in.Status))
		if st != StatusApproved && st != StatusPending && st != StatusDenied {
			return nil, fmt.Errorf("%w: status must be approved, pending, or denied", ErrInvalidInput)
		}
		u.Status = st
	}
	if in.Role != nil {
		rl := strings.ToLower(strings.TrimSpace(*in.Role))
		if rl != RoleAdmin && rl != RoleMember {
			return nil, fmt.Errorf("%w: role must be admin or member", ErrInvalidInput)
		}
		u.Role = rl
	}
	if in.IsChild != nil {
		u.IsChild = *in.IsChild
	}

	isStillActiveAdmin := u.Role == RoleAdmin && u.Status == StatusApproved
	if wasActiveAdmin && !isStillActiveAdmin {
		var adminCount int
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'approved'
		`).Scan(&adminCount); err != nil {
			return nil, fmt.Errorf("count admins: %w", err)
		}
		if adminCount <= 1 {
			return nil, ErrLastAdmin
		}
	}

	childVal := 0
	if u.IsChild {
		childVal = 1
	}
	nowStr := FormatTime(s.now().UTC())
	if _, err := tx.ExecContext(ctx, `
		UPDATE users
		SET status = ?, role = ?, is_child = ?, updated_at = ?
		WHERE id = ?
	`, u.Status, u.Role, childVal, nowStr, u.ID); err != nil {
		return nil, fmt.Errorf("update user: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("commit admin update tx: %w", err)
	}
	u.UpdatedAt = nowStr
	u.populateAvatarURL()
	return &u, nil
}

// OIDCState stores a single-use PKCE authorization flow state.
type OIDCState struct {
	Nonce        string
	CodeVerifier string
	RedirectTo   string
}

// SaveOIDCState persists a hashed OIDC state row with expiry.
func (s *Store) SaveOIDCState(ctx context.Context, rawState, nonce, codeVerifier, redirectTo string, expiresAt time.Time) error {
	nowStr := FormatTime(s.now().UTC())
	if strings.TrimSpace(redirectTo) == "" {
		redirectTo = "/"
	}
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO oidc_states (state_hash, nonce, code_verifier, redirect_to, created_at, expires_at)
		VALUES (?, ?, ?, ?, ?, ?)
	`, HashToken(rawState), nonce, codeVerifier, redirectTo, nowStr, FormatTime(expiresAt)); err != nil {
		return fmt.Errorf("save oidc state: %w", err)
	}
	return nil
}

// ConsumeOIDCState atomically fetches and removes a valid non-expired OIDC state row.
func (s *Store) ConsumeOIDCState(ctx context.Context, rawState string) (*OIDCState, error) {
	if strings.TrimSpace(rawState) == "" {
		return nil, ErrInvalidState
	}
	hash := HashToken(rawState)
	var st OIDCState
	var expiresRaw string
	err := s.db.QueryRowContext(ctx, `
		SELECT nonce, code_verifier, redirect_to, expires_at
		FROM oidc_states
		WHERE state_hash = ?
	`, hash).Scan(&st.Nonce, &st.CodeVerifier, &st.RedirectTo, &expiresRaw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrInvalidState
	}
	if err != nil {
		return nil, fmt.Errorf("lookup oidc state: %w", err)
	}
	_, _ = s.db.ExecContext(ctx, `DELETE FROM oidc_states WHERE state_hash = ?`, hash)
	expiresAt, err := ParseTime(expiresRaw)
	if err != nil || !expiresAt.After(s.now().UTC()) {
		return nil, ErrInvalidState
	}
	return &st, nil
}

func sanitizeInitialNickname(displayName, email string) string {
	if cleaned, err := ValidateNickname(displayName); err == nil {
		return cleaned
	}
	if local, _, ok := strings.Cut(email, "@"); ok {
		if cleaned, err := ValidateNickname(local); err == nil {
			return cleaned
		}
	}
	return "Player"
}

func truncate(s string, maxLen int) string {
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen]
}
