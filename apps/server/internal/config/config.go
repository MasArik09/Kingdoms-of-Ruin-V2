package config

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
)

const (
	defaultAppPort      = "8080"
	defaultDatabaseURL  = "postgres://kor_user:kor_password@localhost:5432/kingdoms_of_ruin?sslmode=disable"
	defaultClientOrigin = "http://localhost:5173"
	defaultCookieSecure = false
	minJWTSecretLength  = 32
)

// Config holds runtime settings for the HTTP server, PostgreSQL connection, and authentication.
type Config struct {
	AppPort      string
	DatabaseURL  string
	ClientOrigin string
	JWTSecret    string
	CookieSecure bool
}

// Load reads an optional .env file from the working directory, applies defaults,
// and validates required configuration fields.
func Load() (Config, error) {
	if err := loadDotEnv(".env"); err != nil {
		return Config{}, fmt.Errorf("load .env: %w", err)
	}

	cookieSecure, err := getEnvBool("COOKIE_SECURE", defaultCookieSecure)
	if err != nil {
		return Config{}, err
	}

	cfg := Config{
		AppPort:      getEnvOrDefault("APP_PORT", defaultAppPort),
		DatabaseURL:  getEnvOrDefault("DATABASE_URL", defaultDatabaseURL),
		ClientOrigin: getEnvOrDefault("CLIENT_ORIGIN", defaultClientOrigin),
		JWTSecret:    getEnvOrDefault("JWT_SECRET", ""),
		CookieSecure: cookieSecure,
	}

	port, err := strconv.Atoi(cfg.AppPort)
	if err != nil || port < 1 || port > 65535 {
		return Config{}, fmt.Errorf("invalid APP_PORT %q: must be 1..65535", cfg.AppPort)
	}
	if cfg.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL must not be empty")
	}
	if cfg.ClientOrigin == "" {
		return Config{}, errors.New("CLIENT_ORIGIN must not be empty")
	}
	if len(cfg.JWTSecret) < minJWTSecretLength {
		return Config{}, fmt.Errorf("JWT_SECRET must be set and at least %d characters long", minJWTSecretLength)
	}

	return cfg, nil
}

func getEnvOrDefault(key, fallback string) string {
	if val, ok := os.LookupEnv(key); ok {
		trimmed := strings.TrimSpace(val)
		if trimmed != "" {
			return trimmed
		}
	}
	return fallback
}

func getEnvBool(key string, fallback bool) (bool, error) {
	val, ok := os.LookupEnv(key)
	if !ok {
		return fallback, nil
	}
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return fallback, nil
	}
	parsed, err := strconv.ParseBool(trimmed)
	if err != nil {
		return false, fmt.Errorf("invalid %s %q: must be boolean", key, trimmed)
	}
	return parsed, nil
}

func loadDotEnv(path string) (retErr error) {
	file, err := os.Open(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	defer func() {
		if closeErr := file.Close(); closeErr != nil && retErr == nil {
			retErr = closeErr
		}
	}()

	scanner := bufio.NewScanner(file)
	lineNum := 0
	for scanner.Scan() {
		lineNum++
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, rawVal, found := strings.Cut(line, "=")
		if !found {
			return fmt.Errorf("malformed line %d in %s", lineNum, path)
		}
		key = strings.TrimSpace(key)
		if key == "" {
			return fmt.Errorf("empty key at line %d in %s", lineNum, path)
		}
		if _, exists := os.LookupEnv(key); exists {
			continue
		}
		val := strings.TrimSpace(rawVal)
		val = strings.Trim(val, `"'`)
		if err := os.Setenv(key, val); err != nil {
			return fmt.Errorf("set env %s: %w", key, err)
		}
	}

	if err := scanner.Err(); err != nil {
		return fmt.Errorf("scan %s: %w", path, err)
	}
	return nil
}
