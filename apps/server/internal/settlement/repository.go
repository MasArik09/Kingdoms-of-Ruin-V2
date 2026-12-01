package settlement

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"kingdoms-of-ruin/apps/server/internal/character"
)

const rollbackTimeout = 5 * time.Second

// Repository defines transactional settlement and crafting persistence operations.
type Repository interface {
	BuildTx(ctx context.Context, characterID, plotID, buildingID string, cost map[string]int) (*MutationResult, error)
	UpgradeTx(ctx context.Context, characterID, plotID string, resolveCost UpgradeCostResolver) (*MutationResult, error)
	CraftTx(ctx context.Context, characterID, itemID string, outputQty int, stationID string, requiredLevel int, ingredients map[string]int) (*CraftResult, error)
}

type pgxRepository struct {
	pool   *pgxpool.Pool
	logger *slog.Logger
}

// NewRepository constructs a PostgreSQL-backed settlement Repository.
func NewRepository(pool *pgxpool.Pool, logger *slog.Logger) Repository {
	return &pgxRepository{pool: pool, logger: logger}
}

func (r *pgxRepository) BuildTx(ctx context.Context, characterID, plotID, buildingID string, cost map[string]int) (*MutationResult, error) {
	return r.mutateSettlementTx(ctx, characterID, "build", func(tx pgx.Tx, buildings []PlacedBuilding) ([]PlacedBuilding, error) {
		if findPlotIndex(buildings, plotID) >= 0 {
			return nil, ErrPlotOccupied
		}
		if err := deductMaterialsTx(ctx, tx, characterID, cost); err != nil {
			return nil, err
		}
		return append(buildings, PlacedBuilding{PlotID: plotID, BuildingID: buildingID, Level: 1}), nil
	})
}

func (r *pgxRepository) UpgradeTx(ctx context.Context, characterID, plotID string, resolveCost UpgradeCostResolver) (*MutationResult, error) {
	return r.mutateSettlementTx(ctx, characterID, "upgrade", func(tx pgx.Tx, buildings []PlacedBuilding) ([]PlacedBuilding, error) {
		idx := findPlotIndex(buildings, plotID)
		if idx < 0 {
			return nil, ErrPlotEmpty
		}
		cost, err := resolveCost(buildings[idx].BuildingID, buildings[idx].Level)
		if err != nil {
			return nil, err
		}
		if err = deductMaterialsTx(ctx, tx, characterID, cost); err != nil {
			return nil, err
		}
		buildings[idx].Level++
		return buildings, nil
	})
}

func (r *pgxRepository) CraftTx(ctx context.Context, characterID, itemID string, outputQty int, stationID string, requiredLevel int, ingredients map[string]int) (*CraftResult, error) {
	var result *CraftResult
	err := r.withTx(ctx, "craft", func(tx pgx.Tx) error {
		buildings, err := lockSettlementBuildingsTx(ctx, tx, characterID)
		if err != nil { return err }
		if !hasRequiredStation(buildings, stationID, requiredLevel) { return ErrStationRequired }
		if err = deductMaterialsTx(ctx, tx, characterID, ingredients); err != nil { return err }
		const upsertSQL = `INSERT INTO inventory_items (character_id, item_def_id, quantity, metadata_json) VALUES ($1, $2, $3, '{}'::jsonb)
			ON CONFLICT (character_id, item_def_id) DO UPDATE SET quantity = inventory_items.quantity + EXCLUDED.quantity`
		if _, err = tx.Exec(ctx, upsertSQL, characterID, itemID, outputQty); err != nil {
			return fmt.Errorf("upsert crafted item %s: %w", itemID, err)
		}
		items, err := listInventoryTx(ctx, tx, characterID)
		if err != nil { return err }
		result = &CraftResult{CraftedItemID: itemID, InventoryItems: items}
		return nil
	})
	return result, err
}

func (r *pgxRepository) mutateSettlementTx(ctx context.Context, characterID, op string, mutate func(pgx.Tx, []PlacedBuilding) ([]PlacedBuilding, error)) (*MutationResult, error) {
	var result *MutationResult
	err := r.withTx(ctx, op, func(tx pgx.Tx) error {
		buildings, err := lockSettlementBuildingsTx(ctx, tx, characterID)
		if err != nil {
			return err
		}
		updated, err := mutate(tx, buildings)
		if err != nil {
			return err
		}
		encoded, err := json.Marshal(updated)
		if err != nil {
			return fmt.Errorf("marshal buildings_jsonb: %w", err)
		}
		var state character.SettlementStateDTO
		var gridBytes, buildingsBytes []byte
		const updateSQL = `UPDATE settlement_states SET buildings_jsonb = $2::jsonb, schema_version = schema_version + 1, updated_at = NOW()
			WHERE character_id = $1 RETURNING schema_version, grid_data_jsonb, buildings_jsonb, updated_at`
		if err = tx.QueryRow(ctx, updateSQL, characterID, string(encoded)).Scan(&state.SchemaVersion, &gridBytes, &buildingsBytes, &state.UpdatedAt); err != nil {
			return fmt.Errorf("update settlement state: %w", err)
		}
		state.GridData, state.Buildings = rawOrDefault(gridBytes, `{}`), rawOrDefault(buildingsBytes, `[]`)
		items, err := listInventoryTx(ctx, tx, characterID)
		if err != nil {
			return err
		}
		result = &MutationResult{SettlementState: state, InventoryItems: items}
		return nil
	})
	return result, err
}

