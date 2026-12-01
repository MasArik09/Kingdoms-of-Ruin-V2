package auth

import (
	"errors"
	"strings"
	"testing"
)

func TestHashAndVerifyPassword(t *testing.T) {
	password := "SanctuaryRift#2026"

	hashOne, err := HashPassword(password)
	if err != nil {
		t.Fatalf("HashPassword returned error: %v", err)
	}
	hashTwo, err := HashPassword(password)
	if err != nil {
		t.Fatalf("HashPassword second call returned error: %v", err)
	}

	if hashOne == hashTwo {
		t.Fatal("expected distinct salts to produce distinct PHC hashes")
	}
	if !strings.HasPrefix(hashOne, "$argon2id$v=19$m=65536,t=3,p=2$") {
		t.Fatalf("unexpected PHC header: %q", hashOne)
	}

	ok, err := VerifyPassword(password, hashOne)
	if err != nil || !ok {
		t.Fatalf("expected matching password to verify true, got ok=%v err=%v", ok, err)
	}

	ok, err = VerifyPassword("wrong-password", hashOne)
	if err != nil || ok {
		t.Fatalf("expected wrong password to verify false without error, got ok=%v err=%v", ok, err)
	}
}

func TestVerifyPasswordMalformedHash(t *testing.T) {
	cases := []string{
		"",
		"not-a-phc-hash",
		"$bcrypt$v=19$m=65536,t=3,p=2$aaaa$bbbb",
		"$argon2id$v=18$m=65536,t=3,p=2$aaaa$bbbb",
		"$argon2id$v=19$m=0,t=3,p=2$aaaa$bbbb",
	}

	for _, tc := range cases {
		ok, err := VerifyPassword("secret123", tc)
		if ok || !errors.Is(err, ErrInvalidPasswordHash) {
			t.Fatalf("case %q: expected ErrInvalidPasswordHash, got ok=%v err=%v", tc, ok, err)
		}
	}
}

func TestDummyVerify(t *testing.T) {
	if err := DummyVerify("anything-at-all"); err != nil {
		t.Fatalf("DummyVerify returned unexpected error: %v", err)
	}
}
