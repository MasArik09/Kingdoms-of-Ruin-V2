package settlement

import (
	"context"
	"errors"
	"strings"

	"kingdoms-of-ruin/apps/server/internal/character"
)

// PlacedBuilding represents a constructed structure stored in settlement_states.buildings_jsonb.
type PlacedBuilding struct {
	PlotID     string `json:"plotId"`
	BuildingID string `json:"buildingId"`
	Level      int    `json:"level"`
}

// MutationResult holds the updated settlement state and inventory returned after build/upgrade.
type MutationResult struct {
	SettlementState character.SettlementStateDTO `json:"settlementState"`
	InventoryItems  []character.InventoryItemDTO `json:"inventoryItems"`
}

// CraftResult holds the crafted item ID and updated inventory returned after crafting.
type CraftResult struct {
	CraftedItemID  string                       `json:"craftedItemId"`
	InventoryItems []character.InventoryItemDTO `json:"inventoryItems"`
}

// UpgradeCostResolver validates max level and returns the cost map for upgrading a building.
type UpgradeCostResolver func(buildingID string, currentLevel int) (map[string]int, error)

var (
	// ErrInvalidPlot indicates plotId is not in the fixed server plot allowlist.
	ErrInvalidPlot = errors.New("invalid settlement plot")
	// ErrUnknownBuilding indicates buildingId is not defined in buildings.json.
	ErrUnknownBuilding = errors.New("unknown building definition")
	// ErrPlotOccupied indicates the target plot already contains a building.
	ErrPlotOccupied = errors.New("settlement plot is already occupied")
	// ErrPlotEmpty indicates no building exists on the target plot to upgrade.
	ErrPlotEmpty = errors.New("no building exists on the selected plot")
	// ErrMaxLevelReached indicates the building is already at maximum level.
	ErrMaxLevelReached = errors.New("building is already at maximum level")
	// ErrInsufficientResources indicates required materials are missing or too low.
	ErrInsufficientResources = errors.New("insufficient resources")
	// ErrRecipeNotFound indicates the requested item has no crafting recipe.
	ErrRecipeNotFound = errors.New("crafting recipe not found")
	// ErrStationRequired indicates the required crafting station is missing or under-leveled.
	ErrStationRequired = errors.New("required crafting station is not built")
	// ErrCharacterNotFound indicates the authenticated character settlement row does not exist.
	ErrCharacterNotFound = errors.New("character settlement not found")
)

var allowedPlots = map[string]bool{
	"plot_1": true,
	"plot_2": true,
	"plot_3": true,
	"plot_4": true,
}

// Service implements server-authoritative settlement construction, upgrades, and crafting.
type Service struct {
	repo    Repository
	catalog *Catalog
}

// NewService constructs a settlement Service backed by a Repository and validated Catalog.
func NewService(repo Repository, catalog *Catalog) (*Service, error) {
	if repo == nil {
		return nil, errors.New("settlement repository must not be nil")
	}
	if catalog == nil {
		return nil, errors.New("settlement catalog must not be nil")
	}
	return &Service{repo: repo, catalog: catalog}, nil
}

// Build constructs a Level 1 building on an empty allowed plot and deducts Level 1 material costs.
func (s *Service) Build(ctx context.Context, characterID, plotID, buildingID string) (*MutationResult, error) {
	if characterID == "" {
		return nil, ErrCharacterNotFound
	}
	cleanPlot := strings.TrimSpace(plotID)
	if !allowedPlots[cleanPlot] {
		return nil, ErrInvalidPlot
	}
	cleanBuilding := strings.TrimSpace(buildingID)
	cost, ok := s.catalog.GetLevelCost(cleanBuilding, 1)
	if !ok {
		return nil, ErrUnknownBuilding
	}
	return s.repo.BuildTx(ctx, characterID, cleanPlot, cleanBuilding, cost)
}

// Upgrade increments the level of an existing building on plotID if below maxLevel and materials suffice.
func (s *Service) Upgrade(ctx context.Context, characterID, plotID string) (*MutationResult, error) {
	if characterID == "" {
		return nil, ErrCharacterNotFound
	}
	cleanPlot := strings.TrimSpace(plotID)
	if !allowedPlots[cleanPlot] {
		return nil, ErrInvalidPlot
	}
	return s.repo.UpgradeTx(ctx, characterID, cleanPlot, func(buildingID string, currentLevel int) (map[string]int, error) {
		def, ok := s.catalog.GetBuilding(buildingID)
		if !ok {
			return nil, ErrUnknownBuilding
		}
		if currentLevel >= def.MaxLevel {
			return nil, ErrMaxLevelReached
		}
		cost, ok := s.catalog.GetLevelCost(buildingID, currentLevel+1)
		if !ok {
			return nil, ErrMaxLevelReached
		}
		return cost, nil
	})
}

// Craft verifies the required station level in settlement_states, deducts ingredients, and grants outputQty.
func (s *Service) Craft(ctx context.Context, characterID, itemID string) (*CraftResult, error) {
	if characterID == "" {
		return nil, ErrCharacterNotFound
	}
	cleanItem := strings.TrimSpace(itemID)
	recipe, ok := s.catalog.GetRecipe(cleanItem)
	if !ok {
		return nil, ErrRecipeNotFound
	}
	return s.repo.CraftTx(ctx, characterID, cleanItem, recipe.OutputQty, recipe.StationID, recipe.StationLevel, recipe.Ingredients)
}
