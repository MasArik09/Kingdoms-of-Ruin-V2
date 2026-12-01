package dungeon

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

type placedBuildingRow struct {
	PlotID     string `json:"plotId"`
	BuildingID string `json:"buildingId"`
	Level      int    `json:"level"`
}

// Repository defines transactional persistence operations for dungeon runs.
type Repository interface {
	StartRunTx(ctx context.Context, characterID string, seed int64) (string, error)
	CompleteRunTx(ctx context.Context, characterID, runID, outcome string, claimedLoot map[string]int, xpGained int) (*CompleteResult, error)
}

type pgxRepository struct {
	pool   *pgxpool.Pool
	logger *slog.Logger
}

// NewRepository constructs a PostgreSQL-backed dungeon Repository.
func NewRepository(pool *pgxpool.Pool, logger *slog.Logger) Repository {
	return &pgxRepository{pool: pool, logger: logger}
}

func (r *pgxRepository) StartRunTx(ctx context.Context, characterID string, seed int64) (string, error) {
	var runID string
	err := r.withTx(ctx, "start_run", func(tx pgx.Tx) error {
		var buildingsBytes []byte
		err := tx.QueryRow(ctx, `SELECT buildings_jsonb FROM settlement_states WHERE character_id = $1 FOR UPDATE`, characterID).Scan(&buildingsBytes)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrCharacterNotFound
			}
			return fmt.Errorf("lock settlement state: %w", err)
		}

		var buildings []placedBuildingRow
		if len(buildingsBytes) > 0 {
			if err := json.Unmarshal(buildingsBytes, &buildings); err != nil {
				return fmt.Errorf("unmarshal buildings_jsonb: %w", err)
			}
		}
		if !hasRiftGate(buildings) {
			return ErrRiftGateRequired
		}

		if _, err := tx.Exec(ctx, `UPDATE run_history SET status = 'abandoned', ended_at = NOW() WHERE character_id = $1 AND status = 'active'`, characterID); err != nil {
			return fmt.Errorf("abandon stale active runs: %w", err)
		}

		if err := tx.QueryRow(ctx, `INSERT INTO run_history (character_id, dungeon_seed, status) VALUES ($1, $2, 'active') RETURNING id::text`, characterID, seed).Scan(&runID); err != nil {
			return fmt.Errorf("insert active run: %w", err)
		}
		return nil
	})
	return runID, err
}

func (r *pgxRepository) CompleteRunTx(ctx context.Context, characterID, runID, outcome string, claimedLoot map[string]int, xpGained int) (*CompleteResult, error) {
	var result *CompleteResult
	err := r.withTx(ctx, "complete_run", func(tx pgx.Tx) error {
		var ownerID, status string
		err := tx.QueryRow(ctx, `SELECT character_id::text, status FROM run_history WHERE id = $1 FOR UPDATE`, runID).Scan(&ownerID, &status)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrRunNotFound
			}
			return fmt.Errorf("lock run_history row: %w", err)
		}
		if ownerID != characterID {
			return ErrRunNotFound
		}
		if status != "active" {
			return ErrRunAlreadyFinalized
		}

		if err := upsertLootTx(ctx, tx, characterID, claimedLoot); err != nil {
			return err
		}

		charDTO, err := awardXPAndLevelTx(ctx, tx, characterID, xpGained)
		if err != nil {
			return err
		}

		lootJSON, err := json.Marshal(claimedLoot)
		if err != nil {
			return fmt.Errorf("marshal claimed loot: %w", err)
		}
		if _, err := tx.Exec(ctx, `UPDATE run_history SET status = $2, loot_claimed_jsonb = $3::jsonb, ended_at = NOW() WHERE id = $1`, runID, outcome, string(lootJSON)); err != nil {
			return fmt.Errorf("finalize run_history row: %w", err)
		}

		items, err := listInventoryTx(ctx, tx, characterID)
		if err != nil {
			return err
		}

		result = &CompleteResult{
			Outcome:        outcome,
			ClaimedLoot:    claimedLoot,
			XPGained:       xpGained,
			Character:      charDTO,
			InventoryItems: items,
		}
		return nil
	})
	return result, err
}

func upsertLootTx(ctx context.Context, tx pgx.Tx, characterID string, claimedLoot map[string]int) error {
	if len(claimedLoot) == 0 {
		return nil
	}
	itemIDs := make([]string, 0, len(claimedLoot))
	for itemID, qty := range claimedLoot {
		if qty > 0 {
			itemIDs = append(itemIDs, itemID)
		}
	}
	sort.Strings(itemIDs)

	const upsertSQL = `INSERT INTO inventory_items (character_id, item_def_id, quantity, metadata_json)
		VALUES ($1, $2, $3, '{}'::jsonb)
		ON CONFLICT (character_id, item_def_id)
		DO UPDATE SET quantity = inventory_items.quantity + EXCLUDED.quantity`
	for _, itemID := range itemIDs {
		qty := claimedLoot[itemID]
		if qty <= 0 {
			continue
		}
		if _, err := tx.Exec(ctx, upsertSQL, characterID, itemID, qty); err != nil {
			return fmt.Errorf("upsert loot item %s: %w", itemID, err)
		}
	}
	return nil
}

func awardXPAndLevelTx(ctx context.Context, tx pgx.Tx, characterID string, xpGained int) (character.CharacterDTO, error) {
	var dto character.CharacterDTO
	var statsBytes []byte
	const updateCharSQL = `UPDATE characters
		SET xp = xp + $2, level = 1 + ((xp + $2) / 100), updated_at = NOW()
		WHERE id = $1
		RETURNING id::text, name, level, xp, stats_json, updated_at`
	if err := tx.QueryRow(ctx, updateCharSQL, characterID, xpGained).Scan(
		&dto.ID, &dto.Name, &dto.Level, &dto.XP, &statsBytes, &dto.UpdatedAt,
	); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return character.CharacterDTO{}, ErrCharacterNotFound
		}
		return character.CharacterDTO{}, fmt.Errorf("update character xp: %w", err)
	}
	if err := json.Unmarshal(statsBytes, &dto.Stats); err != nil {
		return character.CharacterDTO{}, fmt.Errorf("unmarshal character stats: %w", err)
	}
	return dto, nil
}

func listInventoryTx(ctx context.Context, tx pgx.Tx, characterID string) ([]character.InventoryItemDTO, error) {
	rows, err := tx.Query(
		ctx,
		`SELECT id::text, item_def_id, quantity, metadata_json FROM inventory_items WHERE character_id = $1 ORDER BY item_def_id ASC`,
		characterID,
	)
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
		if len(metaBytes) == 0 {
			item.Metadata = json.RawMessage(`{}`)
		} else {
			item.Metadata = json.RawMessage(metaBytes)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate inventory items: %w", err)
	}
	return items, nil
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
			r.logger.Error("failed to rollback dungeon transaction", slog.String("operation", op), slog.String("error", rbErr.Error()))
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

func hasRiftGate(buildings []placedBuildingRow) bool {
	for _, b := range buildings {
		if b.BuildingID == "rift_gate" && b.Level >= 1 {
			return true
		}
	}
	return false
}
