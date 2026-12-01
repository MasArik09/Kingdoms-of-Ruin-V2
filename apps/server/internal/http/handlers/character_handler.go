package handlers

import (
	"errors"
	"log/slog"

	"github.com/gofiber/fiber/v2"

	"kingdoms-of-ruin/apps/server/internal/character"
	"kingdoms-of-ruin/apps/server/internal/http/middleware"
)

// CharacterHandler handles protected /api/character endpoints.
type CharacterHandler struct {
	service *character.Service
	logger  *slog.Logger
}

// NewCharacterHandler constructs a CharacterHandler.
func NewCharacterHandler(service *character.Service, logger *slog.Logger) *CharacterHandler {
	return &CharacterHandler{
		service: service,
		logger:  logger,
	}
}

// GetProfile handles GET /api/character using the JWT-verified character_id.
func (h *CharacterHandler) GetProfile(c *fiber.Ctx) error {
	_, characterID, ok := middleware.GetAuthContext(c)
	if !ok {
		return writeError(c, fiber.StatusUnauthorized, "unauthorized")
	}

	profile, err := h.service.GetProfile(c.UserContext(), characterID)
	if err != nil {
		if errors.Is(err, character.ErrCharacterNotFound) {
			return writeError(c, fiber.StatusNotFound, "character not found")
		}
		if h.logger != nil {
			h.logger.Error("get character profile failed", slog.String("error", err.Error()))
		}
		return writeError(c, fiber.StatusInternalServerError, "failed to load character profile")
	}

	return c.Status(fiber.StatusOK).JSON(profile)
}
