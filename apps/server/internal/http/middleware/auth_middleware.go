package middleware

import (
	"strings"

	"github.com/gofiber/fiber/v2"

	"kingdoms-of-ruin/apps/server/internal/auth"
)

const (
	localUserIDKey      = "auth_user_id"
	localCharacterIDKey = "auth_character_id"
)

type errorResponse struct {
	Status string `json:"status"`
	Error  string `json:"error"`
}

// RequireAuth validates the Bearer JWT access token and injects verified user_id and character_id into c.Locals.
func RequireAuth(tokens *auth.TokenManager) fiber.Handler {
	return func(c *fiber.Ctx) error {
		if tokens == nil {
			return c.Status(fiber.StatusServiceUnavailable).JSON(errorResponse{
				Status: "error",
				Error:  "authentication service unavailable",
			})
		}

		authHeader := strings.Clone(strings.TrimSpace(c.Get("Authorization")))
		parts := strings.SplitN(authHeader, " ", 2)
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
			return c.Status(fiber.StatusUnauthorized).JSON(errorResponse{
				Status: "error",
				Error:  "missing or malformed authorization header",
			})
		}

		rawToken := strings.TrimSpace(parts[1])
		claims, err := tokens.ValidateAccessToken(rawToken)
		if err != nil {
			return c.Status(fiber.StatusUnauthorized).JSON(errorResponse{
				Status: "error",
				Error:  "invalid or expired access token",
			})
		}

		c.Locals(localUserIDKey, strings.Clone(claims.Subject))
		c.Locals(localCharacterIDKey, strings.Clone(claims.CharacterID))
		return c.Next()
	}
}

// GetAuthContext returns the authenticated userID and characterID stored by RequireAuth.
func GetAuthContext(c *fiber.Ctx) (userID string, characterID string, ok bool) {
	uid, uidOk := c.Locals(localUserIDKey).(string)
	cid, cidOk := c.Locals(localCharacterIDKey).(string)
	if !uidOk || !cidOk || uid == "" || cid == "" {
		return "", "", false
	}
	return uid, cid, true
}
