package confidence

import (
	"slices"
	"testing"
)

func TestCompute(t *testing.T) {
	tests := []struct {
		name           string
		tokens, window int64
		recent         []Outcome
		want           Score
	}{
		{name: "empty context and history", window: 100, want: Score{Value: 88, Context: 100, Track: 70}},
		{name: "full context", tokens: 100, window: 100, want: Score{Value: 28, Track: 70, Fill: 1}},
		{name: "zero window", tokens: 100, want: Score{Value: 88, Context: 100, Track: 70}},
		{name: "overfull context", tokens: 200, window: 100, want: Score{Value: 28, Track: 70, Fill: 1}},
		{name: "negative tokens", tokens: -1, window: 100, want: Score{Value: 88, Context: 100, Track: 70}},
		{
			name: "mixed outcomes", tokens: 25, window: 100,
			recent: []Outcome{Completed, Failed, Stopped, Steered},
			want:   Score{Value: 65, Context: 75, Track: 49, Fill: 0.25},
		},
		{
			name:   "track floor",
			recent: []Outcome{Failed, Failed, Failed, Failed, Failed},
			want:   Score{Value: 60, Context: 100},
		},
		{
			name:   "track ceiling",
			recent: []Outcome{Completed, Completed, Completed, Completed, Completed, Completed},
			want:   Score{Value: 100, Context: 100, Track: 100},
		},
		{
			name:   "clamp before next outcome",
			recent: []Outcome{Failed, Failed, Failed, Failed, Failed, Completed},
			want:   Score{Value: 62, Context: 100, Track: 6},
		},
		{
			name:   "only last ten outcomes",
			recent: []Outcome{Failed, Steered, Steered, Steered, Steered, Steered, Steered, Steered, Steered, Steered, Steered},
			want:   Score{Value: 72, Context: 100, Track: 30},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := Compute(tt.tokens, tt.window, tt.recent); got != tt.want {
				t.Errorf("Compute() = %+v, want %+v", got, tt.want)
			}
		})
	}
}

func TestUnlocked(t *testing.T) {
	tiers := []Tier{
		{Model: "balanced", MinScore: 60},
		{Model: "premium", MinScore: 80},
		{Model: "basic", MinScore: 0},
	}
	want := []Tier{tiers[0], tiers[2]}
	if got := Unlocked(tiers, Score{Value: 60}); !slices.Equal(got, want) {
		t.Errorf("Unlocked() = %+v, want %+v", got, want)
	}
}

func TestAllowed(t *testing.T) {
	tiers := []Tier{
		{Model: "balanced", MinScore: 60},
		{Model: "premium", MinScore: 80, Label: "Premium"},
		{Model: "advanced", MinScore: 70},
	}
	s := Score{Value: 60, Fill: 0.456}
	tests := []struct {
		model  string
		ok     bool
		reason string
	}{
		{model: "unknown", ok: true},
		{model: "balanced", ok: true},
		{model: "premium", reason: "Premium needs confidence 80; this chat has 60 (context 46% full). Start fresh from a summary to unlock it."},
		{model: "advanced", reason: "advanced needs confidence 70; this chat has 60 (context 46% full). Start fresh from a summary to unlock it."},
	}
	for _, tt := range tests {
		t.Run(tt.model, func(t *testing.T) {
			if ok, reason := Allowed(tiers, tt.model, s); ok != tt.ok || reason != tt.reason {
				t.Errorf("Allowed() = (%t, %q), want (%t, %q)", ok, reason, tt.ok, tt.reason)
			}
		})
	}
}
