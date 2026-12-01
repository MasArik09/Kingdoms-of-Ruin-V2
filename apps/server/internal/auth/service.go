package auth

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	shareddata "kingdoms-of-ruin/shared-data"
)

const (
	minPasswordLen      = 8
	maxPasswordLen      = 128
	minCharacterNameLen = 3
	maxCharacterNameLen = 24
	maxEmailLen         = 255
)

var (
	// ErrInvalidInput indicates request validation failure.
	ErrInvalidInput = errors.New("invalid input")
	// ErrEmailExists indicates the email address is already registered.
	ErrEmailExists = errors.New("email is already registered")
	// ErrInvalidCredentials indicates wrong email or password.
	ErrInvalidCredentials = errors.New("invalid email or password")
	// ErrInvalidRefreshToken indicates missing, expired, unknown, or reused refresh token.
	ErrInvalidRefreshToken = errors.New("invalid refresh token")
	// ErrRefreshTokenReused indicates an already-revoked refresh token was replayed.
	ErrRefreshTokenReused = errors.New("refresh token reuse detected")
)

// RegisterInput holds user-supplied registration fields.
type RegisterInput struct {
	Email         string
	Password      string
	CharacterName string
}

// LoginInput holds user-supplied login fields.
type LoginInput struct {
	Email    string
	Password string
}

// AuthResult contains the response token, character summary, and raw refresh token for cookie setting.
type AuthResult struct {
	AccessToken  string
	RefreshToken string
	Character    CharacterDTO
}

// Service implements authentication, registration bootstrap, and refresh token rotation.
type Service struct {
	repo         Repository
	tokens       *TokenManager
	baseStats    StatsDTO
	starterItems []StarterItemSeed
	logger       *slog.Logger
	now          func() time.Time
}

// NewService validates starter item definitions against shared-data and returns an auth Service.
func NewService(repo Repository, tokens *TokenManager, gameData shareddata.GameData, logger *slog.Logger) (*Service, error) {
	starterItems, err := resolveStarterItems(gameData.Items)
	if err != nil {
		return nil, err
	}
	return &Service{
		repo:   repo,
		tokens: tokens,
		baseStats: StatsDTO{
			Vitality: gameData.Combat.BaseStats.Vitality,
			Strength: gameData.Combat.BaseStats.Strength,
			Agility:  gameData.Combat.BaseStats.Agility,
		},
		starterItems: starterItems,
		logger:       logger,
		now:          time.Now,
	}, nil
}

// Register creates a user, starter character, starter inventory, settlement state, and session atomically.
func (s *Service) Register(ctx context.Context, input RegisterInput) (*AuthResult, error) {
	email, charName, err := validateRegisterInput(input)
	if err != nil {
		return nil, fmt.Errorf("%w: %s", ErrInvalidInput, err.Error())
	}
	passwordHash, err := HashPassword(input.Password)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}
	rawRefresh, refreshHash, err := GenerateRefreshToken()
	if err != nil {
		return nil, err
	}

	expiresAt := s.now().UTC().Add(RefreshTokenTTL)
	userID, charID, err := s.repo.CreateAccountTx(ctx, email, passwordHash, charName, s.baseStats, s.starterItems, refreshHash, expiresAt)
	if err != nil {
		return nil, err
	}
	accessToken, err := s.tokens.GenerateAccessToken(userID, charID)
	if err != nil {
		return nil, err
	}

	return &AuthResult{
		AccessToken:  accessToken,
		RefreshToken: rawRefresh,
		Character:    CharacterDTO{ID: charID, Name: charName, Level: 1, XP: 0, Stats: s.baseStats},
	}, nil
}

