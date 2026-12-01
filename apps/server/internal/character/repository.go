package character

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrCharacterNotFound indicates no character exists for the authenticated claim ID.
var ErrCharacterNotFound = errors.New("character not found")

// StatsDTO mirrors characters.stats_json.
type StatsDTO struct {
	Vitality int `json:"vitality"`
	Strength int `json:"strength"`
	Agility  int `json:"agility"`
}

// CharacterDTO represents the character row.
type CharacterDTO struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Level     int       `json:"level"`
	XP        int       `json:"xp"`
	Stats     StatsDTO  `json:"stats"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// InventoryItemDTO represents an item stack in inventory_items.
type InventoryItemDTO struct {
	ID        string          `json:"id"`
	ItemDefID string          `json:"itemDefId"`
	Quantity  int             `json:"quantity"`
	Metadata  json.RawMessage `json:"metadata"`
}

// SettlementStateDTO represents the character's settlement_states row.
type SettlementStateDTO struct {
	SchemaVersion int             `json:"schemaVersion"`
	GridData      json.RawMessage `json:"gridData"`
	Buildings     json.RawMessage `json:"buildings"`
	UpdatedAt     time.Time       `json:"updatedAt"`
}

// ProfileDTO aggregates the authenticated character, inventory, and settlement state.
type ProfileDTO struct {
	Character       CharacterDTO       `json:"character"`
	InventoryItems  []InventoryItemDTO `json:"inventoryItems"`
	SettlementState SettlementStateDTO `json:"settlementState"`
}

// Repository defines read operations for character profiles.
type Repository interface {
	GetProfileByCharacterID(ctx context.Context, characterID string) (*ProfileDTO, error)
}

type pgxRepository struct {
	pool *pgxpool.Pool
}

// NewRepository constructs a PostgreSQL-backed character Repository.
func NewRepository(pool *pgxpool.Pool) Repository {
	return &pgxRepository{pool: pool}
}

func (r *pgxRepository) GetProfileByCharacterID(ctx context.Context, characterID string) (*ProfileDTO, error) {
	var char CharacterDTO
	var statsBytes []byte

	err := r.pool.QueryRow(
		ctx,
		`SELECT id::text, name, level, xp, stats_json, updated_at
		 FROM characters
		 WHERE id = $1`,
		characterID,
	).Scan(&char.ID, &char.Name, &char.Level, &char.XP, &statsBytes, &char.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCharacterNotFound
		}
		return nil, fmt.Errorf("query character: %w", err)
	}

	if unmarshalErr := json.Unmarshal(statsBytes, &char.Stats); unmarshalErr != nil {
		return nil, fmt.Errorf("unmarshal character stats: %w", unmarshalErr)
	}

	items, err := r.listInventoryItems(ctx, characterID)
	if err != nil {
		return nil, err
	}

	settlement, err := r.getSettlementState(ctx, characterID)
	if err != nil {
		return nil, err
	}

	return &ProfileDTO{
		Character:       char,
		InventoryItems:  items,
		SettlementState: settlement,
	}, nil
}

func (r *pgxRepository) listInventoryItems(ctx context.Context, characterID string) ([]InventoryItemDTO, error) {
	rows, err := r.pool.Query(
		ctx,
		`SELECT id::text, item_def_id, quantity, metadata_json
		 FROM inventory_items
		 WHERE character_id = $1
		 ORDER BY item_def_id ASC`,
		characterID,
	)
	if err != nil {
		return nil, fmt.Errorf("query inventory items: %w", err)
	}
	defer rows.Close()

	items := make([]InventoryItemDTO, 0)
	for rows.Next() {
		var item InventoryItemDTO
		var metaBytes []byte
		if scanErr := rows.Scan(&item.ID, &item.ItemDefID, &item.Quantity, &metaBytes); scanErr != nil {
			return nil, fmt.Errorf("scan inventory item: %w", scanErr)
		}
		if len(metaBytes) == 0 {
			item.Metadata = json.RawMessage(`{}`)
		} else {
			item.Metadata = json.RawMessage(metaBytes)
		}
		items = append(items, item)
	}

	if rowsErr := rows.Err(); rowsErr != nil {
		return nil, fmt.Errorf("iterate inventory items: %w", rowsErr)
	}

	return items, nil
}

func (r *pgxRepository) getSettlementState(ctx context.Context, characterID string) (SettlementStateDTO, error) {
	var state SettlementStateDTO
	var gridBytes []byte
	var buildingsBytes []byte

	err := r.pool.QueryRow(
		ctx,
		`SELECT schema_version, grid_data_jsonb, buildings_jsonb, updated_at
		 FROM settlement_states
		 WHERE character_id = $1`,
		characterID,
	).Scan(&state.SchemaVersion, &gridBytes, &buildingsBytes, &state.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return SettlementStateDTO{}, ErrCharacterNotFound
		}
		return SettlementStateDTO{}, fmt.Errorf("query settlement state: %w", err)
	}

	if len(gridBytes) == 0 {
		state.GridData = json.RawMessage(`{}`)
	} else {
		state.GridData = json.RawMessage(gridBytes)
	}
	if len(buildingsBytes) == 0 {
		state.Buildings = json.RawMessage(`[]`)
	} else {
		state.Buildings = json.RawMessage(buildingsBytes)
	}

	return state, nil
}
