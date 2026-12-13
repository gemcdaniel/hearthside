package packs

import "testing"

func TestEmbeddedPacksValidAndFamilySafe(t *testing.T) {
	themes := ListThemes()
	if len(themes) < 10 {
		t.Fatalf("expected at least 10 themes, got %d", len(themes))
	}

	for _, info := range themes {
		pack, ok := ThemeByID(info.ID)
		if !ok {
			t.Fatalf("ThemeByID(%q) returned false", info.ID)
		}
		if len(pack.Words) < 35 {
			t.Fatalf("pack %q has only %d words; expected >= 35", info.ID, len(pack.Words))
		}
		seen := make(map[string]struct{}, len(pack.Words))
		for _, w := range pack.Words {
			if len(w) < 3 || len(w) > 10 {
				t.Fatalf("pack %q word %q length %d outside [3, 10]", info.ID, w, len(w))
			}
			for i := 0; i < len(w); i++ {
				if w[i] < 'A' || w[i] > 'Z' {
					t.Fatalf("pack %q word %q has non-ASCII-uppercase char", info.ID, w)
				}
			}
			if _, dup := seen[w]; dup {
				t.Fatalf("pack %q has duplicate word %q", info.ID, w)
			}
			seen[w] = struct{}{}
		}
	}

	if _, ok := ThemeByID("ANIMALS"); !ok {
		t.Fatal("expected ThemeByID to be case-insensitive")
	}
	if _, ok := ThemeByID("nonexistent-theme"); ok {
		t.Fatal("expected unknown theme to return false")
	}
}
