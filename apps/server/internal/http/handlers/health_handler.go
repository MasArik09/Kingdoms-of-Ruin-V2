package handlers

import (
	"log/slog"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"

	"kingdoms-of-ruin/apps/server/internal/database"
)

// HealthResponse defines the JSON contract returned by GET /api/health.
type HealthResponse struct {
	Status           string `json:"status"`
	Database         string `json:"database"`
	SharedDataLoaded bool   `json:"sharedDataLoaded"`
	ItemCount        int    `json:"itemCount"`
	Error            string `json:"error,omitempty"`
}

// HealthHandler reports database and shared-data readiness.
type HealthHandler struct {
	pool             *pgxpool.Pool
	sharedDataLoaded bool
	itemCount        int
	sharedDataErr    string
	logger           *slog.Logger
}

// NewHealthHandler constructs a HealthHandler with injected dependencies.
func NewHealthHandler(
	pool *pgxpool.Pool,
	sharedDataLoaded bool,
	itemCount int,
	sharedDataErr string,
	logger *slog.Logger,
) *HealthHandler {
	return &HealthHandler{
		pool:             pool,
		sharedDataLoaded: sharedDataLoaded,
		itemCount:        itemCount,
		sharedDataErr:    sharedDataErr,
		logger:           logger,
	}
}

// Check handles GET /api/health.
func (h *HealthHandler) Check(c *fiber.Ctx) error {
	dbStatus := "connected"
	var errMessages []string

	if err := database.Ping(c.UserContext(), h.pool); err != nil {
		dbStatus = "disconnected"
		errMessages = append(errMessages, err.Error())
		h.logger.Warn("health check database ping failed", slog.String("error", err.Error()))
	}

	if !h.sharedDataLoaded {
		msg := h.sharedDataErr
		if msg == "" {
			msg = "shared-data failed to load"
		}
		errMessages = append(errMessages, msg)
	}

	if len(errMessages) > 0 {
		return c.Status(fiber.StatusServiceUnavailable).JSON(HealthResponse{
			Status:           "degraded",
			Database:         dbStatus,
			SharedDataLoaded: h.sharedDataLoaded,
			ItemCount:        h.itemCount,
			Error:            strings.Join(errMessages, "; "),
		})
	}

	return c.Status(fiber.StatusOK).JSON(HealthResponse{
		Status:           "ok",
		Database:         dbStatus,
		SharedDataLoaded: true,
		ItemCount:        h.itemCount,
	})
}
