package chat

import "openrouting/internal/confidence"

type Suggestion struct {
	Model    string
	NextTurn int64
	Options  []CostOption
}

type CostOption struct {
	Model, Label string
	Unlocked     bool
	Cost         float64
	Estimate     float64
}

// Suggest estimates next-turn cost and picks the cheapest unlocked model with a known cost.
func Suggest(c *Chat, tiers []TierState) Suggestion {
	var s Suggestion
	var total, completed int64
	for i := len(c.Turns) - 1; i >= 0 && completed < 3; i-- {
		turn := c.Turns[i]
		if turn.Outcome == confidence.Completed {
			total += turn.Usage.Total()
			completed++
		}
	}
	if completed > 0 {
		s.NextTurn = total / completed
	}
	var best *confidence.Tier
	for _, state := range tiers {
		tier := state.Tier
		s.Options = append(s.Options, CostOption{
			Model: tier.Model, Label: tier.Label, Unlocked: state.Unlocked,
			Cost: tier.Cost, Estimate: float64(s.NextTurn) * tier.Cost,
		})
		if state.Unlocked && tier.Cost > 0 && (best == nil || tier.Cost < best.Cost ||
			tier.Cost == best.Cost && tier.MinScore < best.MinScore) {
			best = &tier
			s.Model = tier.Model
		}
	}
	return s
}
