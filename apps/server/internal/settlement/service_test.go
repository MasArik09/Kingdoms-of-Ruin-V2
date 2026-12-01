package settlement

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"testing"

	"kingdoms-of-ruin/apps/server/internal/character"
)

type mockSettlementRepo struct {
	buildings []PlacedBuilding
	inventory map[string]int
}

func newMockRepo(initial map[string]int, buildings ...PlacedBuilding) *mockSettlementRepo {
	inv := make(map[string]int, len(initial))
	maps.Copy(inv, initial)
	return &mockSettlementRepo{buildings: buildings, inventory: inv}
}

func (m *mockSettlementRepo) BuildTx(_ context.Context, _, plotID, buildingID string, cost map[string]int) (*MutationResult, error) {
	for _, b := range m.buildings {
		if b.PlotID == plotID {
			return nil, ErrPlotOccupied
		}
	}
	if err := m.deduct(cost); err != nil {
		return nil, err
	}
	m.buildings = append(m.buildings, PlacedBuilding{PlotID: plotID, BuildingID: buildingID, Level: 1})
	return m.mutationResult(), nil
}

func (m *mockSettlementRepo) UpgradeTx(_ context.Context, _, plotID string, resolve UpgradeCostResolver) (*MutationResult, error) {
	idx := -1
	for i, b := range m.buildings {
		if b.PlotID == plotID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil, ErrPlotEmpty
	}
	cost, err := resolve(m.buildings[idx].BuildingID, m.buildings[idx].Level)
	if err != nil {
		return nil, err
	}
	if err = m.deduct(cost); err != nil {
		return nil, err
	}
	m.buildings[idx].Level++
	return m.mutationResult(), nil
}

func (m *mockSettlementRepo) CraftTx(_ context.Context, _, itemID string, outputQty int, stationID string, requiredLevel int, ingredients map[string]int) (*CraftResult, error) {
	if !hasRequiredStation(m.buildings, stationID, requiredLevel) {
		return nil, ErrStationRequired
	}
	if err := m.deduct(ingredients); err != nil {
		return nil, err
	}
	m.inventory[itemID] += outputQty
	return &CraftResult{CraftedItemID: itemID, InventoryItems: m.snapshotInventory()}, nil
}

func (m *mockSettlementRepo) deduct(cost map[string]int) error {
	for itemID, req := range cost {
		if m.inventory[itemID] < req {
			return ErrInsufficientResources
		}
	}
	for itemID, req := range cost {
		rem := m.inventory[itemID] - req
		if rem == 0 {
			delete(m.inventory, itemID)
		} else {
			m.inventory[itemID] = rem
		}
	}
	return nil
}

func (m *mockSettlementRepo) snapshotInventory() []character.InventoryItemDTO {
	items := make([]character.InventoryItemDTO, 0, len(m.inventory))
	for itemID, qty := range m.inventory {
		items = append(items, character.InventoryItemDTO{
			ID:        itemID,
			ItemDefID: itemID,
			Quantity:  qty,
			Metadata:  json.RawMessage(`{}`),
		})
	}
	return items
}

func (m *mockSettlementRepo) mutationResult() *MutationResult {
	raw, err := json.Marshal(m.buildings)
	if err != nil {
		panic(err)
	}
	return &MutationResult{
		SettlementState: character.SettlementStateDTO{
			SchemaVersion: 2,
			GridData:      json.RawMessage(`{}`),
			Buildings:     raw,
		},
		InventoryItems: m.snapshotInventory(),
	}
}

func TestCatalogLoadsCanonicalBuildingsAndRecipes(t *testing.T) {
	cat, err := LoadCatalog()
	if err != nil {
		t.Fatalf("LoadCatalog failed: %v", err)
	}
	for _, bID := range []string{"rift_gate", "workbench", "lumber_mill"} {
		if _, ok := cat.GetBuilding(bID); !ok {
			t.Fatalf("expected building %q in catalog", bID)
		}
	}
	for _, itemID := range []string{"iron_blade", "traveler_cloak", "healing_salve"} {
		if _, ok := cat.GetRecipe(itemID); !ok {
			t.Fatalf("expected recipe for %q in catalog", itemID)
		}
	}
}

