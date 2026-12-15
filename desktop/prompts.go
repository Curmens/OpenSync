package main

import (
	"cmp"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"openrouting/internal/usage"
)

type PromptQuery struct {
	Text, Project, Account string
	Days, Limit            int
}

type PromptItem struct {
	Unix                                            int64
	Source, Account, Project, Session, ChatID, Text string
}

func (q PromptQuery) normalized() PromptQuery {
	if q.Days == 0 {
		q.Days = 30
	}
	if q.Limit == 0 {
		q.Limit = 200
	}
	q.Days = min(365, max(1, q.Days))
	q.Limit = min(1000, max(1, q.Limit))
	return q
}

func (q PromptQuery) match(p PromptItem) bool {
	return (q.Project == "" || q.Project == p.Project) &&
		(q.Account == "" || q.Account == p.Account) &&
		(q.Text == "" || strings.Contains(strings.ToLower(p.Text), strings.ToLower(q.Text)))
}

func sortAndLimit(items []PromptItem, limit int) []PromptItem {
	slices.SortStableFunc(items, func(a, b PromptItem) int { return cmp.Compare(b.Unix, a.Unix) })
	return items[:min(len(items), limit)]
}

func (s *UsageService) Prompts(q PromptQuery) ([]PromptItem, error) {
	q = q.normalized()
	since := s.now().AddDate(0, 0, -q.Days)
	s.mu.Lock()
	if s.prompts == nil {
		s.prompts = usage.NewPromptIndex()
	}
	index := s.prompts
	s.mu.Unlock()

	items := make([]PromptItem, 0)
	for _, p := range index.Prompts(s.sources(), since) {
		item := PromptItem{Unix: p.Unix, Source: p.Tool, Account: p.Account, Project: p.Project, Session: p.Session, Text: p.Text}
		if q.match(item) {
			items = append(items, item)
		}
	}
	return sortAndLimit(items, q.Limit), nil
}

type SessionInfo struct {
	Session, Account, Tool, Model, Project string
	First, Last, Tokens                    int64
	Records                                int
}

func (s *UsageService) Sessions(days int) ([]SessionInfo, error) {
	if days == 0 {
		days = 14
	}
	cutoff := s.now().AddDate(0, 0, -min(365, max(1, days))).Unix()
	records, _, err := s.records()
	if err != nil {
		return nil, err
	}
	groups := make(map[string]SessionInfo)
	for _, r := range records {
		if r.Unix < cutoff || r.Session == "" {
			continue
		}
		key := r.Tool + "/" + r.Session
		info, ok := groups[key]
		if !ok {
			info = SessionInfo{Session: r.Session, Account: r.Account, Tool: r.Tool, First: r.Unix}
		}
		info.First = min(info.First, r.Unix)
		if !ok || r.Unix > info.Last {
			info.Last, info.Model, info.Project = r.Unix, r.Model, r.Project
		}
		info.Tokens += r.Tokens.Total()
		info.Records++
		groups[key] = info
	}
	items := make([]SessionInfo, 0, len(groups))
	for _, info := range groups {
		items = append(items, info)
	}
	slices.SortFunc(items, func(a, b SessionInfo) int { return cmp.Compare(b.Last, a.Last) })
	return items[:min(len(items), 300)], nil
}

func (s *ChatService) Prompts(q PromptQuery) ([]PromptItem, error) {
	q = q.normalized()
	since := time.Now().AddDate(0, 0, -q.Days)
	chats, err := s.manager.List()
	if err != nil {
		return nil, err
	}
	items := make([]PromptItem, 0)
	for _, c := range chats {
		project := filepath.Base(c.Project)
		for _, turn := range c.Turns {
			if turn.Prompt == "" || turn.Started.Before(since) {
				continue
			}
			item := PromptItem{Unix: turn.Started.Unix(), Source: "app", Account: c.Account, Project: project, Session: c.SessionID, ChatID: c.ID, Text: turn.Prompt}
			if q.match(item) {
				items = append(items, item)
			}
		}
	}
	return sortAndLimit(items, q.Limit), nil
}
