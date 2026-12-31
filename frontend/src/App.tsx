import './features.css'
import { useEffect } from 'react'
import { createBrowserRouter, Link, Navigate, Outlet, useLocation } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Busy, FeedbackProvider, Problem } from './components/common'
import { shopPath } from './model'
import { ShopPage } from './customer/Customer'
import { TrackOrder } from './customer/Tracking'

function Start() {
  const slug = import.meta.env.VITE_DEFAULT_SHOP?.trim()
  return <Navigate replace to={slug ? shopPath(slug) : '/sign-in'} />
}

function Layout() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <FeedbackProvider>
      <Outlet />
    </FeedbackProvider>
  )
}

function PageError() {
  return (
    <Problem
      title="This page couldn’t open"
      error={new Error('Refresh the page to try again. You may need to select your files again.')}
      retry={() => location.reload()}
    >
      <a className="btn outline" href="/">
        Home
      </a>
    </Problem>
  )
}

const router = createBrowserRouter([
  {
    Component: Layout,
    ErrorBoundary: PageError,
    children: [
      { index: true, Component: Start },
      {
        path: 'admin/*',
        lazy: async () => ({ Component: (await import('./admin/AdminArea')).AdminArea }),
      },
      {
        path: 'shop/:slug/forms',
        lazy: async () => ({ Component: (await import('./forms/Forms')).FormsPage }),
      },
      {
        path: 'application/:token',
        lazy: async () => ({
          Component: (await import('./forms/Applications')).ApplicationTracker,
        }),
      },
      {
        path: 'scan/:token',
        lazy: async () => ({ Component: (await import('./tools/DocumentTools')).Scan }),
      },
      { path: 'shop/:slug', Component: ShopPage },
      { path: 'shop/:slug/order', element: <ShopPage order /> },
      { path: 'track/:token', Component: TrackOrder },
      {
        lazy: async () => ({ Component: (await import('./shop/ShopArea')).ShopArea }),
        children: [
          { path: 'sign-in', element: null },
          { path: 'setup', element: null },
          {
            path: 'dashboard/services',
            element: <Navigate replace to="/dashboard/settings/services" />,
          },
          {
            path: 'dashboard/settings/services',
            lazy: async () => ({ Component: (await import('./shop/Services')).Services }),
          },
          {
            path: 'dashboard/today',
            lazy: async () => ({ Component: (await import('./shop/Services')).Today }),
          },
          {
            path: 'dashboard/applications',
            lazy: async () => ({
              Component: (await import('./forms/Applications')).ApplicationsPage,
            }),
          },
          {
            path: 'dashboard/applications/:id',
            lazy: async () => ({
              Component: (await import('./forms/Applications')).ApplicationDetail,
            }),
          },
          {
            path: 'dashboard/catalogue',
            lazy: async () => ({
              Component: (await import('./forms/CatalogueEditor')).CatalogueEditor,
            }),
          },
          {
            path: 'dashboard/tools',
            lazy: async () => ({
              Component: (await import('./tools/DocumentTools')).DocumentTools,
            }),
          },
          {
            path: 'dashboard',
            lazy: async () => ({ Component: (await import('./shop/Queue')).Queue }),
          },
          {
            path: 'dashboard/history',
            lazy: async () => {
              const { Queue } = await import('./shop/Queue')
              return { element: <Queue history /> }
            },
          },
          {
            path: 'dashboard/orders/:id',
            lazy: async () => ({ Component: (await import('./shop/Queue')).Queue }),
          },
          {
            path: 'dashboard/settings',
            lazy: async () => ({ Component: (await import('./shop/ShopSettings')).SettingsPage }),
          },
        ],
      },
      {
        path: '*',
        element: (
          <Problem
            title="Page not found"
            error={new Error('Check the link or scan the QR code at the counter again.')}
          >
            <Link to="/" className="btn primary">
              Go to PrintDrop
            </Link>
          </Problem>
        ),
      },
    ],
    hydrateFallbackElement: <Busy>Opening PrintDrop…</Busy>,
  },
])

export function App() {
  return (
    <div className="ui">
      <RouterProvider router={router} />
    </div>
  )
}
