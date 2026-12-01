package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const rollbackTimeout = 5 * time.Second

// StarterItemSeed represents a verified item entry granted during registration.
type StarterItemSeed struct {
	ItemDefID string
	Quantity  int
}

// StatsDTO mirrors characters.stats_json.
type StatsDTO struct {
	Vitality int `json:"vitality"`
	Strength int `json:"strength"`
	Agility  int `json:"agility"`
}

// CharacterDTO holds the character profile summary returned on register/login.
type CharacterDTO struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Level int      `json:"level"`
	XP    int      `json:"xp"`
	Stats StatsDTO `json:"stats"`
}

// UserCharacterRecord combines user credentials with their active character.
type UserCharacterRecord struct {
	UserID       string
	PasswordHash string
	Character    CharacterDTO
}

// RotatedSessionResult contains identity IDs produced when rotating a refresh session.
type RotatedSessionResult struct {
	UserID      string
	CharacterID string
}

// Repository defines database operations required by the authentication service.
type Repository interface {
	CreateAccountTx(ctx context.Context, email, passwordHash, characterName string, stats StatsDTO, starterItems []StarterItemSeed, refreshHash string, expiresAt time.Time) (string, string, error)
	FindUserByEmail(ctx context.Context, email string) (*UserCharacterRecord, error)
	CreateSession(ctx context.Context, userID, refreshHash string, expiresAt time.Time) error
	RotateRefreshSessionTx(ctx context.Context, oldTokenHash, newTokenHash string, newExpiresAt time.Time) (*RotatedSessionResult, error)
	RevokeSessionByHash(ctx context.Context, tokenHash string) error
}

type pgxRepository struct {
	pool   *pgxpool.Pool
	logger *slog.Logger
}

// NewRepository constructs a PostgreSQL-backed auth Repository.
func NewRepository(pool *pgxpool.Pool, logger *slog.Logger) Repository {
	return &pgxRepository{pool: pool, logger: logger}
}

func (r *pgxRepository) CreateAccountTx(
	ctx context.Context,
	email, passwordHash, characterName string,
	stats StatsDTO,
	starterItems []StarterItemSeed,
	refreshHash string,
	expiresAt time.Time,
) (string, string, error) {
	statsBytes, err := json.Marshal(stats)
	if err != nil {
		return "", "", fmt.Errorf("marshal starter stats: %w", err)
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return "", "", fmt.Errorf("begin register transaction: %w", err)
	}
	defer r.rollbackTx(ctx, tx, "register")

	var userID string
	err = tx.QueryRow(ctx, `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id::text`, email, passwordHash).Scan(&userID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return "", "", ErrEmailExists
		}
		return "", "", fmt.Errorf("insert user: %w", err)
	}

	var charID string
	err = tx.QueryRow(
		ctx,
		`INSERT INTO characters (user_id, name, level, xp, stats_json) VALUES ($1, $2, 1, 0, $3::jsonb) RETURNING id::text`,
		userID, characterName, string(statsBytes),
	).Scan(&charID)
	if err != nil {
		return "", "", fmt.Errorf("insert character: %w", err)
	}

	for _, item := range starterItems {
		if _, err = tx.Exec(ctx, `INSERT INTO inventory_items (character_id, item_def_id, quantity, metadata_json) VALUES ($1, $2, $3, '{}'::jsonb)`, charID, item.ItemDefID, item.Quantity); err != nil {
			return "", "", fmt.Errorf("seed starter item %s: %w", item.ItemDefID, err)
		}
	}

	if _, err = tx.Exec(ctx, `INSERT INTO settlement_states (character_id, schema_version, grid_data_jsonb, buildings_jsonb) VALUES ($1, 1, '{}'::jsonb, '[]'::jsonb)`, charID); err != nil {
		return "", "", fmt.Errorf("insert settlement_states: %w", err)
	}

	if _, err = tx.Exec(ctx, `INSERT INTO sessions (user_id, refresh_token_hash, expires_at) VALUES ($1, $2, $3)`, userID, refreshHash, expiresAt); err != nil {
		return "", "", fmt.Errorf("insert initial session: %w", err)
	}

	if err = tx.Commit(ctx); err != nil {
		return "", "", fmt.Errorf("commit register transaction: %w", err)
	}
	return userID, charID, nil
}

