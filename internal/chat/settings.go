package chat

import (
	"openrouting/internal/confidence"
	"openrouting/internal/ojson"
)

type Settings struct {
	Budget, ContextWindow int64
	Tiers                 map[string][]confidence.Tier
}

func SettingsFrom(cfg *ojson.Object) Settings {
	s := Settings{Budget: 300000, ContextWindow: 200000, Tiers: make(map[string][]confidence.Tier)}
	chat := cfg.Obj("chat")
	if budget, ok := ojson.Int(chat.Val("budget")); ok {
		s.Budget = budget
	}
	if window, ok := ojson.Int(chat.Val("context_window")); ok {
		s.ContextWindow = window
	}
	tiers := chat.Obj("tiers")
	for _, backend := range tiers.Keys() {
		for _, item := range tiers.List(backend) {
			tier, ok := item.(*ojson.Object)
			if !ok || tier.Str("model") == "" {
				continue
			}
			score, _ := ojson.Int(tier.Val("min_score"))
			cost, _ := ojson.Float(tier.Val("cost"))
			s.Tiers[backend] = append(s.Tiers[backend], confidence.Tier{
				Model: tier.Str("model"), MinScore: int(score), Label: tier.Str("label"), Cost: cost,
			})
		}
	}
	return s
}
