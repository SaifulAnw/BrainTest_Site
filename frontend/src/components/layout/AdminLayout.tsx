import { BarChart3, ClipboardCheck, FolderTree, LayoutDashboard, ListChecks, LogOut, Menu, X } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext'

const navigation = [
  { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, enabled: true },
  { label: 'Assessments', to: '/admin/assessments', icon: ClipboardCheck, enabled: true },
  { label: 'Categories', to: '/admin/categories', icon: FolderTree, enabled: true },
  { label: 'Question Bank', to: '/admin/questions', icon: BarChart3, enabled: true },
  { label: 'Attempts', to: '/admin/attempts', icon: ListChecks, enabled: true },
]

export function AdminLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const { admin, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const pageTitle = location.pathname.includes('/attempts')
    ? 'Attempts'
    : location.pathname.includes('/assessments')
      ? 'Assessments'
      : location.pathname.endsWith('/categories')
        ? 'Categories'
        : location.pathname.endsWith('/questions')
          ? 'Question Bank'
          : 'Dashboard'

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center border-b border-slate-200 px-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 text-sm font-semibold text-white">BT</div>
        <span className="ml-3 font-semibold text-slate-950">BrainTest</span>
        <button
          type="button"
          aria-label="Close navigation"
          className="ml-auto rounded p-1.5 text-slate-500 lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Admin navigation" className="flex-1 space-y-1 p-3">
        {navigation.map((item) => {
          const Icon = item.icon
          if (!item.enabled) {
            return (
              <div key={item.label} className="flex cursor-not-allowed items-center rounded-md px-3 py-2 text-sm text-slate-400" title="Available in a future milestone">
                <Icon className="mr-3 h-4 w-4" />
                {item.label}
                <span className="ml-auto text-[10px] font-medium uppercase tracking-wide">Soon</span>
              </div>
            )
          }
          return (
            <NavLink
              key={item.label}
              to={item.to}
              end={item.to === '/admin'}
              className={({ isActive }) =>
                `flex items-center rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'}`
              }
              onClick={() => setMobileOpen(false)}
            >
              <Icon className="mr-3 h-4 w-4" />
              {item.label}
            </NavLink>
          )
        })}
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="mb-2 px-3 py-2">
          <p className="truncate text-sm font-medium text-slate-900">{admin?.full_name}</p>
          <p className="truncate text-xs text-slate-500">{admin?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-700"
        >
          <LogOut className="mr-3 h-4 w-4" />
          Logout
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className="admin-sidebar fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-slate-200 bg-white lg:block">{sidebar}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button aria-label="Close navigation overlay" className="absolute inset-0 bg-slate-950/30" onClick={() => setMobileOpen(false)} />
          <aside className="admin-sidebar admin-mobile-sidebar absolute inset-y-0 left-0 w-64 border-r border-slate-200 bg-white shadow-xl">{sidebar}</aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="admin-header sticky top-0 z-30 flex items-center border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <button
            type="button"
            aria-label="Open navigation"
            className="mr-3 rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Administration</p>
            <h1 className="text-sm font-semibold text-slate-900">{pageTitle}</h1>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
