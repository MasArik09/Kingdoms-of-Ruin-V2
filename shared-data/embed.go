package shareddata

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
)

//go:embed *.json
var Files embed.FS

// ItemStats describes optional combat or recovery bonuses on an item definition.
type ItemStats struct {
	AttackPower float64 `json:"attackPower,omitempty"`
	Defense     float64 `json:"defense,omitempty"`
	MaxHpBonus  int     `json:"maxHpBonus,omitempty"`
	HealAmount  int     `json:"healAmount,omitempty"`
}

// ItemDef represents a single item entry in items.json.
type ItemDef struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Category    string     `json:"category"`
	Slot        string     `json:"slot,omitempty"`
	Stackable   bool       `json:"stackable"`
	MaxStack    int        `json:"maxStack"`
	Description string     `json:"description"`
	Stats       *ItemStats `json:"stats,omitempty"`
}

// ItemsCatalog wraps items.json.
type ItemsCatalog struct {
	Version int       `json:"version"`
	Items   []ItemDef `json:"items"`
}

// BuildingEffects defines level effects for a hub building.
type BuildingEffects struct {
	RestoresVitals     bool `json:"restoresVitals,omitempty"`
	OpensDungeonPortal bool `json:"opensDungeonPortal,omitempty"`
	EnablesCrafting    bool `json:"enablesCrafting,omitempty"`
	EnablesStorage     bool `json:"enablesStorage,omitempty"`
	TimberPerRun       int  `json:"timberPerRun,omitempty"`
	AshenHerbPerRun    int  `json:"ashenHerbPerRun,omitempty"`
	MaxHpBonus         int  `json:"maxHpBonus,omitempty"`
}

// BuildingLevel defines costs and effects at a given upgrade tier.
type BuildingLevel struct {
	Level   int             `json:"level"`
	Cost    map[string]int  `json:"cost"`
	Effects BuildingEffects `json:"effects"`
}

// BuildingDef represents a settlement building or hub station in buildings.json.
type BuildingDef struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Kind        string          `json:"kind"`
	Prebuilt    bool            `json:"prebuilt"`
	MaxLevel    int             `json:"maxLevel"`
	Description string          `json:"description"`
	Levels      []BuildingLevel `json:"levels"`
}

// BuildingsCatalog wraps buildings.json.
type BuildingsCatalog struct {
	Version   int           `json:"version"`
	Buildings []BuildingDef `json:"buildings"`
}

// LootDrop defines a weighted item drop entry for an enemy.
type LootDrop struct {
	ItemID string  `json:"itemId"`
	MinQty int     `json:"minQty"`
	MaxQty int     `json:"maxQty"`
	Chance float64 `json:"chance"`
}

// EnemyDef represents an enemy archetype in enemies.json.
type EnemyDef struct {
	ID                  string     `json:"id"`
	Name                string     `json:"name"`
	Archetype           string     `json:"archetype"`
	MaxHP               int        `json:"maxHp"`
	Damage              int        `json:"damage"`
	MoveSpeed           float64    `json:"moveSpeed"`
	AggroRadius         float64    `json:"aggroRadius"`
	PreferredRange      float64    `json:"preferredRange,omitempty"`
	AttackRange         float64    `json:"attackRange"`
	TelegraphDurationMs int        `json:"telegraphDurationMs"`
	LungeSpeed          float64    `json:"lungeSpeed,omitempty"`
	ProjectileSpeed     float64    `json:"projectileSpeed,omitempty"`
	XPReward            int        `json:"xpReward"`
	LootTable           []LootDrop `json:"lootTable"`
}

// EnemiesCatalog wraps enemies.json.
type EnemiesCatalog struct {
	Version int        `json:"version"`
	Enemies []EnemyDef `json:"enemies"`
}

// BaseStats holds starting character attributes.
type BaseStats struct {
	Vitality int `json:"vitality"`
	Strength int `json:"strength"`
	Agility  int `json:"agility"`
}