func (r *pgxRepository) withTx(ctx context.Context, op string, fn func(tx pgx.Tx) error) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin %s transaction: %w", op, err)
	}
	defer func() {
		rbCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), rollbackTimeout)
		defer cancel()
		if rbErr := tx.Rollback(rbCtx); rbErr != nil && !errors.Is(rbErr, pgx.ErrTxClosed) && r.logger != nil {
			r.logger.Error("failed to rollback settlement transaction", slog.String("operation", op), slog.String("error", rbErr.Error()))
		}
	}()
	if err := fn(tx); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit %s transaction: %w", op, err)
	}
	return nil
}

func lockSettlementBuildingsTx(ctx context.Context, tx pgx.Tx, characterID string) ([]PlacedBuilding, error) {
	var schemaVersion int
	var gridBytes, buildingsBytes []byte
	err := tx.QueryRow(ctx, `SELECT schema_version, grid_data_jsonb, buildings_jsonb FROM settlement_states WHERE character_id = $1 FOR UPDATE`, characterID).
		Scan(&schemaVersion, &gridBytes, &buildingsBytes)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCharacterNotFound
		}
		return nil, fmt.Errorf("lock settlement state: %w", err)
	}
	buildings := make([]PlacedBuilding, 0)
	if len(buildingsBytes) > 0 {
		if err := json.Unmarshal(buildingsBytes, &buildings); err != nil {
			return nil, fmt.Errorf("unmarshal buildings_jsonb: %w", err)
		}
	}
	return buildings, nil
}

func deductMaterialsTx(ctx context.Context, tx pgx.Tx, characterID string, cost map[string]int) error {
	if len(cost) == 0 {
		return nil
	}
	itemIDs := make([]string, 0, len(cost))
	for itemID := range cost {
		itemIDs = append(itemIDs, itemID)
	}
	sort.Strings(itemIDs)

	rows, err := tx.Query(ctx, `SELECT id::text, item_def_id, quantity FROM inventory_items WHERE character_id = $1 AND item_def_id = ANY($2) ORDER BY item_def_id FOR UPDATE`, characterID, itemIDs)
	if err != nil {
		return fmt.Errorf("lock inventory items: %w", err)
	}
	defer rows.Close()

	locked := make(map[string]struct{ id string; qty int }, len(itemIDs))
	for rows.Next() {
		var rowID, defID string
		var qty int
		if err := rows.Scan(&rowID, &defID, &qty); err != nil {
			return fmt.Errorf("scan locked inventory item: %w", err)
		}
		locked[defID] = struct{ id string; qty int }{id: rowID, qty: qty}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate locked inventory items: %w", err)
	}
	for _, itemID := range itemIDs {
		reqQty := cost[itemID]
		row, ok := locked[itemID]
		if !ok || row.qty < reqQty {
			return ErrInsufficientResources
		}
		if rem := row.qty - reqQty; rem == 0 {
			if _, err := tx.Exec(ctx, `DELETE FROM inventory_items WHERE id = $1`, row.id); err != nil {
				return fmt.Errorf("delete depleted item %s: %w", itemID, err)
			}
		} else if _, err := tx.Exec(ctx, `UPDATE inventory_items SET quantity = $2 WHERE id = $1`, row.id, rem); err != nil {
			return fmt.Errorf("deduct item %s: %w", itemID, err)
		}
	}
	return nil
}

func listInventoryTx(ctx context.Context, tx pgx.Tx, characterID string) ([]character.InventoryItemDTO, error) {
	rows, err := tx.Query(ctx, `SELECT id::text, item_def_id, quantity, metadata_json FROM inventory_items WHERE character_id = $1 ORDER BY item_def_id ASC`, characterID)
	if err != nil {
		return nil, fmt.Errorf("list inventory items: %w", err)
	}
	defer rows.Close()
	items := make([]character.InventoryItemDTO, 0)
	for rows.Next() {
		var item character.InventoryItemDTO
		var metaBytes []byte
		if err := rows.Scan(&item.ID, &item.ItemDefID, &item.Quantity, &metaBytes); err != nil {
			return nil, fmt.Errorf("scan inventory item: %w", err)
		}
		item.Metadata = rawOrDefault(metaBytes, `{}`)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate inventory items: %w", err)
	}
	return items, nil
}

func findPlotIndex(buildings []PlacedBuilding, plotID string) int {
	for i := range buildings {
		if buildings[i].PlotID == plotID { return i }
	}
	return -1
}

func hasRequiredStation(buildings []PlacedBuilding, stationID string, requiredLevel int) bool {
	for _, b := range buildings {
		if b.BuildingID == stationID && b.Level >= requiredLevel { return true }
	}
	return false
}

func rawOrDefault(raw []byte, fallback string) json.RawMessage {
	if len(raw) == 0 { return json.RawMessage(fallback) }
	return json.RawMessage(raw)
}