// Login verifies user credentials and creates a new refresh session.
func (s *Service) Login(ctx context.Context, input LoginInput) (*AuthResult, error) {
	email, err := normalizeAndValidateEmail(input.Email)
	if err != nil || input.Password == "" || len(input.Password) > maxPasswordLen {
		s.runDummyVerify(input.Password)
		return nil, ErrInvalidCredentials
	}

	rec, err := s.repo.FindUserByEmail(ctx, email)
	if err != nil {
		if errors.Is(err, ErrInvalidCredentials) {
			s.runDummyVerify(input.Password)
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}

	matched, err := VerifyPassword(input.Password, rec.PasswordHash)
	if err != nil {
		return nil, fmt.Errorf("verify password: %w", err)
	}
	if !matched {
		return nil, ErrInvalidCredentials
	}

	rawRefresh, refreshHash, err := GenerateRefreshToken()
	if err != nil {
		return nil, err
	}
	if err := s.repo.CreateSession(ctx, rec.UserID, refreshHash, s.now().UTC().Add(RefreshTokenTTL)); err != nil {
		return nil, err
	}
	accessToken, err := s.tokens.GenerateAccessToken(rec.UserID, rec.Character.ID)
	if err != nil {
		return nil, err
	}

	return &AuthResult{AccessToken: accessToken, RefreshToken: rawRefresh, Character: rec.Character}, nil
}

// Refresh rotates a valid refresh token and revokes all user sessions if reuse is detected.
func (s *Service) Refresh(ctx context.Context, rawRefreshToken string) (string, string, error) {
	if strings.TrimSpace(rawRefreshToken) == "" {
		return "", "", ErrInvalidRefreshToken
	}

	oldHash := HashRefreshToken(rawRefreshToken)
	nextRaw, nextHash, err := GenerateRefreshToken()
	if err != nil {
		return "", "", err
	}

	rotated, err := s.repo.RotateRefreshSessionTx(ctx, oldHash, nextHash, s.now().UTC().Add(RefreshTokenTTL))
	if err != nil {
		if errors.Is(err, ErrRefreshTokenReused) {
			if s.logger != nil {
				s.logger.Warn("refresh token reuse detected; all user sessions revoked")
			}
			return "", "", ErrInvalidRefreshToken
		}
		return "", "", err
	}

	accessToken, err := s.tokens.GenerateAccessToken(rotated.UserID, rotated.CharacterID)
	if err != nil {
		return "", "", err
	}
	return accessToken, nextRaw, nil
}

// Logout revokes the session associated with the provided refresh token if present.
func (s *Service) Logout(ctx context.Context, rawRefreshToken string) error {
	if strings.TrimSpace(rawRefreshToken) == "" {
		return nil
	}
	return s.repo.RevokeSessionByHash(ctx, HashRefreshToken(rawRefreshToken))
}

func (s *Service) runDummyVerify(password string) {
	if err := DummyVerify(password); err != nil && s.logger != nil {
		s.logger.Warn("dummy password verification failed", slog.String("error", err.Error()))
	}
}

func resolveStarterItems(catalog shareddata.ItemsCatalog) ([]StarterItemSeed, error) {
	known := make(map[string]bool, len(catalog.Items))
	for _, item := range catalog.Items {
		known[item.ID] = true
	}
	required := []StarterItemSeed{{ItemDefID: "rusty_sword", Quantity: 1}, {ItemDefID: "timber", Quantity: 5}}
	for _, item := range required {
		if !known[item.ItemDefID] {
			return nil, fmt.Errorf("starter item %q is missing from shared-data/items.json", item.ItemDefID)
		}
	}
	return required, nil
}

func validateRegisterInput(input RegisterInput) (string, string, error) {
	email, err := normalizeAndValidateEmail(input.Email)
	if err != nil {
		return "", "", err
	}
	if len(input.Password) < minPasswordLen || len(input.Password) > maxPasswordLen {
		return "", "", fmt.Errorf("password must be %d..%d characters", minPasswordLen, maxPasswordLen)
	}
	charName := strings.TrimSpace(input.CharacterName)
	if n := utf8.RuneCountInString(charName); n < minCharacterNameLen || n > maxCharacterNameLen {
		return "", "", fmt.Errorf("characterName must be %d..%d characters", minCharacterNameLen, maxCharacterNameLen)
	}
	return email, charName, nil
}

func normalizeAndValidateEmail(raw string) (string, error) {
	normalized := strings.ToLower(strings.TrimSpace(raw))
	if normalized == "" || len(normalized) > maxEmailLen || strings.ContainsAny(normalized, " \t\r\n") {
		return "", errors.New("valid email is required")
	}
	addr, err := mail.ParseAddress(normalized)
	if err != nil || addr.Address != normalized {
		return "", errors.New("valid email is required")
	}
	local, domain, found := strings.Cut(normalized, "@")
	if !found || local == "" || !strings.Contains(domain, ".") || strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") {
		return "", errors.New("valid email is required")
	}
	return normalized, nil
}
