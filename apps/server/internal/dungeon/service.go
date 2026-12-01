package dungeon

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"

	"kingdoms-of-ruin/apps/server/internal/character"
	shareddata "kingdoms-of-ruin/shared-data"
)

const (
	maxLootPerItem  = 50
	maxEnemiesCount = 100
	seedRangeMax    = int64(1) << 52
)

var (
	ErrCharacterNotFound   = errors.New("character settlement not found")
	ErrRiftGateRequired    = errors.New("rift_gate must be built before entering the crypt")
	ErrInvalidRunID        = errors.New("invalid runId format")
	ErrInvalidOutcome      = errors.New("outcome must be extracted or died")
	ErrInvalidLoot         = errors.New("collectedLoot and enemiesDefeated must not be negative")
	ErrUnknownItem         = errors.New("collectedLoot contains unknown item definition")
	ErrRunNotFound         = errors.New("dungeon run not found")
	ErrRunAlreadyFinalized = errors.New("run already finalized")
)

// StartResult holds the newly created active run ID and deterministic seed.
type StartResult struct {
	RunID       string `json:"runId"`
	DungeonSeed int64  `json:"dungeonSeed"`
}

// CompleteInput represents the client payload for completing an active dungeon run.
type CompleteInput struct {
	RunID           string
	Outcome         string
	CollectedLoot   map[string]int
	EnemiesDefeated int
}

// CompleteResult holds the finalized run outcome, claimed loot, XP gained, and updated snapshots.
type CompleteResult struct {
	Outcome        string                       `json:"outcome"`
	ClaimedLoot    map[string]int               `json:"claimedLoot"`
	XPGained       int                          `json:"xpGained"`
	Character      character.CharacterDTO       `json:"character"`
	InventoryItems []character.InventoryItemDTO `json:"inventoryItems"`
}

// Service implements server-authoritative dungeon run start and completion logic.
type Service struct {
	repo       Repository
	knownItems map[string]bool
}

// NewService constructs a dungeon Service validated against the embedded items catalog.
func NewService(repo Repository, items shareddata.ItemsCatalog) (*Service, error) {
	if repo == nil {
		return nil, errors.New("dungeon repository must not be nil")
	}
	if len(items.Items) == 0 {
		return nil, errors.New("items catalog must not be empty")
	}
	known := make(map[string]bool, len(items.Items))
	for _, item := range items.Items {
		if item.ID != "" {
			known[item.ID] = true
		}
	}
	return &Service{repo: repo, knownItems: known}, nil
}

// StartRun verifies rift_gate prerequisite, rotates any stale active run, and creates a new active run.
func (s *Service) StartRun(ctx context.Context, characterID string) (*StartResult, error) {
	if characterID == "" {
		return nil, ErrCharacterNotFound
	}
	seed, err := generateCryptoSeed()
	if err != nil {
		return nil, fmt.Errorf("generate dungeon seed: %w", err)
	}
	runID, err := s.repo.StartRunTx(ctx, characterID, seed)
	if err != nil {
		return nil, err
	}
	return &StartResult{RunID: runID, DungeonSeed: seed}, nil
}

// CompleteRun validates inputs, computes extraction/defeat rewards, and persists results atomically.
func (s *Service) CompleteRun(ctx context.Context, characterID string, input CompleteInput) (*CompleteResult, error) {
	if characterID == "" {
		return nil, ErrCharacterNotFound
	}
	cleanRunID := strings.TrimSpace(input.RunID)
	if !isValidUUID(cleanRunID) {
		return nil, ErrInvalidRunID
	}
	cleanOutcome := strings.TrimSpace(input.Outcome)
	if cleanOutcome != "extracted" && cleanOutcome != "died" {
		return nil, ErrInvalidOutcome
	}

	enemies := input.EnemiesDefeated
	if enemies < 0 {
		return nil, ErrInvalidLoot
	}
	if enemies > maxEnemiesCount {
		enemies = maxEnemiesCount
	}

	claimedLoot := make(map[string]int)
	for rawID, qty := range input.CollectedLoot {
		itemID := strings.TrimSpace(rawID)
		if !s.knownItems[itemID] {
			return nil, ErrUnknownItem
		}
		if qty < 0 {
			return nil, ErrInvalidLoot
		}
		if qty == 0 {
			continue
		}
		if qty > maxLootPerItem {
			qty = maxLootPerItem
		}
		if cleanOutcome == "died" {
			qty = qty / 4
		}
		if qty > 0 {
			claimedLoot[itemID] = qty
		}
	}

	xpGained := 10 + (enemies * 5)
	if cleanOutcome == "extracted" {
		xpGained = 40 + (enemies * 15)
	}

	return s.repo.CompleteRunTx(ctx, characterID, cleanRunID, cleanOutcome, claimedLoot, xpGained)
}

func generateCryptoSeed() (int64, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(seedRangeMax))
	if err != nil {
		return 0, err
	}
	return n.Int64() + 1, nil
}

func isValidUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if c != '-' {
				return false
			}
			continue
		}
		isHex := (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
		if !isHex {
			return false
		}
	}
	return true
}
