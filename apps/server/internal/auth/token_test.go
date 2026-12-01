package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	shareddata "kingdoms-of-ruin/shared-data"
)

const testJWTSecret = "0123456789abcdef0123456789abcdef"

type memorySession struct {
	userID    string
	charID    string
	expiresAt time.Time
	revoked   bool
}

type mockAuthRepo struct {
	sessions map[string]*memorySession
	now      func() time.Time
}

func newMockAuthRepo(now func() time.Time) *mockAuthRepo {
	return &mockAuthRepo{
		sessions: make(map[string]*memorySession),
		now:      now,
	}
}

func (m *mockAuthRepo) CreateAccountTx(
	_ context.Context,
	_ string,
	_ string,
	_ string,
	_ StatsDTO,
	_ []StarterItemSeed,
	refreshHash string,
	expiresAt time.Time,
) (string, string, error) {
	m.sessions[refreshHash] = &memorySession{
		userID:    "user-1",
		charID:    "char-1",
		expiresAt: expiresAt,
	}
	return "user-1", "char-1", nil
}

func (m *mockAuthRepo) FindUserByEmail(_ context.Context, _ string) (*UserCharacterRecord, error) {
	return nil, ErrInvalidCredentials
}

func (m *mockAuthRepo) CreateSession(_ context.Context, userID, refreshHash string, expiresAt time.Time) error {
	m.sessions[refreshHash] = &memorySession{
		userID:    userID,
		charID:    "char-1",
		expiresAt: expiresAt,
	}
	return nil
}

func (m *mockAuthRepo) RotateRefreshSessionTx(
	_ context.Context,
	oldTokenHash string,
	newTokenHash string,
	newExpiresAt time.Time,
) (*RotatedSessionResult, error) {
	sess, ok := m.sessions[oldTokenHash]
	if !ok {
		return nil, ErrInvalidRefreshToken
	}
	if sess.revoked {
		for _, s := range m.sessions {
			if s.userID == sess.userID {
				s.revoked = true
			}
		}
		return nil, ErrRefreshTokenReused
	}
	if m.now().UTC().After(sess.expiresAt) {
		sess.revoked = true
		return nil, ErrInvalidRefreshToken
	}

	sess.revoked = true
	m.sessions[newTokenHash] = &memorySession{
		userID:    sess.userID,
		charID:    sess.charID,
		expiresAt: newExpiresAt,
	}
	return &RotatedSessionResult{
		UserID:      sess.userID,
		CharacterID: sess.charID,
	}, nil
}

func (m *mockAuthRepo) RevokeSessionByHash(_ context.Context, tokenHash string) error {
	if sess, ok := m.sessions[tokenHash]; ok {
		sess.revoked = true
	}
	return nil
}

func TestTokenManagerAccessTokenLifecycle(t *testing.T) {
	if _, err := NewTokenManager("too-short"); err == nil {
		t.Fatal("expected error for short JWT secret")
	}

	currentTime := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	tm, err := NewTokenManager(testJWTSecret)
	if err != nil {
		t.Fatalf("NewTokenManager failed: %v", err)
	}
	tm.now = func() time.Time { return currentTime }

	token, err := tm.GenerateAccessToken("user-123", "char-456")
	if err != nil {
		t.Fatalf("GenerateAccessToken failed: %v", err)
	}

	claims, err := tm.ValidateAccessToken(token)
	if err != nil {
		t.Fatalf("ValidateAccessToken failed: %v", err)
	}
	if claims.Subject != "user-123" || claims.CharacterID != "char-456" {
		t.Fatalf("unexpected claims: sub=%q cid=%q", claims.Subject, claims.CharacterID)
	}

	otherTM, err := NewTokenManager("fedcba9876543210fedcba9876543210")
	if err != nil {
		t.Fatalf("NewTokenManager other failed: %v", err)
	}
	otherTM.now = tm.now
	if _, err := otherTM.ValidateAccessToken(token); !errors.Is(err, ErrInvalidAccessToken) {
		t.Fatalf("expected ErrInvalidAccessToken for wrong secret, got %v", err)
	}

	currentTime = currentTime.Add(AccessTokenTTL + time.Second)
	if _, err := tm.ValidateAccessToken(token); !errors.Is(err, ErrInvalidAccessToken) {
		t.Fatalf("expected ErrInvalidAccessToken after TTL expiration, got %v", err)
	}
}

func TestRefreshTokenRotationAndReuseRevocation(t *testing.T) {
	gameData, err := shareddata.LoadAll()
	if err != nil {
		t.Fatalf("LoadAll shared-data failed: %v", err)
	}

	nowFn := func() time.Time { return time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC) }
	tm, err := NewTokenManager(testJWTSecret)
	if err != nil {
		t.Fatalf("NewTokenManager failed: %v", err)
	}
	tm.now = nowFn

	repo := newMockAuthRepo(nowFn)
	svc, err := NewService(repo, tm, gameData, nil)
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	svc.now = nowFn

	ctx := context.Background()
	regResult, err := svc.Register(ctx, RegisterInput{
		Email:         "Warden@Example.com",
		Password:      "StrongPass123",
		CharacterName: "Kaelen",
	})
	if err != nil {
		t.Fatalf("Register failed: %v", err)
	}

	firstRefresh := regResult.RefreshToken
	newAccess, rotatedRefresh, err := svc.Refresh(ctx, firstRefresh)
	if err != nil {
		t.Fatalf("first Refresh failed: %v", err)
	}
	if newAccess == "" || rotatedRefresh == "" || rotatedRefresh == firstRefresh {
		t.Fatalf("expected rotated refresh token and non-empty access token")
	}

	// Replaying the already-rotated token must revoke all user sessions and fail.
	if _, _, err := svc.Refresh(ctx, firstRefresh); !errors.Is(err, ErrInvalidRefreshToken) {
		t.Fatalf("expected ErrInvalidRefreshToken on replay, got %v", err)
	}

	// Subsequent refresh with the newly rotated token must also fail because all sessions were revoked.
	if _, _, err := svc.Refresh(ctx, rotatedRefresh); !errors.Is(err, ErrInvalidRefreshToken) {
		t.Fatalf("expected ErrInvalidRefreshToken after reuse revocation, got %v", err)
	}
}