// DerivedFormulas holds multipliers for derived combat statistics.
type DerivedFormulas struct {
	BaseMaxHP           float64 `json:"baseMaxHp"`
	HPPerVitality       float64 `json:"hpPerVitality"`
	BaseMaxStamina      float64 `json:"baseMaxStamina"`
	StaminaPerAgility   float64 `json:"staminaPerAgility"`
	BaseAttackPower     float64 `json:"baseAttackPower"`
	AttackPerStrength   float64 `json:"attackPerStrength"`
	BaseDefense         float64 `json:"baseDefense"`
	DefensePerVitality  float64 `json:"defensePerVitality"`
	BaseMoveSpeed       float64 `json:"baseMoveSpeed"`
	MoveSpeedPerAgility float64 `json:"moveSpeedPerAgility"`
}

// MeleeComboConfig holds melee arc and hit-stop constants.
type MeleeComboConfig struct {
	MaxSteps          int       `json:"maxSteps"`
	ArcDegrees        float64   `json:"arcDegrees"`
	Range             float64   `json:"range"`
	DamageMultipliers []float64 `json:"damageMultipliers"`
	HitStopMs         int       `json:"hitStopMs"`
}

// DashConfig holds dash stamina, duration, and i-frame constants.
type DashConfig struct {
	StaminaCost     float64 `json:"staminaCost"`
	DurationMs      int     `json:"durationMs"`
	IFramesMs       int     `json:"iFramesMs"`
	CooldownMs      int     `json:"cooldownMs"`
	SpeedMultiplier float64 `json:"speedMultiplier"`
}

// DeathPenaltyConfig defines material retention rules when defeated in a run.
type DeathPenaltyConfig struct {
	MaterialRetentionRatio float64 `json:"materialRetentionRatio"`
	KeepEquippedGear       bool    `json:"keepEquippedGear"`
}

// CombatConstants wraps combat_constants.json.
type CombatConstants struct {
	Version         int                `json:"version"`
	SimulationHz    int                `json:"simulationHz"`
	BaseStats       BaseStats          `json:"baseStats"`
	DerivedFormulas DerivedFormulas    `json:"derivedFormulas"`
	MeleeCombo      MeleeComboConfig   `json:"meleeCombo"`
	Dash            DashConfig         `json:"dash"`
	DeathPenalty    DeathPenaltyConfig `json:"deathPenalty"`
}

// GameData bundles all parsed shared-data JSON contracts.
type GameData struct {
	Items     ItemsCatalog
	Buildings BuildingsCatalog
	Enemies   EnemiesCatalog
	Combat    CombatConstants
}

func loadJSONFile(filename string, target any) error {
	raw, err := Files.ReadFile(filename)
	if err != nil {
		return fmt.Errorf("read embedded %s: %w", filename, err)
	}
	if err := json.Unmarshal(raw, target); err != nil {
		return fmt.Errorf("parse embedded %s: %w", filename, err)
	}
	return nil
}

// LoadItems parses and validates items.json from the embedded filesystem.
func LoadItems() (ItemsCatalog, error) {
	var catalog ItemsCatalog
	if err := loadJSONFile("items.json", &catalog); err != nil {
		return ItemsCatalog{}, err
	}
	if len(catalog.Items) == 0 {
		return ItemsCatalog{}, errors.New("items.json must contain at least one item")
	}
	return catalog, nil
}

// LoadAll parses and validates all embedded shared-data JSON files.
func LoadAll() (GameData, error) {
	items, err := LoadItems()
	if err != nil {
		return GameData{}, err
	}

	var buildings BuildingsCatalog
	if err := loadJSONFile("buildings.json", &buildings); err != nil {
		return GameData{}, err
	}
	if len(buildings.Buildings) == 0 {
		return GameData{}, errors.New("buildings.json must contain at least one building")
	}

	var enemies EnemiesCatalog
	if err := loadJSONFile("enemies.json", &enemies); err != nil {
		return GameData{}, err
	}
	if len(enemies.Enemies) == 0 {
		return GameData{}, errors.New("enemies.json must contain at least one enemy")
	}

	var combat CombatConstants
	if err := loadJSONFile("combat_constants.json", &combat); err != nil {
		return GameData{}, err
	}
	if combat.SimulationHz <= 0 {
		return GameData{}, errors.New("combat_constants.json simulationHz must be positive")
	}

	return GameData{
		Items:     items,
		Buildings: buildings,
		Enemies:   enemies,
		Combat:    combat,
	}, nil
}
