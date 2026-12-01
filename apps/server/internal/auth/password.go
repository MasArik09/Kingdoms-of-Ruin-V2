package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

const (
	argonTime    uint32 = 3
	argonMemory  uint32 = 64 * 1024
	argonThreads uint8  = 2
	argonKeyLen  uint32 = 32
	argonSaltLen        = 16
)

var (
	// ErrInvalidPasswordHash indicates the stored password hash is malformed or unsupported.
	ErrInvalidPasswordHash = errors.New("invalid password hash format")

	dummyArgon2idHash = formatPHCHash(
		argonMemory,
		argonTime,
		argonThreads,
		[]byte("0123456789abcdef"),
		argon2.IDKey([]byte("kor-dummy-timing-guard"), []byte("0123456789abcdef"), argonTime, argonMemory, argonThreads, argonKeyLen),
	)
)

// HashPassword hashes a plaintext password with Argon2id and serializes it in PHC format.
func HashPassword(password string) (string, error) {
	if password == "" {
		return "", errors.New("password must not be empty")
	}

	salt := make([]byte, argonSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("generate password salt: %w", err)
	}

	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return formatPHCHash(argonMemory, argonTime, argonThreads, salt, key), nil
}

// VerifyPassword compares a plaintext password against a PHC-formatted Argon2id hash in constant time.
func VerifyPassword(password, encodedHash string) (bool, error) {
	parts := strings.Split(encodedHash, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return false, ErrInvalidPasswordHash
	}

	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return false, ErrInvalidPasswordHash
	}

	var memory uint32
	var timeCost uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &timeCost, &threads); err != nil {
		return false, ErrInvalidPasswordHash
	}
	if memory == 0 || timeCost == 0 || threads == 0 {
		return false, ErrInvalidPasswordHash
	}

	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) == 0 {
		return false, ErrInvalidPasswordHash
	}

	expectedKey, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(expectedKey) == 0 {
		return false, ErrInvalidPasswordHash
	}

	computedKey := argon2.IDKey([]byte(password), salt, timeCost, memory, threads, uint32(len(expectedKey)))
	return subtle.ConstantTimeCompare(computedKey, expectedKey) == 1, nil
}

// DummyVerify runs an Argon2id verification pass when a user email is absent to mitigate timing enumeration.
func DummyVerify(password string) error {
	_, err := VerifyPassword(password, dummyArgon2idHash)
	return err
}

func formatPHCHash(memory, timeCost uint32, threads uint8, salt, key []byte) string {
	b64Salt := base64.RawStdEncoding.EncodeToString(salt)
	b64Key := base64.RawStdEncoding.EncodeToString(key)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, memory, timeCost, threads, b64Salt, b64Key)
}
