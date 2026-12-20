package auth

import (
	"errors"
	"testing"
)

func TestValidateNickname(t *testing.T) {
	validCases := []struct {
		raw  string
		want string
	}{
		{raw: "Alex", want: "Alex"},
		{raw: "  Mia   O'Connor  ", want: "Mia O'Connor"},
		{raw: "Jean-Luc 7", want: "Jean-Luc 7"},
		{raw: "Zoë-May", want: "Zoë-May"},
		{raw: "123456789012345678901234", want: "123456789012345678901234"},
	}

	for _, tc := range validCases {
		got, err := ValidateNickname(tc.raw)
		if err != nil {
			t.Fatalf("ValidateNickname(%q) returned unexpected error: %v", tc.raw, err)
		}
		if got != tc.want {
			t.Fatalf("ValidateNickname(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}

	invalidCases := []string{
		"",
		"   ",
		"1234567890123456789012345",
		"https://example.com",
		"http://evil.net",
		"www.puzzle.org",
		"visit foo.com",
		"<script>alert(1)</script>",
		"Alex<B>",
		"Bad\nName",
		"Tab\tName",
		"Null\x00Byte",
		"Name@home",
		"Player!One",
	}

	for _, raw := range invalidCases {
		if got, err := ValidateNickname(raw); !errors.Is(err, ErrInvalidNickname) {
			t.Fatalf("ValidateNickname(%q) = (%q, %v), want ErrInvalidNickname", raw, got, err)
		}
	}
}
