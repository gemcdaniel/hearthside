package auth

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func openTestAuthStore(t *testing.T, now time.Time) *Store {
	t.Helper()
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "auth.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}
	return NewStore(database, func() time.Time { return now })
}

func TestGoogleOIDCBootstrapPreapprovePendingAndRefresh(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	store := openTestAuthStore(t, now)
	const adminEmail = "admin@family.example"

	// 1. Admin email bootstrap -> admin + approved + google avatar.
	adminRes, err := store.LoginWithGoogleOIDC(ctx, &OIDCClaims{
		Issuer:        "https://accounts.google.com",
		Subject:       "google-sub-admin",
		Email:         "Admin@Family.Example",
		EmailVerified: true,
		DisplayName:   "Parent One",
		Picture:       "https://lh3.googleusercontent.com/admin-pic-1",
	}, adminEmail, "test-agent")
	if err != nil {
		t.Fatalf("admin login: %v", err)
	}
	if adminRes.User.Role != RoleAdmin || adminRes.User.Status != StatusApproved {
		t.Fatalf("unexpected admin role/status: %+v", adminRes.User)
	}
	if adminRes.User.Email != adminEmail {
		t.Fatalf("expected lowercased email %q, got %q", adminEmail, adminRes.User.Email)
	}
	if adminRes.User.AvatarSource != AvatarSourceGoogle || adminRes.User.AvatarURL == "" {
		t.Fatalf("expected google avatar source and proxy url, got %+v", adminRes.User)
	}

	// Authenticate session token.
	sc, err := store.AuthenticateSession(ctx, adminRes.Token)
	if err != nil {
		t.Fatalf("AuthenticateSession: %v", err)
	}
	if sc.User.ID != adminRes.User.ID {
		t.Fatalf("session user mismatch: got %q want %q", sc.User.ID, adminRes.User.ID)
	}

	// 2. Pre-approve child email, verify consumed on first sign-in.
	if _, err := store.UpsertPreapprovedEmail(ctx, "Kid@Family.Example", true, adminRes.User.ID); err != nil {
		t.Fatalf("UpsertPreapprovedEmail: %v", err)
	}
	kidRes, err := store.LoginWithGoogleOIDC(ctx, &OIDCClaims{
		Subject:       "google-sub-kid",
		Email:         "kid@family.example",
		EmailVerified: true,
		DisplayName:   "Sunny Kid",
	}, adminEmail, "test-agent")
	if err != nil {
		t.Fatalf("kid login: %v", err)
	}
	if kidRes.User.Role != RoleMember || kidRes.User.Status != StatusApproved || !kidRes.User.IsChild {
		t.Fatalf("unexpected kid user: %+v", kidRes.User)
	}
	if kidRes.User.AvatarSource != AvatarSourcePreset {
		t.Fatalf("expected preset avatar when no picture claim, got %q", kidRes.User.AvatarSource)
	}

	adminList, err := store.ListAdminUsers(ctx)
	if err != nil {
		t.Fatalf("ListAdminUsers: %v", err)
	}
	if len(adminList.Preapproved) != 0 {
		t.Fatalf("expected preapproved email to be consumed on login, got %+v", adminList.Preapproved)
	}

	// 3. Unknown email -> pending.
	pendingRes, err := store.LoginWithGoogleOIDC(ctx, &OIDCClaims{
		Subject:       "google-sub-guest",
		Email:         "cousin@example.com",
		EmailVerified: true,
		DisplayName:   "Cousin",
		Picture:       "https://lh3.googleusercontent.com/cousin-pic",
	}, adminEmail, "test-agent")
	if err != nil {
		t.Fatalf("pending login: %v", err)
	}
	if pendingRes.User.Role != RoleMember || pendingRes.User.Status != StatusPending {
		t.Fatalf("expected pending member, got %+v", pendingRes.User)
	}

	// 4. Repeat login refreshes google_avatar_url without overwriting custom nickname or avatar_source.
	customNick := "Captain Fox"
	presetSrc := AvatarSourcePreset
	presetID := "fox"
	accent := "teal"
	updated, err := store.UpdateSelf(ctx, adminRes.User.ID, SelfUpdateInput{
		Nickname:       &customNick,
		AvatarSource:   &presetSrc,
		PresetAvatarID: &presetID,
		Accent:         &accent,
	})
	if err != nil {
		t.Fatalf("UpdateSelf: %v", err)
	}
	if updated.Nickname != customNick || updated.AvatarSource != AvatarSourcePreset || updated.AvatarURL != "" {
		t.Fatalf("unexpected UpdateSelf result: %+v", updated)
	}

	repeatRes, err := store.LoginWithGoogleOIDC(ctx, &OIDCClaims{
		Subject:       "google-sub-admin",
		Email:         adminEmail,
		EmailVerified: true,
		DisplayName:   "Different Google Name",
		Picture:       "https://lh3.googleusercontent.com/admin-pic-2",
	}, adminEmail, "test-agent")
	if err != nil {
		t.Fatalf("repeat admin login: %v", err)
	}
	if repeatRes.User.Nickname != customNick {
		t.Fatalf("nickname should not be overwritten on repeat login: got %q want %q", repeatRes.User.Nickname, customNick)
	}
	if repeatRes.User.AvatarSource != AvatarSourcePreset {
		t.Fatalf("avatar_source should not be overwritten on repeat login: got %q", repeatRes.User.AvatarSource)
	}
	if repeatRes.User.GoogleAvatarURL != "https://lh3.googleusercontent.com/admin-pic-2" {
		t.Fatalf("google_avatar_url should refresh on repeat login: got %q", repeatRes.User.GoogleAvatarURL)
	}
}

