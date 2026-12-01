package character

import (
	"context"
	"errors"
)

// Service provides authenticated character profile lookups.
type Service struct {
	repo Repository
}

// NewService constructs a character Service.
func NewService(repo Repository) *Service {
	return &Service{repo: repo}
}

// GetProfile returns character stats, inventory items, and settlement state for the authenticated characterID.
func (s *Service) GetProfile(ctx context.Context, characterID string) (*ProfileDTO, error) {
	if characterID == "" {
		return nil, errors.New("characterID must not be empty")
	}
	return s.repo.GetProfileByCharacterID(ctx, characterID)
}
