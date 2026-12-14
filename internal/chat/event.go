package chat

const (
	KindText    = "text"
	KindTool    = "tool"
	KindSession = "session"
	KindUsage   = "usage"
	KindDone    = "done"
	KindError   = "error"
	KindFresh   = "fresh"
)

type Usage struct {
	Input, CacheWrite, CacheRead, Output int64
}

func (u Usage) Total() int64         { return u.ContextTokens() + u.Output }
func (u Usage) ContextTokens() int64 { return u.Input + u.CacheWrite + u.CacheRead }

type Event struct {
	Kind          string
	Text          string
	Tool          string
	SessionID     string
	Model         string
	Usage         Usage
	ContextWindow int64
	Error         string
}

type Parser interface {
	Parse(line string) []Event
}