func TestAdminUpdateUserAndLastAdminProtection(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	store := openTestAuthStore(t, now)
	const adminEmail = "admin@family.example"

	adminRes, err := store.LoginWithGoogleOIDC(ctx, &OIDCClaims{
		Subject:       "sub-admin-1",
		Email:         adminEmail,
		EmailVerified: true,
		DisplayName:   "Admin",
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("admin login: %v", err)
	}

	memberRes, err := store.LoginWithGoogleOIDC(ctx, &OIDCClaims{
		Subject:       "sub-member-1",
		Email:         "member@family.example",
		EmailVerified: true,
		DisplayName:   "Member",
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("member login: %v", err)
	}

	// Cannot demote or deny the sole admin.
	roleMember := RoleMember
	if _, err := store.AdminUpdateUser(ctx, adminRes.User.ID, AdminUpdateUserInput{Role: &roleMember}); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("expected ErrLastAdmin when demoting sole admin, got %v", err)
	}
	statusDenied := StatusDenied
	if _, err := store.AdminUpdateUser(ctx, adminRes.User.ID, AdminUpdateUserInput{Status: &statusDenied}); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("expected ErrLastAdmin when denying sole admin, got %v", err)
	}

	// Approve member and promote to admin, then demoting first admin succeeds.
	statusApproved := StatusApproved
	roleAdmin := RoleAdmin
	promoted, err := store.AdminUpdateUser(ctx, memberRes.User.ID, AdminUpdateUserInput{
		Status: &statusApproved,
		Role:   &roleAdmin,
	})
	if err != nil {
		t.Fatalf("approve+promote member: %v", err)
	}
	if promoted.Status != StatusApproved || promoted.Role != RoleAdmin {
		t.Fatalf("unexpected promoted user: %+v", promoted)
	}

	if _, err := store.AdminUpdateUser(ctx, adminRes.User.ID, AdminUpdateUserInput{Role: &roleMember}); err != nil {
		t.Fatalf("demote admin when another admin exists failed: %v", err)
	}

	// Preapprove upsert & delete.
	if _, err := store.UpsertPreapprovedEmail(ctx, "uncle@example.com", false, memberRes.User.ID); err != nil {
		t.Fatalf("upsert preapprove: %v", err)
	}
	if err := store.DeletePreapprovedEmail(ctx, "uncle@example.com"); err != nil {
		t.Fatalf("delete preapprove: %v", err)
	}
	if err := store.DeletePreapprovedEmail(ctx, "uncle@example.com"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound deleting missing preapprove, got %v", err)
	}
}

func TestOIDCStateSaveAndConsumeOnce(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	store := openTestAuthStore(t, now)

	if err := store.SaveOIDCState(ctx, "state-123", "nonce-1", "verifier-1", "/play", now.Add(5*time.Minute)); err != nil {
		t.Fatalf("SaveOIDCState: %v", err)
	}
	got, err := store.ConsumeOIDCState(ctx, "state-123")
	if err != nil {
		t.Fatalf("ConsumeOIDCState: %v", err)
	}
	if got.Nonce != "nonce-1" || got.CodeVerifier != "verifier-1" || got.RedirectTo != "/play" {
		t.Fatalf("unexpected OIDC state: %+v", got)
	}
	if _, err := store.ConsumeOIDCState(ctx, "state-123"); !errors.Is(err, ErrInvalidState) {
		t.Fatalf("expected ErrInvalidState on replay, got %v", err)
	}
}
