package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"kingdoms-of-ruin/apps/server/internal/config"
	"kingdoms-of-ruin/apps/server/internal/database"
	httpserver "kingdoms-of-ruin/apps/server/internal/http"
	shareddata "kingdoms-of-ruin/shared-data"
)

const shutdownTimeout = 10 * time.Second

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelInfo,
	}))

	if err := run(logger); err != nil {
		logger.Error("server exited with error", slog.String("error", err.Error()))
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	gameData, sharedDataErr := shareddata.LoadAll()
	if sharedDataErr != nil {
		logger.Error("failed to load embedded shared-data", slog.String("error", sharedDataErr.Error()))
	} else {
		logger.Info("embedded shared-data loaded",
			slog.Int("itemCount", len(gameData.Items.Items)),
			slog.Int("buildingCount", len(gameData.Buildings.Buildings)),
			slog.Int("enemyCount", len(gameData.Enemies.Enemies)),
		)
	}

	pool, err := database.NewPool(context.Background(), cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	if pingErr := database.Ping(context.Background(), pool); pingErr != nil {
		return pingErr
	}
	logger.Info("postgresql connection verified")

	if migErr := database.RunMigrations(context.Background(), pool, logger); migErr != nil {
		return migErr
	}

	app := httpserver.NewRouter(cfg, pool, gameData, sharedDataErr, logger)

	listenAddr := ":" + cfg.AppPort
	serverErrCh := make(chan error, 1)
	go func() {
		logger.Info("http server listening",
			slog.String("addr", listenAddr),
			slog.String("clientOrigin", cfg.ClientOrigin),
		)
		if listenErr := app.Listen(listenAddr); listenErr != nil && !errors.Is(listenErr, http.ErrServerClosed) {
			serverErrCh <- listenErr
		}
		close(serverErrCh)
	}()

	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	select {
	case <-sigCtx.Done():
		logger.Info("shutdown signal received")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()

		if shutdownErr := app.ShutdownWithContext(shutdownCtx); shutdownErr != nil {
			return shutdownErr
		}
		logger.Info("http server stopped cleanly")
		return nil
	case listenErr := <-serverErrCh:
		if listenErr != nil {
			return listenErr
		}
		return nil
	}
}
