package httpserver

import (
	"errors"
	"log/slog"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/cors"
	"github.com/gofiber/fiber/v2/middleware/recover"
	"github.com/jackc/pgx/v5/pgxpool"

	"kingdoms-of-ruin/apps/server/internal/auth"
	"kingdoms-of-ruin/apps/server/internal/character"
	"kingdoms-of-ruin/apps/server/internal/config"
	"kingdoms-of-ruin/apps/server/internal/dungeon"
	"kingdoms-of-ruin/apps/server/internal/http/handlers"
	"kingdoms-of-ruin/apps/server/internal/http/middleware"
	"kingdoms-of-ruin/apps/server/internal/settlement"
	shareddata "kingdoms-of-ruin/shared-data"
)

type errorEnvelope struct {
	Status string `json:"status"`
	Error  string `json:"error"`
}

// NewRouter creates and configures the Fiber HTTP application.
func NewRouter(
	cfg config.Config,
	pool *pgxpool.Pool,
	gameData shareddata.GameData,
	sharedDataErr error,
	logger *slog.Logger,
) *fiber.App {
	app := fiber.New(fiber.Config{
		AppName:               "Kingdoms of Ruin API",
		DisableStartupMessage: true,
		ErrorHandler: func(c *fiber.Ctx, err error) error {
			code := fiber.StatusInternalServerError
			var fiberErr *fiber.Error
			if errors.As(err, &fiberErr) {
				code = fiberErr.Code
			}
			logger.Error("http request error",
				slog.Int("status", code),
				slog.String("path", c.Path()),
				slog.String("error", err.Error()),
			)
			return c.Status(code).JSON(errorEnvelope{
				Status: "error",
				Error:  err.Error(),
			})
		},
	})

	app.Use(recover.New())
	app.Use(cors.New(cors.Config{
		AllowOrigins:     cfg.ClientOrigin,
		AllowCredentials: true,
		AllowHeaders:     "Origin, Content-Type, Accept, Authorization",
		AllowMethods:     "GET, POST, PUT, PATCH, DELETE, OPTIONS",
	}))

	sharedErrMsg := ""
	sharedLoaded := sharedDataErr == nil
	if sharedDataErr != nil {
		sharedErrMsg = sharedDataErr.Error()
	}

	healthHandler := handlers.NewHealthHandler(
		pool,
		sharedLoaded,
		len(gameData.Items.Items),
		sharedErrMsg,
		logger,
	)

	api := app.Group("/api")
	api.Get("/health", healthHandler.Check)

	registerDomainRoutes(api, cfg, pool, gameData, logger)

	return app
}

func registerDomainRoutes(
	api fiber.Router,
	cfg config.Config,
	pool *pgxpool.Pool,
	gameData shareddata.GameData,
	logger *slog.Logger,
) {
	tokenManager, tokenErr := auth.NewTokenManager(cfg.JWTSecret)
	if tokenErr != nil {
		logger.Error("failed to initialize token manager", slog.String("error", tokenErr.Error()))
		return
	}

	authRepo := auth.NewRepository(pool, logger)
	authService, authErr := auth.NewService(authRepo, tokenManager, gameData, logger)
	if authErr != nil {
		logger.Error("failed to initialize auth service", slog.String("error", authErr.Error()))
		return
	}

	authHandler := handlers.NewAuthHandler(authService, cfg.CookieSecure, logger)
	authGroup := api.Group("/auth")
	authGroup.Post("/register", authHandler.Register)
	authGroup.Post("/login", authHandler.Login)
	authGroup.Post("/refresh", authHandler.Refresh)
	authGroup.Post("/logout", authHandler.Logout)

	requireAuth := middleware.RequireAuth(tokenManager)

	charRepo := character.NewRepository(pool)
	charService := character.NewService(charRepo)
	charHandler := handlers.NewCharacterHandler(charService, logger)
	api.Get("/character", requireAuth, charHandler.GetProfile)

	catalog, catErr := settlement.LoadCatalog()
	if catErr != nil {
		logger.Error("failed to initialize settlement catalog", slog.String("error", catErr.Error()))
		return
	}
	settlementRepo := settlement.NewRepository(pool, logger)
	settlementService, setErr := settlement.NewService(settlementRepo, catalog)
	if setErr != nil {
		logger.Error("failed to initialize settlement service", slog.String("error", setErr.Error()))
		return
	}
	settlementHandler := handlers.NewSettlementHandler(settlementService, logger)

	settlementGroup := api.Group("/settlement", requireAuth)
	settlementGroup.Post("/build", settlementHandler.Build)
	settlementGroup.Post("/upgrade", settlementHandler.Upgrade)
	api.Post("/crafting/craft", requireAuth, settlementHandler.Craft)

	dungeonRepo := dungeon.NewRepository(pool, logger)
	dungeonService, dungErr := dungeon.NewService(dungeonRepo, gameData.Items)
	if dungErr != nil {
		logger.Error("failed to initialize dungeon service", slog.String("error", dungErr.Error()))
		return
	}
	dungeonHandler := handlers.NewDungeonHandler(dungeonService, logger)

	dungeonGroup := api.Group("/dungeon", requireAuth)
	dungeonGroup.Post("/start", dungeonHandler.StartRun)
	dungeonGroup.Post("/complete", dungeonHandler.CompleteRun)
}
