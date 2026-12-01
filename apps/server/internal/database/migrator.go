package database

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"kingdoms-of-ruin/apps/server/migrations"
)

const (
	migrationTimeout = 30 * time.Second
	rollbackTimeout  = 5 * time.Second
)

const createMigrationsTableSQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
	version TEXT PRIMARY KEY,
	applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`

// RunMigrations applies all pending embedded SQL migrations in lexicographical order.
// Each unapplied migration file and its schema_migrations record execute atomically in a transaction.
func RunMigrations(ctx context.Context, pool *pgxpool.Pool, logger *slog.Logger) error {
	if pool == nil {
		return errors.New("database pool is not initialized")
	}

	migCtx, cancel := context.WithTimeout(ctx, migrationTimeout)
	defer cancel()

	if _, err := pool.Exec(migCtx, createMigrationsTableSQL); err != nil {
		return fmt.Errorf("ensure schema_migrations table: %w", err)
	}

	files, err := listMigrationFiles(migrations.Files)
	if err != nil {
		return err
	}

	applied, err := loadAppliedMigrations(migCtx, pool)
	if err != nil {
		return err
	}

	for _, version := range files {
		if applied[version] {
			if logger != nil {
				logger.Info("migration skipped", slog.String("version", version), slog.String("reason", "already applied"))
			}
			continue
		}

		sqlBytes, readErr := fs.ReadFile(migrations.Files, version)
		if readErr != nil {
			return fmt.Errorf("read migration %s: %w", version, readErr)
		}

		sqlScript := strings.TrimSpace(string(sqlBytes))
		if sqlScript == "" {
			return fmt.Errorf("migration %s is empty", version)
		}

		if err := applyMigration(migCtx, pool, version, sqlScript, logger); err != nil {
			return err
		}

		if logger != nil {
			logger.Info("migration applied", slog.String("version", version))
		}
	}

	return nil
}

func listMigrationFiles(fsys fs.FS) ([]string, error) {
	entries, err := fs.ReadDir(fsys, ".")
	if err != nil {
		return nil, fmt.Errorf("read embedded migrations directory: %w", err)
	}

	var files []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if strings.HasSuffix(name, ".sql") {
			files = append(files, name)
		}
	}

	sort.Strings(files)
	return files, nil
}

func loadAppliedMigrations(ctx context.Context, pool *pgxpool.Pool) (map[string]bool, error) {
	rows, err := pool.Query(ctx, "SELECT version FROM schema_migrations")
	if err != nil {
		return nil, fmt.Errorf("query applied migrations: %w", err)
	}
	defer rows.Close()

	applied := make(map[string]bool)
	for rows.Next() {
		var version string
		if scanErr := rows.Scan(&version); scanErr != nil {
			return nil, fmt.Errorf("scan applied migration version: %w", scanErr)
		}
		applied[version] = true
	}

	if rowsErr := rows.Err(); rowsErr != nil {
		return nil, fmt.Errorf("iterate applied migrations: %w", rowsErr)
	}

	return applied, nil
}

func applyMigration(
	ctx context.Context,
	pool *pgxpool.Pool,
	version string,
	sqlScript string,
	logger *slog.Logger,
) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin migration transaction %s: %w", version, err)
	}

	if _, execErr := tx.Exec(ctx, sqlScript); execErr != nil {
		rollbackTx(ctx, tx, version, logger)
		return fmt.Errorf("execute migration %s: %w", version, execErr)
	}

	if _, insertErr := tx.Exec(ctx, "INSERT INTO schema_migrations (version) VALUES ($1)", version); insertErr != nil {
		rollbackTx(ctx, tx, version, logger)
		return fmt.Errorf("record migration %s: %w", version, insertErr)
	}

	if commitErr := tx.Commit(ctx); commitErr != nil {
		rollbackTx(ctx, tx, version, logger)
		return fmt.Errorf("commit migration %s: %w", version, commitErr)
	}

	return nil
}

func rollbackTx(ctx context.Context, tx pgx.Tx, version string, logger *slog.Logger) {
	rbCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), rollbackTimeout)
	defer cancel()

	if err := tx.Rollback(rbCtx); err != nil && !errors.Is(err, pgx.ErrTxClosed) {
		if logger != nil {
			logger.Error("failed to rollback migration transaction",
				slog.String("version", version),
				slog.String("error", err.Error()),
			)
		}
	}
}
