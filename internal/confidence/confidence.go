// Package confidence scores a chat session by blending how full its context is
// (60%) with its recent track record (40%). Higher model tiers require a higher score.
package confidence

import (
	"fmt"
	"math"
)

type Outcome string

const (
	Completed Outcome = "completed"
	Failed    Outcome = "failed"
	Stopped   Outcome = "stopped"
	Steered   Outcome = "steered"
)

type Tier struct {
	Model    string  `json:"model"`
	MinScore int     `json:"min_score"`
	Label    string  `json:"label"`
	Cost     float64 `json:"cost"` // Relative cost per token; zero means unknown.
}

type Score struct {
	Value, Context, Track int
	Fill                  float64
}

func Compute(contextTokens, contextWindow int64, recent []Outcome) Score {
	var fill float64
	if contextWindow > 0 {
		fill = min(1, max(0, float64(contextTokens)/float64(contextWindow)))
	}
	context := int(math.Round(100 * (1 - fill)))

	track := 70
	for _, outcome := range recent[max(0, len(recent)-10):] {
		switch outcome {
		case Completed:
			track += 6
		case Failed:
			track -= 15
		case Stopped:
			track -= 8
		case Steered:
			track -= 4
		}
		track = min(100, max(0, track))
	}

	value := int(math.Round(0.6*float64(context) + 0.4*float64(track)))
	return Score{Value: min(100, max(0, value)), Context: context, Track: track, Fill: fill}
}

func Unlocked(tiers []Tier, s Score) []Tier {
	var unlocked []Tier
	for _, tier := range tiers {
		if tier.MinScore <= s.Value {
			unlocked = append(unlocked, tier)
		}
	}
	return unlocked
}

func Allowed(tiers []Tier, model string, s Score) (ok bool, reason string) {
	for _, tier := range tiers {
		if tier.Model != model {
			continue
		}
		if tier.MinScore <= s.Value {
			return true, ""
		}
		label := tier.Label
		if label == "" {
			label = tier.Model
		}
		return false, fmt.Sprintf("%s needs confidence %d; this chat has %d (context %d%% full). Start fresh from a summary to unlock it.",
			label, tier.MinScore, s.Value, int(math.Round(s.Fill*100)))
	}
	return true, ""
}
