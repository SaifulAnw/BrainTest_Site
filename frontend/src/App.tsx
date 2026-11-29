import { useEffect, useState } from 'react'
import { apiClient } from './lib/api'
import type { HealthStatus } from './types'

function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    apiClient.get<HealthStatus>('/health')
      .then(res => setHealth(res.data))
      .catch(() => setError(true))
  }, [])

  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-3xl font-bold mb-4">BrainTest Assessment Platform</h1>
        <p className="text-lg">
          Backend:{' '}
          {error ? (
            <span className="text-red-500">Unreachable</span>
          ) : health ? (
            <span className="text-green-500">Connected</span>
          ) : (
            <span className="text-yellow-500">Checking...</span>
          )}
        </p>
      </div>
    </div>
  )
}

export default App
