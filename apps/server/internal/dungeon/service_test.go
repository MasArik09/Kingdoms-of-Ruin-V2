package dungeon

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"testing"

	"kingdoms-of-ruin/apps/server/internal/character"
	shareddata "kingdoms-of-ruin/shared-data"
)

type mockRun struct {
	characterID string
	status      string
	seed        int64
}

type mockDungeonRepo struct {
	hasRiftGate bool
	runs        map[string]*mockRun
	inventory   map[string]int
	xp          int
	level       int
}

func newMockDungeonRepo(hasRiftGate bool) *mockDungeonRepo {
	return &mockDungeonRepo{
		hasRiftGate: hasRiftGate,
		runs:        make(map[string]*mockRun),
		inventory:   make(map[string]int),
		level:       1,
	}
}

func (m *mockDungeonRepo) StartRunTx(_ context.Context, characterID string, seed int64) (string, error) {
	if !m.hasRiftGate {
		return "", ErrRiftGateRequired
	}
	for _, r := range m.runs {
		if r.characterID == characterID && r.status == "active" {
			r.status = "abandoned"
		}
	}
	runID := "11111111-1111-4111-8111-111111111111"
	m.runs[runID] = &mockRun{characterID: characterID, status: "active", seed: seed}
	return runID, nil
}

func (m *mockDungeonRepo) CompleteRunTx(
	_ context.Context,
	characterID, runID, outcome string,
	claimedLoot map[string]int,
	xpGained int,
) (*CompleteResult, error) {
	run, ok := m.runs[runID]
	if !ok || run.characterID != characterID {
		return nil, ErrRunNotFound
	}
	if run.status != "active" {
		return nil, ErrRunAlreadyFinalized
	}
	for itemID, qty := range claimedLoot {
		if qty <= 0 {
			return nil, errors.New("repository received non-positive item quantity")
		}
		m.inventory[itemID] += qty
	}
	m.xp += xpGained
	m.level = 1 + (m.xp / 100)
	run.status = outcome

	items := make([]character.InventoryItemDTO, 0, len(m.inventory))
	for itemID, qty := range m.inventory {
		items = append(items, character.InventoryItemDTO{
			ID: itemID, ItemDefID: itemID, Quantity: qty, Metadata: json.RawMessage(`{}`),
		})
	}
	return &CompleteResult{
		Outcome:        outcome,
		ClaimedLoot:    maps.Clone(claimedLoot),
		XPGained:       xpGained,
		Character:      character.CharacterDTO{ID: characterID, Name: "Kaelen", Level: m.level, XP: m.xp},
		InventoryItems: items,
	}, nil
}

func newTestService(t *testing.T, repo Repository) *Service {
	t.Helper()
	items, err := shareddata.LoadItems()
	if err != nil {
		t.Fatalf("LoadItems failed: %v", err)
	}
	svc, err := NewService(repo, items)
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	return svc
}

func TestStartRunRequiresRiftGateAndGeneratesPositiveSeed(t *testing.T) {
	ctx := context.Background()
	svcBlocked := newTestService(t, newMockDungeonRepo(false))
	if _, err := svcBlocked.StartRun(ctx, "char-1"); !errors.Is(err, ErrRiftGateRequired) {
		t.Fatalf("expected ErrRiftGateRequired, got %v", err)
	}

	svcReady := newTestService(t, newMockDungeonRepo(true))
	res, err := svcReady.StartRun(ctx, "char-1")
	if err != nil {
		t.Fatalf("StartRun failed: %v", err)
	}
	if res.RunID == "" || res.DungeonSeed <= 0 {
		t.Fatalf("expected valid runId and positive seed, got %+v", res)
	}
}

func TestCompleteRunExtractionClampingAndReplayGuard(t *testing.T) {
	ctx := context.Background()
	repo := newMockDungeonRepo(true)
	svc := newTestService(t, repo)

	start, err := svc.StartRun(ctx, "char-1")
	if err != nil {
		t.Fatalf("StartRun failed: %v", err)
	}

	res, err := svc.CompleteRun(ctx, "char-1", CompleteInput{
		RunID:           start.RunID,
		Outcome:         "extracted",
		CollectedLoot:   map[string]int{"ruin_stone": 99, "iron_shard": 4},
		EnemiesDefeated: 150, // clamped to 100
	})
	if err != nil {
		t.Fatalf("CompleteRun extracted failed: %v", err)
	}
	// 40 + (100 * 15) = 1540 XP -> level 1 + 15 = 16
	if res.XPGained != 1540 || res.Character.XP != 1540 || res.Character.Level != 16 {
		t.Fatalf("unexpected XP/level payout: %+v", res)
	}
	if res.ClaimedLoot["ruin_stone"] != 50 || res.ClaimedLoot["iron_shard"] != 4 {
		t.Fatalf("expected clamped loot {ruin_stone:50, iron_shard:4}, got %+v", res.ClaimedLoot)
	}

	if _, err := svc.CompleteRun(ctx, "char-1", CompleteInput{
		RunID:   start.RunID,
		Outcome: "extracted",
	}); !errors.Is(err, ErrRunAlreadyFinalized) {
		t.Fatalf("expected ErrRunAlreadyFinalized on replay, got %v", err)
	}
}

func TestCompleteRunDefeatSalvageAndValidation(t *testing.T) {
	ctx := context.Background()
	repo := newMockDungeonRepo(true)
	svc := newTestService(t, repo)

	start, err := svc.StartRun(ctx, "char-1")
	if err != nil {
		t.Fatalf("StartRun failed: %v", err)
	}

	if _, err := svc.CompleteRun(ctx, "char-1", CompleteInput{
		RunID:         start.RunID,
		Outcome:       "died",
		CollectedLoot: map[string]int{"void_crystal": 2},
	}); !errors.Is(err, ErrUnknownItem) {
		t.Fatalf("expected ErrUnknownItem, got %v", err)
	}

	if _, err := svc.CompleteRun(ctx, "char-1", CompleteInput{
		RunID:         start.RunID,
		Outcome:       "died",
		CollectedLoot: map[string]int{"timber": -1},
	}); !errors.Is(err, ErrInvalidLoot) {
		t.Fatalf("expected ErrInvalidLoot for negative count, got %v", err)
	}

	res, err := svc.CompleteRun(ctx, "char-1", CompleteInput{
		RunID:           start.RunID,
		Outcome:         "died",
		CollectedLoot:   map[string]int{"ruin_stone": 9, "iron_shard": 3},
		EnemiesDefeated: 4,
	})
	if err != nil {
		t.Fatalf("CompleteRun died failed: %v", err)
	}
	// floor(9 * 0.25) = 2, floor(3 * 0.25) = 0 (omitted); XP = 10 + 4*5 = 30 -> level 1
	if res.ClaimedLoot["ruin_stone"] != 2 {
		t.Fatalf("expected ruin_stone=2 salvage, got %+v", res.ClaimedLoot)
	}
	if _, exists := res.ClaimedLoot["iron_shard"]; exists {
		t.Fatalf("expected zero-quantity salvage item to be omitted, got %+v", res.ClaimedLoot)
	}
	if res.XPGained != 30 || res.Character.Level != 1 {
		t.Fatalf("expected 30 XP and level 1, got xp=%d level=%d", res.XPGained, res.Character.Level)
	}
}