func TestBuildRejectsInvalidPlotUnknownBuildingAndInsufficientResources(t *testing.T) {
	cat, err := LoadCatalog()
	if err != nil {
		t.Fatalf("LoadCatalog failed: %v", err)
	}
	repo := newMockRepo(map[string]int{"timber": 4, "rusty_sword": 1})
	svc, err := NewService(repo, cat)
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}

	ctx := context.Background()
	if _, err := svc.Build(ctx, "char-1", "plot_99", "workbench"); !errors.Is(err, ErrInvalidPlot) {
		t.Fatalf("expected ErrInvalidPlot, got %v", err)
	}
	if _, err := svc.Build(ctx, "char-1", "plot_1", "castle_keep"); !errors.Is(err, ErrUnknownBuilding) {
		t.Fatalf("expected ErrUnknownBuilding, got %v", err)
	}
	if _, err := svc.Build(ctx, "char-1", "plot_1", "workbench"); !errors.Is(err, ErrInsufficientResources) {
		t.Fatalf("expected ErrInsufficientResources, got %v", err)
	}
}

func TestBuildUpgradeAndMaxLevelEnforcement(t *testing.T) {
	cat, err := LoadCatalog()
	if err != nil {
		t.Fatalf("LoadCatalog failed: %v", err)
	}
	repo := newMockRepo(map[string]int{"timber": 13, "ruin_stone": 4, "iron_shard": 2})
	svc, err := NewService(repo, cat)
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	ctx := context.Background()

	if _, err := svc.Build(ctx, "char-1", "plot_1", "workbench"); err != nil {
		t.Fatalf("Build workbench failed: %v", err)
	}
	if _, err := svc.Build(ctx, "char-1", "plot_1", "lumber_mill"); !errors.Is(err, ErrPlotOccupied) {
		t.Fatalf("expected ErrPlotOccupied, got %v", err)
	}

	res, err := svc.Upgrade(ctx, "char-1", "plot_1")
	if err != nil {
		t.Fatalf("Upgrade workbench Lv2 failed: %v", err)
	}
	if len(res.InventoryItems) != 0 {
		t.Fatalf("expected depleted material rows removed, got %d remaining rows", len(res.InventoryItems))
	}

	if _, err := svc.Upgrade(ctx, "char-1", "plot_1"); !errors.Is(err, ErrMaxLevelReached) {
		t.Fatalf("expected ErrMaxLevelReached at Lv2, got %v", err)
	}
}

func TestCraftPrerequisiteAndIngredientDeduction(t *testing.T) {
	cat, err := LoadCatalog()
	if err != nil {
		t.Fatalf("LoadCatalog failed: %v", err)
	}
	repo := newMockRepo(map[string]int{"timber": 5, "rusty_sword": 1})
	svc, err := NewService(repo, cat)
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	ctx := context.Background()

	if _, err := svc.Craft(ctx, "char-1", "iron_blade"); !errors.Is(err, ErrStationRequired) {
		t.Fatalf("expected ErrStationRequired before workbench built, got %v", err)
	}

	if _, err := svc.Build(ctx, "char-1", "plot_1", "workbench"); err != nil {
		t.Fatalf("Build workbench failed: %v", err)
	}
	if _, ok := repo.inventory["timber"]; ok {
		t.Fatal("expected timber row deleted when reaching 0 quantity")
	}

	crafted, err := svc.Craft(ctx, "char-1", "iron_blade")
	if err != nil {
		t.Fatalf("Craft iron_blade failed: %v", err)
	}
	if crafted.CraftedItemID != "iron_blade" || repo.inventory["iron_blade"] != 1 {
		t.Fatalf("expected iron_blade qty 1, got %+v", repo.inventory)
	}
	if _, ok := repo.inventory["rusty_sword"]; ok {
		t.Fatal("expected rusty_sword row deleted when consumed")
	}
}
