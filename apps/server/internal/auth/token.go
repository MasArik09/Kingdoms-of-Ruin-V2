package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	AccessTokenTTL    = 15 * time.Minute
	RefreshTokenTTL   = 7 * 24 * time.Hour
	RefreshCookieName = "kor_refresh_token"
	RefreshCookiePath = "/api/auth"
	refreshTokenBytes = 32
	minSecretLen      = 32
)

var (
	// ErrInvalidAccessToken indicates the JWT is missing, malformed, expired, or has an invalid signature.
	ErrInvalidAccessToken = errors.New("invalid access token")
)

// AccessClaims carries authenticated identity claims inside the short-lived JWT access token.
type AccessClaims struct {
	CharacterID string `json:"cid"`
	jwt.RegisteredClaims
}

// TokenManager signs and verifies HS256 JWT access tokens.
type TokenManager struct {
	secret []byte
	now    func() time.Time
}

// NewTokenManager constructs a TokenManager after validating secret length.
func NewTokenManager(jwtSecret string) (*TokenManager, error) {
	if len(jwtSecret) < minSecretLen {
		return nil, fmt.Errorf("jwt secret must be at least %d bytes", minSecretLen)
	}
	secretCopy := make([]byte, len(jwtSecret))
	copy(secretCopy, jwtSecret)

	return &TokenManager{
		secret: secretCopy,
		now:    time.Now,
	}, nil
}

// GenerateAccessToken creates a signed 15-minute HS256 JWT with sub (user_id) and cid (character_id).
func (m *TokenManager) GenerateAccessToken(userID, characterID string) (string, error) {
	if userID == "" || characterID == "" {
		return "", errors.New("userID and characterID must not be empty")
	}

	issuedAt := m.now().UTC()
	claims := AccessClaims{
		CharacterID: characterID,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID,
			IssuedAt:  jwt.NewNumericDate(issuedAt),
			ExpiresAt: jwt.NewNumericDate(issuedAt.Add(AccessTokenTTL)),
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString(m.secret)
	if err != nil {
		return "", fmt.Errorf("sign access token: %w", err)
	}
	return signed, nil
}

// ValidateAccessToken verifies signature, algorithm, expiration, and required claims.
func (m *TokenManager) ValidateAccessToken(tokenString string) (*AccessClaims, error) {
	if tokenString == "" {
		return nil, ErrInvalidAccessToken
	}

	claims := &AccessClaims{}
	parsed, err := jwt.ParseWithClaims(
		tokenString,
		claims,
		func(_ *jwt.Token) (any, error) {
			return m.secret, nil
		},
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithTimeFunc(m.now),
		jwt.WithExpirationRequired(),
	)
	if err != nil || !parsed.Valid {
		return nil, ErrInvalidAccessToken
	}
	if claims.Subject == "" || claims.CharacterID == "" {
		return nil, ErrInvalidAccessToken
	}

	return claims, nil
}

// GenerateRefreshToken produces a 32-byte cryptographically random token and its SHA-256 hex digest.
func GenerateRefreshToken() (rawToken string, tokenHash string, err error) {
	buf := make([]byte, refreshTokenBytes)
	if _, readErr := rand.Read(buf); readErr != nil {
		return "", "", fmt.Errorf("generate refresh token: %w", readErr)
	}

	rawToken = base64.RawURLEncoding.EncodeToString(buf)
	return rawToken, HashRefreshToken(rawToken), nil
}

// HashRefreshToken computes the SHA-256 hex digest stored in sessions.refresh_token_hash.
func HashRefreshToken(rawToken string) string {
	sum := sha256.Sum256([]byte(rawToken))
	return hex.EncodeToString(sum[:])
}
