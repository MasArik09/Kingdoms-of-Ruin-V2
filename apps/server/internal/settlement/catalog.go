package settlement

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"

	shareddata "kingdoms-of-ruin/shared-data"
)

// RecipeDef defines station prerequisites, output quantity, and ingredient costs for crafting an item.
type RecipeDef struct {
	ItemID       string         `json:"-"`
	StationID    string         `json:"stationId"`
	StationLevel int            `json:"stationLevel"`
	OutputQty    int            `json:"outputQty"`
	Ingredients  map[string]int `json:"ingredients"`
}

// BuildingLevelDef represents upgrade costs for a specific building tier.
type BuildingLevelDef struct {
	Level int            `json:"level"`
	Cost  map[string]int `json:"cost"`
}

// BuildingDef represents a settlement structure definition from buildings.json.
type BuildingDef struct {
	ID       string             `json:"id"`
	Name     string             `json:"name"`
	MaxLevel int                `json:"maxLevel"`
	Levels   []BuildingLevelDef `json:"levels"`
}

type rawItemsFile struct {
	Items []struct {
		ID       string     `json:"id"`
		MaxStack int        `json:"maxStack"`
		Recipe   *RecipeDef `json:"recipe,omitempty"`
	} `json:"items"`
}

type rawBuildingsFile struct {
	Buildings []BuildingDef `json:"buildings"`
}

// Catalog holds validated, read-only indexes of settlement buildings and craftable recipes.
type Catalog struct {
	buildings map[string]BuildingDef
	recipes   map[string]RecipeDef
}

// LoadCatalog parses and validates buildings.json and items.json from embedded shared-data.
func LoadCatalog() (*Catalog, error) {
	itemsRaw, err := shareddata.Files.ReadFile("items.json")
	if err != nil {
		return nil, fmt.Errorf("read embedded items.json: %w", err)
	}
	var itemsFile rawItemsFile
	if err := json.Unmarshal(itemsRaw, &itemsFile); err != nil {
		return nil, fmt.Errorf("parse embedded items.json: %w", err)
	}

	buildingsRaw, err := shareddata.Files.ReadFile("buildings.json")
	if err != nil {
		return nil, fmt.Errorf("read embedded buildings.json: %w", err)
	}
	var buildingsFile rawBuildingsFile
	if err := json.Unmarshal(buildingsRaw, &buildingsFile); err != nil {
		return nil, fmt.Errorf("parse embedded buildings.json: %w", err)
	}

	knownItems := make(map[string]bool, len(itemsFile.Items))
	for _, item := range itemsFile.Items {
		if item.ID == "" || item.MaxStack < 1 {
			return nil, fmt.Errorf("invalid item definition %q", item.ID)
		}
		knownItems[item.ID] = true
	}

	buildings, err := indexBuildings(buildingsFile.Buildings, knownItems)
	if err != nil {
		return nil, err
	}

	recipes, err := indexRecipes(itemsFile, knownItems, buildings)
	if err != nil {
		return nil, err
	}

	return &Catalog{buildings: buildings, recipes: recipes}, nil
}

func indexBuildings(defs []BuildingDef, knownItems map[string]bool) (map[string]BuildingDef, error) {
	if len(defs) == 0 {
		return nil, errors.New("buildings.json must define at least one building")
	}

	indexed := make(map[string]BuildingDef, len(defs))
	for _, b := range defs {
		if b.ID == "" || b.MaxLevel < 1 || len(b.Levels) != b.MaxLevel {
			return nil, fmt.Errorf("building %q has invalid maxLevel or level entries", b.ID)
		}
		for i, lvl := range b.Levels {
			expectedLevel := i + 1
			if lvl.Level != expectedLevel {
				return nil, fmt.Errorf("building %q level index %d expected level %d", b.ID, i, expectedLevel)
			}
			for matID, qty := range lvl.Cost {
				if !knownItems[matID] || qty < 1 {
					return nil, fmt.Errorf("building %q level %d has invalid cost %q=%d", b.ID, lvl.Level, matID, qty)
				}
			}
		}
		indexed[b.ID] = b
	}
	return indexed, nil
}

func indexRecipes(itemsFile rawItemsFile, knownItems map[string]bool, buildings map[string]BuildingDef) (map[string]RecipeDef, error) {
	recipes := make(map[string]RecipeDef)
	for _, item := range itemsFile.Items {
		if item.Recipe == nil {
			continue
		}
		r := *item.Recipe
		r.ItemID = item.ID
		station, ok := buildings[r.StationID]
		if !ok {
			return nil, fmt.Errorf("recipe for %q references unknown station %q", item.ID, r.StationID)
		}
		if r.StationLevel < 1 || r.StationLevel > station.MaxLevel {
			return nil, fmt.Errorf("recipe for %q has out-of-range stationLevel %d", item.ID, r.StationLevel)
		}
		if r.OutputQty < 1 || len(r.Ingredients) == 0 {
			return nil, fmt.Errorf("recipe for %q must have positive outputQty and ingredients", item.ID)
		}
		for ingID, qty := range r.Ingredients {
			if !knownItems[ingID] || qty < 1 {
				return nil, fmt.Errorf("recipe for %q has invalid ingredient %q=%d", item.ID, ingID, qty)
			}
		}
		recipes[item.ID] = r
	}
	return recipes, nil
}

// GetBuilding returns a building definition if present in the catalog.
func (c *Catalog) GetBuilding(buildingID string) (BuildingDef, bool) {
	def, ok := c.buildings[buildingID]
	return def, ok
}

// GetLevelCost returns a defensive copy of the material cost map for the requested building tier.
func (c *Catalog) GetLevelCost(buildingID string, level int) (map[string]int, bool) {
	def, ok := c.buildings[buildingID]
	if !ok || level < 1 || level > len(def.Levels) {
		return nil, false
	}
	return maps.Clone(def.Levels[level-1].Cost), true
}

// GetRecipe returns a defensive copy of the crafting recipe for itemID if craftable.
func (c *Catalog) GetRecipe(itemID string) (RecipeDef, bool) {
	r, ok := c.recipes[itemID]
	if !ok {
		return RecipeDef{}, false
	}
	r.Ingredients = maps.Clone(r.Ingredients)
	return r, true
}
