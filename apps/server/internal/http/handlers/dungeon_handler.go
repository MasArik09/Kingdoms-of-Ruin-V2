package handlers

import (
	"errors"
	"log/slog"
	"strings"

	"github.com/gofiber/fiber/v2"

	"kingdoms-of-ruin/apps/server/internal/dungeon"
	"kingdoms-of-ruin/apps/server/internal/http/middleware"
)

type completeRunRequest struct {
	RunID           string         `json:"runId"`
	Outcome         string         `json:"outcome"`
	CollectedLoot   map[string]int `json:"collectedLoot"`
	EnemiesDefeated int            `json:"enemiesDefeated"`
}

// DungeonHandler handles protected /api/dungeon/* endpoints.
type DungeonHandler struct {
	service *dungeon.Service
	logger  *slog.Logger
}

// NewDungeonHandler constructs a DungeonHandler.
func NewDungeonHandler(service *dungeon.Service, logger *slog.Logger) *DungeonHandler {
	return &DungeonHandler{service: service, logger: logger}
}

// StartRun handles POST /api/dungeon/start.
func (h *DungeonHandler) StartRun(c *fiber.Ctx) error {
	_, characterID, ok := middleware.GetAuthContext(c)
	if !ok {
		return writeError(c, fiber.StatusUnauthorized, "unauthorized")
	}

	result, err := h.service.StartRun(c.UserContext(), characterID)
	if err != nil {
		return h.writeDomainError(c, "start_run", err)
	}
	return c.Status(fiber.StatusCreated).JSON(result)
}

// CompleteRun handles POST /api/dungeon/complete.
func (h *DungeonHandler) CompleteRun(c *fiber.Ctx) error {
	_, characterID, ok := middleware.GetAuthContext(c)
	if !ok {
		return writeError(c, fiber.StatusUnauthorized, "unauthorized")
	}

	var req completeRunRequest
	if err := c.BodyParser(&req); err != nil {
		return writeError(c, fiber.StatusBadRequest, "invalid request body")
	}

	clonedLoot := make(map[string]int, len(req.CollectedLoot))
	for k, v := range req.CollectedLoot {
		clonedLoot[strings.Clone(k)] = v
	}

	result, err := h.service.CompleteRun(c.UserContext(), characterID, dungeon.CompleteInput{
		RunID:           strings.Clone(req.RunID),
		Outcome:         strings.Clone(req.Outcome),
		CollectedLoot:   clonedLoot,
		EnemiesDefeated: req.EnemiesDefeated,
	})
	if err != nil {
		return h.writeDomainError(c, "complete_run", err)
	}
	return c.Status(fiber.StatusOK).JSON(result)
}

func (h *DungeonHandler) writeDomainError(c *fiber.Ctx, op string, err error) error {
	switch {
	case errors.Is(err, dungeon.ErrInvalidRunID),
		errors.Is(err, dungeon.ErrInvalidOutcome),
		errors.Is(err, dungeon.ErrInvalidLoot),
		errors.Is(err, dungeon.ErrUnknownItem):
		return writeError(c, fiber.StatusBadRequest, err.Error())
	case errors.Is(err, dungeon.ErrRiftGateRequired):
		return writeError(c, fiber.StatusForbidden, err.Error())
	case errors.Is(err, dungeon.ErrCharacterNotFound),
		errors.Is(err, dungeon.ErrRunNotFound):
		return writeError(c, fiber.StatusNotFound, err.Error())
	case errors.Is(err, dungeon.ErrRunAlreadyFinalized):
		return writeError(c, fiber.StatusConflict, err.Error())
	default:
		if h.logger != nil {
			h.logger.Error("dungeon operation failed", slog.String("operation", op), slog.String("error", err.Error()))
		}
		return writeError(c, fiber.StatusInternalServerError, "dungeon operation failed")
	}
}