func (r *pgxRepository) FindUserByEmail(ctx context.Context, email string) (*UserCharacterRecord, error) {
	var rec UserCharacterRecord
	var statsBytes []byte

	err := r.pool.QueryRow(
		ctx,
		`SELECT u.id::text, u.password_hash, c.id::text, c.name, c.level, c.xp, c.stats_json
		 FROM users u JOIN characters c ON c.user_id = u.id WHERE u.email = $1`,
		email,
	).Scan(&rec.UserID, &rec.PasswordHash, &rec.Character.ID, &rec.Character.Name, &rec.Character.Level, &rec.Character.XP, &statsBytes)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidCredentials
		}
		return nil, fmt.Errorf("query user by email: %w", err)
	}

	if unmarshalErr := json.Unmarshal(statsBytes, &rec.Character.Stats); unmarshalErr != nil {
		return nil, fmt.Errorf("unmarshal character stats: %w", unmarshalErr)
	}
	return &rec, nil
}

func (r *pgxRepository) CreateSession(ctx context.Context, userID, refreshHash string, expiresAt time.Time) error {
	if _, err := r.pool.Exec(ctx, `INSERT INTO sessions (user_id, refresh_token_hash, expires_at) VALUES ($1, $2, $3)`, userID, refreshHash, expiresAt); err != nil {
		return fmt.Errorf("insert session: %w", err)
	}
	return nil
}

func (r *pgxRepository) RotateRefreshSessionTx(ctx context.Context, oldTokenHash, newTokenHash string, newExpiresAt time.Time) (*RotatedSessionResult, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin refresh transaction: %w", err)
	}
	defer r.rollbackTx(ctx, tx, "refresh")

	var sessionID, userID, charID string
	var expiresAt time.Time
	var revokedAt *time.Time

	err = tx.QueryRow(
		ctx,
		`SELECT s.id::text, s.user_id::text, s.expires_at, s.revoked_at, c.id::text
		 FROM sessions s JOIN characters c ON c.user_id = s.user_id
		 WHERE s.refresh_token_hash = $1 FOR UPDATE OF s`,
		oldTokenHash,
	).Scan(&sessionID, &userID, &expiresAt, &revokedAt, &charID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidRefreshToken
		}
		return nil, fmt.Errorf("query refresh session: %w", err)
	}

	if revokedAt != nil {
		if _, revErr := tx.Exec(ctx, `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, userID); revErr != nil {
			return nil, fmt.Errorf("revoke all user sessions on reuse: %w", revErr)
		}
		if commitErr := tx.Commit(ctx); commitErr != nil {
			return nil, fmt.Errorf("commit reuse revocation: %w", commitErr)
		}
		return nil, ErrRefreshTokenReused
	}

	if time.Now().UTC().After(expiresAt) {
		if _, expErr := tx.Exec(ctx, `UPDATE sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`, sessionID); expErr != nil {
			return nil, fmt.Errorf("revoke expired session: %w", expErr)
		}
		if commitErr := tx.Commit(ctx); commitErr != nil {
			return nil, fmt.Errorf("commit expired session revocation: %w", commitErr)
		}
		return nil, ErrInvalidRefreshToken
	}

	if _, updErr := tx.Exec(ctx, `UPDATE sessions SET revoked_at = NOW() WHERE id = $1`, sessionID); updErr != nil {
		return nil, fmt.Errorf("revoke rotated session: %w", updErr)
	}
	if _, insErr := tx.Exec(ctx, `INSERT INTO sessions (user_id, refresh_token_hash, expires_at) VALUES ($1, $2, $3)`, userID, newTokenHash, newExpiresAt); insErr != nil {
		return nil, fmt.Errorf("insert rotated session: %w", insErr)
	}
	if commitErr := tx.Commit(ctx); commitErr != nil {
		return nil, fmt.Errorf("commit refresh rotation: %w", commitErr)
	}

	return &RotatedSessionResult{UserID: userID, CharacterID: charID}, nil
}

func (r *pgxRepository) RevokeSessionByHash(ctx context.Context, tokenHash string) error {
	if _, err := r.pool.Exec(ctx, `UPDATE sessions SET revoked_at = NOW() WHERE refresh_token_hash = $1 AND revoked_at IS NULL`, tokenHash); err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	return nil
}

func (r *pgxRepository) rollbackTx(ctx context.Context, tx pgx.Tx, op string) {
	rbCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), rollbackTimeout)
	defer cancel()

	if err := tx.Rollback(rbCtx); err != nil && !errors.Is(err, pgx.ErrTxClosed) && r.logger != nil {
		r.logger.Error("failed to rollback auth transaction", slog.String("operation", op), slog.String("error", err.Error()))
	}
}
