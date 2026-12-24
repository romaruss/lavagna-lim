/// <reference types="vite/client" />

interface LimeeRuntimeConfig {
  firebase?: {
    apiKey?: string
    authDomain?: string
    projectId?: string
    storageBucket?: string
    messagingSenderId?: string
    appId?: string
  }
  canva?: {
    clientId?: string
    redirectUri?: string
    proxyUrl?: string
  }
}

interface Window {
  __LIMEE_CONFIG__?: LimeeRuntimeConfig
}
