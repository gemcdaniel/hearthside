package cards

import "testing"

func TestBanterBankCompletenessAndExpressions(t *testing.T) {
	events := AllBanterEvents()
	if len(events) != 8 {
		t.Fatalf("AllBanterEvents len = %d, want 8", len(events))
	}
	for _, ev := range events {
		expr := ExpressionForEvent(ev)
		if expr == "" {
			t.Errorf("ExpressionForEvent(%q) returned empty string", ev)
		}
	}
	if ExpressionForEvent("nonexistent") != ExprIdle {
		t.Error("unknown event should map to ExprIdle")
	}

	for _, ch := range Characters() {
		evMap, ok := banterBank[ch.ID]
		if !ok {
			t.Fatalf("missing banterBank entry for %s", ch.ID)
		}
		for _, ev := range events {
			lines := evMap[ev]
			if len(lines) < 2 {
				t.Fatalf("character %s event %s has only %d lines", ch.ID, ev, len(lines))
			}
			seen := make(map[string]bool, len(lines))
			for _, line := range lines {
				if line == "" {
					t.Errorf("empty banter line for %s/%s", ch.ID, ev)
				}
				if seen[line] {
					t.Errorf("duplicate banter line for %s/%s: %q", ch.ID, ev, line)
				}
				seen[line] = true
			}
		}
	}
}

func TestBanterCooldownGlobalCapAndAntiRepeat(t *testing.T) {
	eng := NewBanterEngine(12345, 2)

	first, ok := eng.Trigger(1, 0, CharZorp, EventBigPlay)
	if !ok || first.Line == "" || first.Expression != ExprHappy {
		t.Fatalf("expected first trigger to succeed, got (%+v, %v)", first, ok)
	}

	// Same turn beat: blocked globally even for a different seat.
	if _, ok := eng.Trigger(1, 1, CharPip, EventGameStart); ok {
		t.Fatal("expected global 1-speaker-per-beat cap to suppress second speaker")
	}

	// Beat 2: same seat 0 is still on cooldown (2 - 1 = 1 < 2).
	if _, ok := eng.Trigger(2, 0, CharZorp, EventBigPlay); ok {
		t.Fatal("expected per-seat cooldown to suppress seat 0 at beat 2")
	}

	// Beat 2: different seat 1 is allowed.
	other, ok := eng.Trigger(2, 1, CharPip, EventGotBlocked)
	if !ok || other.Expression != ExprShocked {
		t.Fatalf("expected seat 1 trigger to succeed at beat 2, got (%+v, %v)", other, ok)
	}

	// Beat 3: seat 0 cooldown elapsed (3 - 1 = 2 >= 2), must not repeat previous line.
	second, ok := eng.Trigger(3, 0, CharZorp, EventBigPlay)
	if !ok {
		t.Fatal("expected seat 0 trigger to succeed at beat 3")
	}
	if second.Line == first.Line {
		t.Fatalf("anti-repeat failed: emitted identical line %q twice in a row", second.Line)
	}

	// Unknown character returns false.
	if _, ok := eng.Trigger(10, 0, "ghost", EventGameStart); ok {
		t.Fatal("expected unknown character to return false")
	}

	// Determinism check.
	a := NewBanterEngine(999, 0)
	b := NewBanterEngine(999, 0)
	ba, oka := a.Trigger(1, 0, CharNanaRuth, EventWinRound)
	bb, okb := b.Trigger(1, 0, CharNanaRuth, EventWinRound)
	if !oka || !okb || ba != bb {
		t.Fatalf("BanterEngine not deterministic: (%+v,%v) vs (%+v,%v)", ba, oka, bb, okb)
	}
}

func TestBanterCatalogUniqueLineIDsAndAdultGate(t *testing.T) {
	entries := AllBanterEntries()
	if len(entries) == 0 {
		t.Fatal("AllBanterEntries returned empty slice")
	}
	seenIDs := make(map[string]bool, len(entries))
	adultCount := 0
	for _, entry := range entries {
		if entry.LineID == "" {
			t.Fatalf("empty LineID in entry: %+v", entry)
		}
		if seenIDs[entry.LineID] {
			t.Fatalf("duplicate LineID %q", entry.LineID)
		}
		seenIDs[entry.LineID] = true
		if entry.DurationMs < 1400 || entry.DurationMs > 4200 {
			t.Fatalf("DurationMs out of [1400,4200] for %s: %d", entry.LineID, entry.DurationMs)
		}
		if entry.Tier == TierAdult {
			adultCount++
		}
	}
	if adultCount == 0 {
		t.Fatal("expected adult banter entries across characters")
	}

	// Family-only engine MUST NEVER emit an adult-tier line.
	family := NewBanterEngine(42, 1)
	if family.AllowAdult() {
		t.Fatal("default BanterEngine must have AllowAdult() == false")
	}
	for beat := 1; beat <= 200; beat++ {
		if b, ok := family.Trigger(beat, 0, CharNanaRuth, EventBigPlay); ok && b.Tier != TierFamily {
			t.Fatalf("family engine emitted non-family tier: %+v", b)
		}
	}

	// Adult-enabled engine MUST be able to emit adult-tier lines.
	adult := NewBanterEngine(42, 1)
	adult.SetAllowAdult(true)
	if !adult.AllowAdult() {
		t.Fatal("expected AllowAdult() == true")
	}
	sawAdult := false
	for beat := 1; beat <= 200; beat++ {
		if b, ok := adult.Trigger(beat, 0, CharNanaRuth, EventBigPlay); ok && b.Tier == TierAdult {
			sawAdult = true
			break
		}
	}
	if !sawAdult {
		t.Fatal("expected adult-enabled BanterEngine to emit at least one TierAdult line")
	}
}
