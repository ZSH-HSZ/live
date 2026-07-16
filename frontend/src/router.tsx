import { createBrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import { WatchPage } from './components/WatchPage.tsx'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
  },
  {
    path: '/watch/:id',
    element: <WatchPage />,
  },
])
