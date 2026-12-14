import { useEffect, useState } from 'react'
import Sidebar from './Sidebar'
import TopBar from './TopBar'
import UsagePage from './pages/UsagePage'
import HistoryPage from './pages/HistoryPage'
import RunPage from './pages/RunPage'
import AccountsPage from './pages/AccountsPage'
import RoutesPage from './pages/RoutesPage'
import ChatPage from './pages/ChatPage'

export type Page = 'chat' | 'run' | 'usage' | 'history' | 'accounts' | 'routes'

const titles: Record<Page, string> = { chat: 'Chat', run: 'Run brief', usage: 'Usage', history: 'History', accounts: 'Accounts', routes: 'Routes' }

export default function App() {
  const [page, setPage] = useState<Page>(() => {
    const saved = localStorage.getItem('openroute.page')
    return saved && saved in titles ? saved as Page : 'usage'
  })
  const [projectID, setProjectID] = useState(() => localStorage.getItem('openroute.project') ?? '')
  const [chatID, setChatID] = useState(() => localStorage.getItem(`openroute.chat.${projectID}`) ?? '')
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('openroute.sidebar') === 'true')

  useEffect(() => {
    localStorage.setItem('openroute.page', page)
  }, [page])

  useEffect(() => {
    localStorage.setItem('openroute.project', projectID)
  }, [projectID])

  useEffect(() => {
    if (projectID) localStorage.setItem(`openroute.chat.${projectID}`, chatID)
  }, [projectID, chatID])

  useEffect(() => {
    localStorage.setItem('openroute.sidebar', String(collapsed))
  }, [collapsed])

  function selectProject(id: string) {
    if (id === projectID) return
    setProjectID(id)
    setChatID(localStorage.getItem(`openroute.chat.${id}`) ?? '')
  }

  return (
    <div className="shell" data-collapsed={collapsed}>
      <Sidebar page={page} onPage={setPage} projectID={projectID} onProject={selectProject}
        chatID={chatID} onChat={setChatID} onCollapse={() => setCollapsed(true)} />
      <main className="center">
        <TopBar title={titles[page]} onExpand={collapsed ? () => setCollapsed(false) : undefined} />
        <div className="center-body" data-page={page}>
          {page === 'chat' && <ChatPage key={projectID} projectID={projectID} chatID={chatID} onChat={setChatID} />}
          {page === 'run' && <RunPage projectID={projectID} />}
          {page === 'usage' && <UsagePage projectID={projectID} />}
          {page === 'history' && <HistoryPage projectID={projectID} />}
          {page === 'accounts' && <AccountsPage projectID={projectID} />}
          {page === 'routes' && <RoutesPage projectID={projectID} />}
        </div>
      </main>
    </div>
  )
}
