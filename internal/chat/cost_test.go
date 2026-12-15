package chat

import (
	"reflect"
	"testing"

	"openrouting/internal/confidence"
	"openrouting/internal/config"
)

func TestSettingsFromDefaultTierCosts(t *testing.T) {
	settings := SettingsFrom(config.Defaults())
	got := make(map[string]float64)
	for _, tier := range settings.Tiers["claude"] {
		got[tier.Model] = tier.Cost
	}
	want := map[string]float64{"haiku": 1, "sonnet": 3, "opus": 5}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Claude tier costs = %v, want %v", got, want)
	}
}

func TestSuggest(t *testing.T) {
	c := &Chat{Turns: []Turn{
		{Outcome: confidence.Completed, Usage: Usage{Input: 500}},
		{Outcome: confidence.Completed, Usage: Usage{Input: 10}},
		{Outcome: confidence.Failed, Usage: Usage{Input: 900}},
		{Outcome: confidence.Completed, Usage: Usage{Input: 15, Output: 5}},
		{Outcome: confidence.Completed, Usage: Usage{CacheRead: 20, CacheWrite: 10}},
		{Usage: Usage{Input: 1000}},
	}}
	tiers := []TierState{
		{Tier: confidence.Tier{Model: "locked", Label: "Locked", Cost: 1}},
		{Tier: confidence.Tier{Model: "unknown", Label: "Unknown"}, Unlocked: true},
		{Tier: confidence.Tier{Model: "higher", Label: "Higher", Cost: 2.5, MinScore: 40}, Unlocked: true},
		{Tier: confidence.Tier{Model: "lower", Label: "Lower", Cost: 2.5, MinScore: 10}, Unlocked: true},
	}
	want := Suggestion{Model: "lower", NextTurn: 20, Options: []CostOption{
		{Model: "locked", Label: "Locked", Cost: 1, Estimate: 20},
		{Model: "unknown", Label: "Unknown", Unlocked: true},
		{Model: "higher", Label: "Higher", Unlocked: true, Cost: 2.5, Estimate: 50},
		{Model: "lower", Label: "Lower", Unlocked: true, Cost: 2.5, Estimate: 50},
	}}
	if got := Suggest(c, tiers); !reflect.DeepEqual(got, want) {
		t.Fatalf("Suggest = %+v, want %+v", got, want)
	}
	if got := Suggest(&Chat{}, tiers[:2]); got.NextTurn != 0 || got.Model != "" {
		t.Fatalf("Suggest with no completed turns or eligible tiers = %+v", got)
	}
}
