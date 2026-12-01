package handlers

import (
	"errors"
	"log/slog"
	"strings"

	"github.com/gofiber/fiber/v2"

	"kingdoms-of-ruin/apps/server/internal/http/middleware"
	"kingdoms-of-ruin/apps/server/internal/settlement"
)

type buildRequest struct {
	PlotID     string `json:"plotId"`
	BuildingID string `json:"buildingId"`
}

type upgradeRequest struct {
	PlotID string `json:"plotId"`
}

type craftRequest struct {
	ItemID string `json:"itemId"`
}

// SettlementHandler handles protected /api/settlement/* and /api/crafting/* endpoints.
type SettlementHandler struct {
	service *settlement.Service
	logger  *slog.Logger
}

// NewSettlementHandler constructs a SettlementHandler.
func NewSettlementHandler(service *settlement.Service, logger *slog.Logger) *SettlementHandler {
	return &SettlementHandler{service: service, logger: logger}
}

// Build handles POST /api/settlement/build.
func (h *SettlementHandler) Build(c *fiber.Ctx) error {
	_, characterID, ok := middleware.GetAuthContext(c)
	if !ok {
		return writeError(c, fiber.StatusUnauthorized, "unauthorized")
	}

	var req buildRequest
	if err := c.BodyParser(&req); err != nil {
		return writeError(c, fiber.StatusBadRequest, "invalid request body")
	}

	result, err := h.service.Build(
		c.UserContext(),
		characterID,
		strings.Clone(req.PlotID),
		strings.Clone(req.BuildingID),
	)
	if err != nil {
		return h.writeDomainError(c, "build", err)
	}
	return c.Status(fiber.StatusOK).JSON(result)
}

// Upgrade handles POST /api/settlement/upgrade.
func (h *SettlementHandler) Upgrade(c *fiber.Ctx) error {
	_, characterID, ok := middleware.GetAuthContext(c)
	if !ok {
		return writeError(c, fiber.StatusUnauthorized, "unauthorized")
	}

	var req upgradeRequest
	if err := c.BodyParser(&req); err != nil {
		return writeError(c, fiber.StatusBadRequest, "invalid request body")
	}

	result, err := h.service.Upgrade(c.UserContext(), characterID, strings.Clone(req.PlotID))
	if err != nil {
		return h.writeDomainError(c, "upgrade", err)
	}
	return c.Status(fiber.StatusOK).JSON(result)
}

// Craft handles POST /api/crafting/craft.
func (h *SettlementHandler) Craft(c *fiber.Ctx) error {
	_, characterID, ok := middleware.GetAuthContext(c)
	if !ok {
		return writeError(c, fiber.StatusUnauthorized, "unauthorized")
	}

	var req craftRequest
	if err := c.BodyParser(&req); err != nil {
		return writeError(c, fiber.StatusBadRequest, "invalid request body")
	}

	result, err := h.service.Craft(c.UserContext(), characterID, strings.Clone(req.ItemID))
	if err != nil {
		return h.writeDomainError(c, "craft", err)
	}
	return c.Status(fiber.StatusOK).JSON(result)
}

func (h *SettlementHandler) writeDomainError(c *fiber.Ctx, op string, err error) error {
	switch {
	case errors.Is(err, settlement.ErrInvalidPlot),
		errors.Is(err, settlement.ErrUnknownBuilding),
		errors.Is(err, settlement.ErrPlotEmpty),
		errors.Is(err, settlement.ErrMaxLevelReached),
		errors.Is(err, settlement.ErrInsufficientResources),
		errors.Is(err, settlement.ErrRecipeNotFound):
		return writeError(c, fiber.StatusBadRequest, err.Error())
	case errors.Is(err, settlement.ErrStationRequired):
		return writeError(c, fiber.StatusForbidden, err.Error())
	case errors.Is(err, settlement.ErrPlotOccupied):
		return writeError(c, fiber.StatusConflict, err.Error())
	case errors.Is(err, settlement.ErrCharacterNotFound):
		return writeError(c, fiber.StatusNotFound, err.Error())
	default:
		if h.logger != nil {
			h.logger.Error("settlement operation failed", slog.String("operation", op), slog.String("error", err.Error()))
		}
		return writeError(c, fiber.StatusInternalServerError, "settlement operation failed")
	}
}
