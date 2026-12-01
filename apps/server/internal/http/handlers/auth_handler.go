package handlers

import (
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

	"kingdoms-of-ruin/apps/server/internal/auth"
)

type registerRequest struct {
	Email         string `json:"email"`
	Password      string `json:"password"`
	CharacterName string `json:"characterName"`
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type authSuccessResponse struct {
	AccessToken string            `json:"accessToken"`
	Character   auth.CharacterDTO `json:"character"`
}

type refreshResponse struct {
	AccessToken string `json:"accessToken"`
}

type apiErrorResponse struct {
	Status string `json:"status"`
	Error  string `json:"error"`
}

// AuthHandler handles /api/auth/* endpoints.
type AuthHandler struct {
	service      *auth.Service
	cookieSecure bool
	logger       *slog.Logger
}

// NewAuthHandler constructs an AuthHandler.
func NewAuthHandler(service *auth.Service, cookieSecure bool, logger *slog.Logger) *AuthHandler {
	return &AuthHandler{
		service:      service,
		cookieSecure: cookieSecure,
		logger:       logger,
	}
}

// Register handles POST /api/auth/register.
func (h *AuthHandler) Register(c *fiber.Ctx) error {
	var req registerRequest
	if err := c.BodyParser(&req); err != nil {
		return writeError(c, fiber.StatusBadRequest, "invalid request body")
	}

	result, err := h.service.Register(c.UserContext(), auth.RegisterInput{
		Email:         strings.Clone(req.Email),
		Password:      strings.Clone(req.Password),
		CharacterName: strings.Clone(req.CharacterName),
	})
	if err != nil {
		switch {
		case errors.Is(err, auth.ErrInvalidInput):
			return writeError(c, fiber.StatusBadRequest, err.Error())
		case errors.Is(err, auth.ErrEmailExists):
			return writeError(c, fiber.StatusConflict, "email is already registered")
		default:
			if h.logger != nil {
				h.logger.Error("register failed", slog.String("error", err.Error()))
			}
			return writeError(c, fiber.StatusInternalServerError, "failed to register account")
		}
	}

	h.setRefreshCookie(c, result.RefreshToken)
	return c.Status(fiber.StatusCreated).JSON(authSuccessResponse{
		AccessToken: result.AccessToken,
		Character:   result.Character,
	})
}

// Login handles POST /api/auth/login.
func (h *AuthHandler) Login(c *fiber.Ctx) error {
	var req loginRequest
	if err := c.BodyParser(&req); err != nil {
		return writeError(c, fiber.StatusBadRequest, "invalid request body")
	}

	result, err := h.service.Login(c.UserContext(), auth.LoginInput{
		Email:    strings.Clone(req.Email),
		Password: strings.Clone(req.Password),
	})
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return writeError(c, fiber.StatusUnauthorized, "invalid email or password")
		}
		if h.logger != nil {
			h.logger.Error("login failed", slog.String("error", err.Error()))
		}
		return writeError(c, fiber.StatusInternalServerError, "failed to authenticate")
	}

	h.setRefreshCookie(c, result.RefreshToken)
	return c.Status(fiber.StatusOK).JSON(authSuccessResponse{
		AccessToken: result.AccessToken,
		Character:   result.Character,
	})
}

// Refresh handles POST /api/auth/refresh.
func (h *AuthHandler) Refresh(c *fiber.Ctx) error {
	rawCookie := strings.Clone(c.Cookies(auth.RefreshCookieName))
	if rawCookie == "" {
		h.clearRefreshCookie(c)
		return writeError(c, fiber.StatusUnauthorized, "missing refresh token")
	}

	accessToken, nextRefresh, err := h.service.Refresh(c.UserContext(), rawCookie)
	if err != nil {
		h.clearRefreshCookie(c)
		if errors.Is(err, auth.ErrInvalidRefreshToken) {
			return writeError(c, fiber.StatusUnauthorized, "invalid or expired refresh token")
		}
		if h.logger != nil {
			h.logger.Error("refresh failed", slog.String("error", err.Error()))
		}
		return writeError(c, fiber.StatusInternalServerError, "failed to refresh session")
	}

	h.setRefreshCookie(c, nextRefresh)
	return c.Status(fiber.StatusOK).JSON(refreshResponse{
		AccessToken: accessToken,
	})
}

// Logout handles POST /api/auth/logout.
func (h *AuthHandler) Logout(c *fiber.Ctx) error {
	rawCookie := strings.Clone(c.Cookies(auth.RefreshCookieName))
	if rawCookie != "" {
		if err := h.service.Logout(c.UserContext(), rawCookie); err != nil && h.logger != nil {
			h.logger.Warn("logout session revocation failed", slog.String("error", err.Error()))
		}
	}

	h.clearRefreshCookie(c)
	return c.SendStatus(fiber.StatusNoContent)
}

func (h *AuthHandler) setRefreshCookie(c *fiber.Ctx, rawToken string) {
	c.Cookie(&fiber.Cookie{
		Name:     auth.RefreshCookieName,
		Value:    rawToken,
		Path:     auth.RefreshCookiePath,
		MaxAge:   int(auth.RefreshTokenTTL.Seconds()),
		Expires:  time.Now().UTC().Add(auth.RefreshTokenTTL),
		HTTPOnly: true,
		Secure:   h.cookieSecure,
		SameSite: fiber.CookieSameSiteLaxMode,
	})
}

func (h *AuthHandler) clearRefreshCookie(c *fiber.Ctx) {
	c.Cookie(&fiber.Cookie{
		Name:     auth.RefreshCookieName,
		Value:    "",
		Path:     auth.RefreshCookiePath,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0).UTC(),
		HTTPOnly: true,
		Secure:   h.cookieSecure,
		SameSite: fiber.CookieSameSiteLaxMode,
	})
}

func writeError(c *fiber.Ctx, status int, message string) error {
	return c.Status(status).JSON(apiErrorResponse{
		Status: "error",
		Error:  message,
	})
}
