import { site } from '@/lib/site'
import { Icon } from './Icon'

const QA = [
  [`What does ${site.name} actually do?`, `It hands a coding task to one of the agent CLIs you already use, Claude Code, Codex or opencode, picked by the kind of task. If that one is missing or out of quota, it tries the next one on the route. Every run gets the same checks and is logged.`],
  ['Do I need API keys?', 'No. It runs the CLIs under the logins you already have, so work counts against your existing Claude or ChatGPT subscription rather than a separate API bill.'],
  ['Does it send my code anywhere?', `${site.name} itself sends nothing anywhere. It reads local logs and config, and starts your agent CLIs only when you run a task, a chat, a test or a sign-in. Those CLIs send your prompts to their models, just as they do when you use them directly.`],
  ['Do chats fall back too?', 'No. A chat stays on the account you chose, so a conversation never switches model or provider halfway through. Fallback is for routed runs.'],
  ['Can I change the routes?', 'Yes. Reorder steps, change models and add accounts, either globally or for one project. Every change is checked before it is saved.'],
  ['Where does the usage data come from?', 'From the session logs Claude Code and Codex already keep on your machine, for every login folder you use. Nothing is uploaded.'],
  ['Which platforms does it run on?', 'macOS, Windows and Linux, on x64 and ARM64. The CLI is a single binary; the desktop app has the same features plus chats and usage analytics.'],
]

export default function Faqs() {
  return <div className="gutter faqs">
    <div className="faqs-head">
      <h2 className="display-lg">Questions, answered plainly.</h2>
      <p className="body-lg">Something missing? The README covers every command and setting.</p>
      <a className="text-link" href={site.readme}>Read the documentation <Icon name="arrow" size={14} /></a>
    </div>
    <div className="faqs-list">
      {QA.map(([q, a], i) => <details key={q} open={i === 0} name="faq">
        <summary>{q}<Icon name="plus" size={20} /></summary>
        <p>{a}</p>
      </details>)}
    </div>
  </div>
}
